"""Local drawing reader and optional account-based revision review."""

import tempfile
from ipaddress import ip_address
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, FastAPI, Form, Header, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import ValidationError
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool

from . import deliver, documents
from . import service as svc
from .files import preview, verify_file
from .model import Manifest, Review, Transition, Work
from .store import Actor, Store, lookup, read_history
from .util import MAX_BYTES, VERSION, Problem, data_root

# Account names and workspace IDs cannot start with "@". No signed-in user
# can select the local namespace, even if they share the same data directory.
LOCAL = Actor("@local", "Local reviewer", "reviewer")


def same_machine(request: Request) -> bool:
    """Only accept loopback traffic and the browser UI served by this origin."""
    try:
        if not request.client or not ip_address(request.client.host).is_loopback:
            return False
    except ValueError:
        return False
    host = request.headers.get("host", "").lower()
    server = request.scope.get("server")
    if not server or not server[1]:
        return False
    port = "" if server[1] == 80 else f":{server[1]}"
    if host not in {f"127.0.0.1{port}", f"localhost{port}"}:
        return False
    # Following a link to the empty app shell is safe. Data requests stay same-origin.
    if request.method == "GET" and request.url.path == "/":
        return True
    if request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
        return False
    return request.headers.get("origin") in (None, f"http://{host}")


def identity(request: Request, authorization: Annotated[str | None, Header()] = None) -> Actor:
    if not request.app.state.accounts:
        return LOCAL
    if not authorization or not authorization.startswith("Bearer "):
        raise Problem("Sign in with a workspace key", 401)
    return request.app.state.store.authenticate(authorization[7:])


User = Annotated[Actor, Depends(identity)]


def create_app(root: Path | None = None, *, accounts: bool = False, lifespan=None):
    store = Store(root or data_root())
    app = FastAPI(
        lifespan=lifespan,
        title="DocTiny Drawings",
        version=VERSION,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.store = store
    app.state.accounts = accounts
    api = APIRouter(prefix="/api", dependencies=[Depends(identity)])

    @app.exception_handler(Problem)
    async def fail(_, exc: Problem):
        return JSONResponse({"detail": exc.detail}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def validation(_, exc):
        first = exc.errors()[0]
        return JSONResponse(
            {"detail": f"{'.'.join(map(str, first['loc']))} — {first['msg']}"}, status_code=422
        )

    @app.middleware("http")
    async def private_responses(request: Request, call_next):
        if not accounts and not same_machine(request):
            return JSONResponse({"detail": "Use the reader on localhost."}, status_code=403)
        if request.method in ("POST", "PUT", "PATCH"):
            size = request.headers.get("content-length", "")
            parts = {"/api/packages": 2, "/api/documents": 1}.get(request.url.path)
            maximum = MAX_BYTES * parts + 2**20 if parts else 32 * 2**20
            if not size.isdigit() or int(size) > maximum:
                return JSONResponse(
                    {"detail": "Include Content-Length within the request limit"}, status_code=413
                )
            # Reject unauthorized multipart bodies before form parsing.
            if accounts and not request.headers.get("authorization", "").startswith("Bearer "):
                return JSONResponse({"detail": "Sign in first"}, status_code=401)
            if accounts and parts:
                try:
                    actor = await run_in_threadpool(
                        store.authenticate, request.headers["authorization"][7:]
                    )
                    actor.require("reviewer")
                except Problem as exc:
                    return JSONResponse({"detail": exc.detail}, status_code=exc.status)
        response = await call_next(request)
        response.headers["Cache-Control"] = (
            "private, no-store" if request.url.path.startswith("/api") else "no-cache"
        )
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        )
        return response

    @app.get("/healthz")
    def health() -> dict:
        return {"status": "ready", "version": VERSION, "compute": "CPU", "accounts": accounts}

    @api.get("/me")
    def me(user: User) -> Actor:
        return user

    @api.get("/schema")
    def schema() -> dict:
        return app.openapi()

    @api.get("/documents")
    def documents_list(user: User) -> list[dict]:
        return documents.recent(store, user)

    @api.post("/documents", status_code=202)
    def upload_document(user: User, file: UploadFile) -> dict:
        return documents.create(store, user, file.file, file.filename)

    @api.get("/documents/{doc}")
    def document(user: User, doc: str) -> dict:
        return documents.info(store, user, doc)

    @api.get("/documents/{doc}/pages/{page}")
    def read_page(user: User, doc: str, page: int) -> dict:
        return documents.page(store, user, doc, page)

    @api.get("/documents/{doc}/drawing/{page}.png")
    def drawing(
        user: User,
        doc: str,
        page: int,
        size: Annotated[int, Query(ge=256, le=3200)] = 1800,
        clip: str | None = None,
    ) -> Response:
        return render_page(*documents.source(store, user, doc), page, size, clip)

    @api.post("/documents/{doc}/pages/{page}/priority")
    def read_next(user: User, doc: str, page: int) -> dict:
        documents.priority(store, user, doc, page)
        return {"page": page}

    @api.post("/documents/{doc}/retry")
    def retry(user: User, doc: str) -> dict:
        return documents.retry(store, user, doc)

    @api.get("/documents/{doc}/tags")
    def find_tag(
        user: User,
        doc: str,
        q: Annotated[str, Query(max_length=128)] = "",
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> dict:
        return documents.search(store, user, doc, q, offset)

    @api.get("/documents/{doc}/export/{kind}")
    def extract_download(user: User, doc: str, kind: Literal["json", "txt", "csv"]) -> StreamingResponse:
        mime = {"json": "application/json", "csv": "text/csv", "txt": "text/plain"}
        return StreamingResponse(
            documents.export(store, user, doc, kind),
            media_type=mime[kind],
            headers={"Content-Disposition": f'attachment; filename="drawing-{doc[:10]}.{kind}"'},
        )

    @api.get("/packages")
    def packages(user: User) -> list[dict]:
        return svc.packages(store, user)

    @api.post("/packages", status_code=202)
    def create(
        user: User, before: UploadFile, after: UploadFile, config: Annotated[str, Form()]
    ) -> dict:
        try:
            params = Manifest.model_validate_json(config)
        except ValidationError as exc:
            raise Problem("Check the package details. " + exc.errors()[0]["msg"]) from exc
        pkg = svc.create(store, user, params, before.file, after.file)
        return svc.get(store, user, pkg)

    @api.get("/packages/{pkg}")
    def package(user: User, pkg: str) -> dict:
        return svc.get(store, user, pkg)

    @api.get("/packages/{pkg}/sheets/{number}")
    def sheet(user: User, pkg: str, number: int) -> dict:
        return svc.sheet(store, user, pkg, number)

    @api.post("/packages/{pkg}/sheets/{number}/priority")
    def priority(user: User, pkg: str, number: int) -> dict:
        svc.priority(store, user, pkg, number)
        return {"sheet": number}

    @api.put("/packages/{pkg}/sheets/{number}/review")
    def review(user: User, pkg: str, number: int, record: Review) -> dict:
        return svc.save_review(store, user, pkg, number, record)

    @api.post("/packages/{pkg}/clock")
    def clock(user: User, pkg: str, work: Work) -> list[dict]:
        return svc.work(store, user, pkg, work)

    @api.post("/packages/{pkg}/actions/{action}")
    def transition(
        user: User,
        pkg: str,
        action: Literal["cancel", "retry", "submit", "approve", "return"],
        data: Transition,
    ) -> dict:
        if not accounts and action in ("submit", "approve", "return"):
            raise Problem("Local reviews can be exported as drafts.", 409)
        return svc.transition(store, user, pkg, action, data)

    @api.get("/packages/{pkg}/audit")
    def audit(user: User, pkg: str) -> list[dict]:
        with store.transaction() as db:
            lookup(db, user, pkg)
            return read_history(db, pkg)

    @api.get("/packages/{pkg}/sources/{side}")
    def source(user: User, pkg: str, side: Literal["before", "after"]) -> FileResponse:
        path, ref = svc.source(store, user, pkg, side)
        verify_file(path, ref["sha256"])
        return FileResponse(path, media_type="application/pdf", filename=side + ".pdf")

    @api.get("/packages/{pkg}/sources/{side}/{page}.png")
    def image(
        user: User,
        pkg: str,
        side: Literal["before", "after"],
        page: int,
        size: Annotated[int, Query(ge=256, le=3200)] = 1400,
        clip: str | None = None,
    ) -> Response:
        return render_page(*svc.source(store, user, pkg, side), page, size, clip)

    def render_page(path, ref, page, size, clip):
        verify_file(path, ref["sha256"])
        bounds = None
        if clip:
            try:
                bounds = [float(i) for i in clip.split(",")]
            except ValueError as exc:
                raise Problem("Invalid clip coordinates") from exc
            if len(bounds) != 4:
                raise Problem("Four clip coordinates required")
        try:
            body = preview(path, page, size, bounds)
        except Problem:
            raise
        except Exception as exc:
            raise Problem("Unable to render this page") from exc
        return Response(body, media_type="image/png", headers={"X-Source-SHA256": ref["sha256"]})

    @api.get("/packages/{pkg}/export/{kind}")
    def download(
        user: User, pkg: str, kind: Literal["zip", "xlsx", "csv", "trial", "draft"]
    ) -> StreamingResponse:
        target = tempfile.SpooledTemporaryFile(max_size=4194304)  # noqa: SIM115 - The response owns its stream.
        try:
            deliver.build(store, user, pkg, kind, target)
            size = target.tell()
            target.seek(0)
        except BaseException:
            target.close()
            raise

        def chunks():
            with target:
                while block := target.read(256 * 1024):
                    yield block

        mime = {
            "zip": "application/zip",
            "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "csv": "text/csv",
        }
        suffix = kind if kind in mime else kind + ".json"
        return StreamingResponse(
            chunks(),
            background=BackgroundTask(target.close),
            media_type=mime.get(kind, "application/json"),
            headers={
                "Content-Disposition": f'attachment; filename="register-{pkg[:10]}.{suffix}"',
                "Content-Length": str(size),
            },
        )

    app.include_router(api)
    app.frontend("/", directory=Path(__file__).with_name("static"), fallback=None)
    return app
