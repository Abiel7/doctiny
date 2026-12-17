import hashlib
import io
import json
import zipfile

import pytest
from fastapi.testclient import TestClient
from test_workflow import decisions, pdf

from revregister.api import create_app
from revregister.util import Problem
from revregister.verify import verify
from revregister.worker import run_one


def changed_zip(content, member, alter):
    target = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(content)) as original, zipfile.ZipFile(target, "w") as result:
        sums = {}
        for name in original.namelist():
            if name == "SHA256SUMS":
                continue
            data = original.read(name)
            if name == member:
                data = alter(data)
            result.writestr(name, data)
            sums[name] = hashlib.sha256(data).hexdigest()
        result.writestr("SHA256SUMS", "".join(f"{v}  {k}\n" for k, v in sorted(sums.items())))
    target.seek(0)
    return target


def test_end_to_end(tmp_path):
    app = create_app(tmp_path, accounts=True)
    db = app.state.store

    def user(role, ws="one"):
        return {"Authorization": "Bearer " + db.issue(ws, role, role)}

    rev, appv, obs, other = user("reviewer"), user("approver"), user("observer"), user("observer", "two")
    with TestClient(app) as c:
        assert c.get("/healthz").json()["compute"] == "CPU"
        assert c.get("/api/packages").status_code == 401
        assert c.get("/api/me", headers=rev).json()["role"] == "reviewer"
        assert c.get("/api/schema", headers=rev).status_code == 200
        source = pdf(["FT-130", "V001", "V001"]).read()
        target = pdf(["FT-139", "V001", "V001"]).read()
        manifest = {"name": "Revision pair", "before_revision": "C", "after_revision": "D"}

        def upload(user=rev, old=source, **extra):
            return c.post(
                "/api/packages",
                files={"before": ("A.pdf", old), "after": ("B.pdf", target)},
                data={"config": json.dumps(manifest | extra)},
                headers=user,
            )

        assert upload(obs).status_code == 403
        assert upload(old=b"bad").status_code == 422
        assert upload(pairs=[{"sheet": "extra", "before": 2, "after": 1}]).status_code == 422
        created = upload()
        assert created.status_code == 202, created.text
        pkg = "/api/packages/" + created.json()["id"]

        def get(route="", user=rev):
            return c.get(pkg + route, headers=user)

        def clock(user, action, **kwargs):
            r = c.post(pkg + "/clock", headers=user, json={"action": action, **kwargs})
            assert r.status_code == 200, r.text

        def action(user, kind):
            r = c.post(
                pkg + "/actions/" + kind,
                headers=user,
                json={"version": get().json()["version"], "note": "Reviewed both issues"},
            )
            assert r.status_code == 200, r.text
            return r.json()

        assert get(user=other).status_code == 404
        assert get("/sources/before", obs).content == source
        assert get("/sources/after/1.png?clip=0.1,0.1,0.7,0.7").content[:4] == b"\x89PNG"
        assert get("/sources/before/2.png").status_code == 404
        assert get("/sources/after/1.png?clip=0.1,nan,0.7,0.7").status_code == 422
        assert get("/export/zip").status_code == 409
        assert get("/export/draft").json()["watermark"].startswith("UNAPPROVED")
        action(rev, "cancel")
        assert not run_one(db)
        action(rev, "retry")
        assert run_one(db)
        clock(rev, "start")
        s = get("/sheets/1").json()

        def review(rows):
            return c.put(
                pkg + "/sheets/1/review",
                headers=rev,
                json={
                    "version": s["version"],
                    "decisions": rows,
                    "note": "verified all pages",
                    "finish": True,
                },
            )

        assert review([]).status_code == 422
        rows = decisions(s)
        assert review(rows[:-1] + [rows[-1] | {"outcome": "uncertain"}]).status_code == 422
        assert review(rows).status_code == 200
        assert review(rows).status_code == 409
        clock(rev, "add", seconds=179, reason="Independent paper check")
        action(rev, "submit")
        clock(appv, "start")
        approval = action(appv, "approve")
        pin = approval["approved_digest"]
        trial = get("/export/trial", obs).json()
        assert trial["approval"] == pin and trial["sheets"][0]["final"]["status"] == "changed"
        assert sum(x["ms"] for x in trial["labor"]) >= 179000
        bundle = get("/export/zip", obs)
        assert bundle.status_code == 200
        assert "Verified 1 sheets" in verify(io.BytesIO(bundle.content), pin)
        with pytest.raises(Problem):
            verify(io.BytesIO(bundle.content), "a" * 64)
        for name, transform in [
            ("before.pdf", lambda b: b + b"!"),
            ("trial-package.json", lambda b: b.replace(b"FT-139", b"FT-149")),
            ("sheets/0001.json", lambda b: b.replace(b"FT-139", b"FT-149")),
            ("metadata.json", lambda b: b.replace(b"paper check", b"office check")),
            ("audit.json", lambda b: b.replace(b"paper check", b"office check")),
        ]:
            with pytest.raises(Problem):
                verify(changed_zip(bundle.content, name, transform), pin)
        assert b"FT-139" in get("/export/csv").content
        assert upload(previous=created.json()["id"]).status_code == 422
        assert upload().status_code == 202
        assert run_one(db)
        assert c.get("/api/packages", headers=rev).json()[0]["state"] == "review"
        with db.transaction(True) as con:
            con.execute("UPDATE labor SET manual_ms=45 WHERE manual_ms IS NOT NULL")
        assert get("/export/zip").status_code == 409
