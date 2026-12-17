import pytest
from fastapi.testclient import TestClient
from test_workflow import pdf

from revregister.api import create_app
from revregister.util import Problem
from revregister.worker import run_one


def client(app, host="127.0.0.1", remote="127.0.0.1"):
    return TestClient(app, base_url=f"http://{host}:8674", client=(remote, 9000))


def test_local_default(tmp_path):
    app = create_app(tmp_path)
    store = app.state.store
    with client(app) as c:
        assert c.get("/healthz").json()["accounts"] is False
        assert c.get("/api/me").json()["role"] == "reviewer"
        assert c.get("/api/documents").json() == []
        result = c.post(
            "/api/documents",
            files={"file": ("drawing.pdf", pdf(["P-103", "FV-202"]))},
            headers={"origin": "http://127.0.0.1:8674", "sec-fetch-site": "same-origin"},
        )
        assert result.status_code == 202
        doc = result.json()["id"]
        url = "/api/documents/" + doc
        assert run_one(store)
        assert c.get(url + "/tags?q=p-103").json()["locations"][0]["page"] == 1
        assert c.get(url + "/drawing/1.png").content.startswith(b"\x89PNG")
        assert "FV-202" in c.get(url + "/export/txt").text

    with client(create_app(tmp_path), host="localhost") as c:
        assert c.get("/api/documents").json()[0]["id"] == doc

    with pytest.raises(Problem):
        store.issue("@local", "Reader", "reviewer")
    key = store.issue("Training", "Reader", "reviewer")
    with client(create_app(tmp_path, accounts=True)) as c:
        assert c.get("/api/documents").status_code == 401
        c.headers["Authorization"] = "Bearer " + key
        assert c.get("/api/documents").json() == []
        assert c.get(url).status_code == 404
        result = c.post("/api/documents", files={"file": ("team.pdf", pdf(["P-100"]))})
        assert result.status_code == 202
    with client(app) as c:
        assert c.get("/api/documents/" + result.json()["id"]).status_code == 404


def test_local_requests_are_limited_to_this_reader(tmp_path):
    app = create_app(tmp_path)
    with client(app, remote="192.0.2.5") as c:
        assert c.get("/api/documents").status_code == 403
    with client(app, host="example.org") as c:
        assert c.get("/api/documents").status_code == 403
    with client(app) as c:
        for headers in (
            {"origin": "http://localhost:5000"},
            {"origin": "null"},
            {"sec-fetch-site": "cross-site"},
            {"host": "example.org"},
        ):
            assert c.get("/api/documents", headers=headers).status_code == 403
            assert (
                c.post(
                    "/api/documents", files={"file": ("file.pdf", pdf(["P-100"]))}, headers=headers
                ).status_code
                == 403
            )
        assert c.get("/api/documents").json() == []
