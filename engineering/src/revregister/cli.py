"""Run the drawing reader, its CPU worker and offline verification tools."""

import argparse
import asyncio
import os
import sys
from pathlib import Path

from .store import Store
from .util import Problem, data_root


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(prog="doctiny-drawings")
    p.add_argument("--data", type=Path, default=data_root())
    sub = p.add_subparsers(dest="command", required=True)
    add = sub.add_parser("account", help="Issue a workspace key to a new reviewer, approver or observer")
    add.add_argument("workspace")
    add.add_argument("name")
    add.add_argument("role", choices=["reviewer", "approver", "observer"])
    add.add_argument("--out", type=Path, required=True, help="New local file for the key")
    add.add_argument("--rotate", action="store_true")
    cancel = sub.add_parser("revoke")
    cancel.add_argument("workspace")
    cancel.add_argument("name")
    worker = sub.add_parser("worker")
    worker.add_argument("--once", action="store_true")
    host = sub.add_parser("serve")
    host.add_argument(
        "--accounts", action="store_true", help="Use named accounts for independent approvals"
    )
    host.add_argument("--port", type=int, default=8674, help="Loopback port (default 8674)")
    host.add_argument(
        "--external-worker", action="store_true", help="Run API only. Start CPU workers separately."
    )
    check = sub.add_parser(
        "verify", help="Verify an approved archive against an independently saved approval digest"
    )
    check.add_argument("archive", type=Path)
    check.add_argument("--digest", required=True)
    args = p.parse_args()
    root = args.data.resolve()
    try:
        if args.command == "verify":
            from .verify import verify

            print(verify(args.archive, args.digest))
            return
        db = Store(root)
        if args.command == "account":
            with args.out.open("x") as f:
                try:
                    f.write(db.issue(args.workspace, args.name, args.role, args.rotate) + "\n")
                except Exception:
                    args.out.unlink(missing_ok=True)
                    raise
            print("Access key saved privately to", args.out)
        elif args.command == "revoke":
            with db.transaction(True) as c:
                from .service import stop_timer
                from .store import Actor, touch
                from .util import stamp

                for row in c.execute(
                    "SELECT * FROM labor WHERE workspace=? AND actor=? COLLATE NOCASE AND stopped IS NULL",
                    (args.workspace, args.name),
                ).fetchall():
                    stop_timer(
                        c, Actor(row["workspace"], row["actor"], row["role"]), row["pkg"], stamp()
                    )
                    touch(c, row["pkg"])
                count = c.execute(
                    "UPDATE accounts SET active=0 WHERE workspace=? AND name=?",
                    (args.workspace, args.name),
                ).rowcount
                if not count:
                    raise Problem("User not found")
        elif args.command == "worker":
            for key in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
                os.environ[key] = "1"
            os.environ["CUDA_VISIBLE_DEVICES"] = ""
            from .worker import serve

            serve(db, args.once)
        elif args.command == "serve":
            from contextlib import asynccontextmanager

            import uvicorn

            from .api import create_app

            @asynccontextmanager
            async def lifespan(_):
                proc = None
                if not args.external_worker:
                    proc = await asyncio.create_subprocess_exec(
                        sys.executable, "-m", "revregister.cli", "--data", str(root), "worker"
                    )
                try:
                    yield
                finally:
                    if proc and proc.returncode is None:
                        proc.terminate()
                        try:
                            await asyncio.wait_for(proc.wait(), timeout=10)
                        except TimeoutError:
                            proc.kill()
                            await proc.wait()

            app = create_app(root, accounts=args.accounts, lifespan=lifespan)
            uvicorn.run(
                app,
                host="127.0.0.1",
                port=args.port,
                proxy_headers=False,
                access_log=False,
                server_header=False,
            )
    except (Problem, FileExistsError, ValueError, FileNotFoundError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
