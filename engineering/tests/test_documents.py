import csv
import hashlib
import io

from fastapi.testclient import TestClient
from test_extract import image_page
from test_workflow import pdf

from revregister.api import create_app
from revregister.worker import claim, next_sheet, run_one


def test_standalone_document(tmp_path):
    app = create_app(tmp_path, accounts=True)
    store = app.state.store

    def auth(ws, role):
        return {"Authorization": "Bearer " + store.issue(ws, role, role)}

    headers = auth("pilot", "reviewer")
    observer = auth("pilot", "observer")
    other = auth("other", "reviewer")
    raw = pdf(["P-101", "P-101", "LT-020"], ["P-102", "Fictional"], ["TITLE"]).read()
    with TestClient(app) as c:

        def upload(h, body=raw):
            return c.post(
                "/api/documents", files={"file": ("Drawing.pdf", body, "application/pdf")}, headers=h
            )

        assert upload({}).status_code == 401
        assert upload(observer).status_code == 403
        assert upload(headers, b"bad").status_code == 422
        data = upload(headers)
        assert data.status_code == 202, data.text
        info = data.json()
        assert info["name"] == "Drawing.pdf" and info["source"]["pages"] == 3
        ident = info["id"]
        url = "/api/documents/" + ident

        def get(path="", h=headers):
            return c.get(url + path, headers=h)

        assert get().json()["state"] == "queued"
        assert get("/pages/1").json()["state"] == "pending"
        assert get("/drawing/1.png").content.startswith(b"\x89PNG")
        assert (
            get("/drawing/1.png?clip=0,0,0.9,0.9").headers["x-source-sha256"]
            == hashlib.sha256(raw).hexdigest()
        )
        assert get("/drawing/5.png").status_code == 404
        assert get("/export/csv").status_code == 409
        assert get("/pages/1", other).status_code == 404
        assert get("/tags", other).status_code == 404
        assert get("/drawing/1.png", other).status_code == 404
        assert c.get("/api/packages", headers=headers).json() == []
        assert c.get("/api/packages/" + ident, headers=headers).status_code == 404
        assert c.get("/api/packages/" + ident + "/export/draft", headers=headers).status_code == 404
        assert c.get("/api/documents", headers=other).json() == []
        assert c.post(url + "/pages/2/priority", headers=headers).status_code == 200
        job = claim(store)
        assert next_sheet(store, job)["n"] == 2
        with store.transaction(True) as db:
            db.execute("UPDATE packages SET lease=0")
        assert run_one(store)
        current = get("", observer).json()
        assert current["state"] == "ready" and current["locations"] == 4
        assert current["ready"] == 3 and current["errors"] == 0
        pg = get("/pages/1").json()
        assert pg["metrics"]["inference_calls"] == 0
        assert pg["page"]["native_text"].count("P-101") == 2
        assert pg["page"]["occurrences"][0]["box"] != pg["page"]["occurrences"][1]["box"]
        assert get("/pages/3").json()["page"]["occurrences"] == []
        assert get("/pages/12").status_code == 404
        hits = get("/tags?q=p-10").json()
        assert [x["page"] for x in hits["locations"]] == [1, 1, 2]
        assert get("/tags?q=P-101&offset=1").json()["locations"] == [hits["locations"][1]]
        assert get("/export/txt").text.count("P-101") == 2
        exported = get("/export/json").json()
        assert exported["pages"][1]["page"] == 2 and exported["source"] == info["source"]
        table = list(csv.DictReader(io.StringIO(get("/export/csv").text.lstrip("\ufeff"))))
        assert len(table) == 4 and table[0]["Tag"] == "P-101" and table[-1]["Page"] == "2"
        assert get("/export/json", other).status_code == 404
        assert c.post(url + "/retry", headers=headers).status_code == 409
        url = "/api/documents/" + upload(headers).json()["id"]
        assert run_one(store)
        assert get("/pages/1").json()["metrics"]["page_cache_hits"] == 1
        assert c.get("/api/packages", headers=headers).json() == []


def test_standalone_scan(tmp_path):
    app = create_app(tmp_path, accounts=True)
    db = app.state.store
    with TestClient(
        app, headers={"Authorization": "Bearer " + db.issue("drawing", "A", "reviewer")}
    ) as c:
        body = c.post("/api/documents", files={"file": ("image.pdf", image_page().read())}).json()
        url = "/api/documents/" + body["id"]
        assert run_one(db)
        r = c.get(url + "/pages/1").json()
        assert r["metrics"]["inference_calls"] == 1
        assert r["page"]["ocr"]["lines"]
        assert r["page"]["occurrences"][0]["route"] == "ocr"
        assert r["page"]["occurrences"][0]["tag"] in c.get(url + "/export/txt").text


def test_failed_page_is_visible_and_retry_preserves_ready_pages(tmp_path, monkeypatch):
    from revregister import worker

    app = create_app(tmp_path, accounts=True)
    db = app.state.store
    reviewer = {"Authorization": "Bearer " + db.issue("pilot", "A", "reviewer")}
    reader = {"Authorization": "Bearer " + db.issue("pilot", "B", "observer")}
    original = worker.page_record
    attempts = []

    def fail_once(store, workspace, doc, digest, number, tags):
        attempts.append(number)
        if number == 2 and attempts.count(2) == 1:
            raise ValueError("synthetic failure")
        return original(store, workspace, doc, digest, number, tags)

    monkeypatch.setattr(worker, "page_record", fail_once)
    with TestClient(app, headers=reviewer) as c:
        data = pdf(["FT-100"], ["FT-200"], ["FT-300"])
        result = c.post("/api/documents", files={"file": ("sheets.pdf", data)})
        url = "/api/documents/" + result.json()["id"]
        assert run_one(db)
        listing = c.get("/api/documents").json()
        assert len(listing) == 1 and listing[0]["state"] == "failed"
        assert listing[0]["ready"] == 2 and listing[0]["errors"] == 1
        assert c.get(url + "/pages/2").json()["state"] == "error"
        assert c.get(url + "/tags").json()["count"] == 2
        assert c.get(url + "/export/json").status_code == 409
        assert c.post(url + "/retry", headers=reader).status_code == 403
        assert c.post(url + "/pages/2/priority", headers=reader).status_code == 403
        assert c.post(url + "/retry").json()["state"] == "queued"
        assert run_one(db)
        assert attempts == [1, 2, 3, 2]
        assert c.get(url + "/tags").json()["count"] == 3
        assert c.get(url + "/export/json").json()["pages"][1]["native_text"] == "FT-200"
