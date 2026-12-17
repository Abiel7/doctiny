import io

import pytest
from reportlab.pdfgen.canvas import Canvas

from revregister import service as svc
from revregister.model import Manifest, Review, Transition, Work
from revregister.store import Store, read_history
from revregister.util import Problem
from revregister.worker import run_one


def pdf(*pages):
    file = io.BytesIO()
    c = Canvas(file, pagesize=(800, 580), invariant=True)
    for page in pages:
        c.setFont("Helvetica", 12)
        for i, item in enumerate(page):
            c.drawString(30, 500 - 35 * i, item)
        c.showPage()
    c.save()
    file.seek(0)
    return file


@pytest.fixture
def people(tmp_path):
    db = Store(tmp_path)
    return (
        db,
        *[
            db.authenticate(db.issue(ws, person, role))
            for ws, person, role in [
                ("North", "Reviewer", "reviewer"),
                ("North", "Approver", "approver"),
                ("North", "Observer", "observer"),
                ("Other", "Reviewer", "reviewer"),
            ]
        ],
    )


def pack(db, user):
    return svc.create(
        db,
        user,
        Manifest(
            name="Utility schedule",
            before_revision="C",
            after_revision="D",
            pairs=[{"sheet": "Process", "before": 1, "after": 1, "tags": ["P-100", "V001"]}],
        ),
        pdf(["P-100", "V001", "V001", "TT-127"]),
        pdf(["P-101", "V001", "V001", "TT-127"]),
    )


def decisions(s):
    return [
        {
            "id": f["id"],
            "old": f["old"],
            "new": f["new"],
            "outcome": f["kind"] if f["kind"] != "uncertain" else "unchanged",
            "old_box": s["before"]["occurrences"][f["before"][0]]["box"] if f["before"] else None,
            "new_box": s["after"]["occurrences"][f["after"][0]]["box"] if f["after"] else None,
            "note": "Checked both issues.",
        }
        for f in s["findings"]
    ]


def sign(db, user, pkg):
    s = svc.sheet(db, user, pkg, 1)
    return svc.save_review(
        db,
        user,
        pkg,
        1,
        Review(version=s["version"], decisions=decisions(s), finish=True, note="Checked sheet"),
    )


def move(db, user, pkg, act):
    return svc.transition(
        db,
        user,
        pkg,
        act,
        Transition(version=svc.get(db, user, pkg)["version"], note="Checked the register."),
    )


def start(db, user, pkg):
    svc.work(db, user, pkg, Work(action="start"))


def test_flow(people):
    db, r, a, o, other = people
    id = pack(db, r)
    assert svc.packages(db, other) == []
    with pytest.raises(Problem, match="not found"):
        svc.sheet(db, other, id, 1)
    assert run_one(db)
    s = svc.sheet(db, r, id, 1)
    assert s["state"] == "ready"
    assert s["metrics"]["inference_calls"] == 0
    assert [x["kind"] for x in s["findings"]] == ["renamed", "uncertain", "uncertain"]
    assert len(s["before"]["occurrences"]) == 4
    with pytest.raises(Problem):
        start(db, o, id)
    with pytest.raises(Problem):
        sign(db, r, id)
    start(db, r, id)
    with pytest.raises(Problem):
        move(db, r, id, "submit")
    sign(db, r, id)
    with pytest.raises(Problem):
        svc.save_review(db, r, id, 1, Review(version=s["version"], decisions=[]))
    assert move(db, r, id, "submit")["state"] == "submitted"
    with pytest.raises(Problem):
        move(db, r, id, "approve")
    start(db, a, id)
    move(db, a, id, "return")
    assert svc.get(db, r, id)["sheets"][0]["reviewed"] is None
    start(db, r, id)
    sign(db, r, id)
    move(db, r, id, "submit")
    start(db, a, id)
    assert move(db, a, id, "approve")["approved_digest"]
    with pytest.raises(Problem):
        sign(db, r, id)
    with db.transaction() as con:
        p = svc.lookup(con, o, id)
        assert svc.approval_payload(con, p) == p["approved_digest"]
        assert read_history(con, id)[-1]["action"] == "approve"


def test_untagged_line_cannot_clear(people):
    from revregister.deliver import auto_stage

    def drawing(revised):
        stream = io.BytesIO()
        c = Canvas(stream, pagesize=(1000, 700), invariant=True)
        c.drawString(30, 620, "P-100")
        if revised:
            c.line(20, 20, 420, 20)
        c.showPage()
        c.save()
        stream.seek(0)
        return stream

    db, r, *_ = people
    config = Manifest(
        name="Line change",
        before_revision="B",
        after_revision="D",
        pairs=[{"sheet": "D", "before": 1, "after": 1}],
    )
    for i in range(2):
        pkg = svc.create(db, r, config, drawing(False), drawing(True))
        assert run_one(db)
        s = svc.sheet(db, r, pkg, 1)
        assert s["metrics"]["inference_calls"] == 0
        assert s["findings"][0]["kind"] == "unchanged"
        assert s["visual"]["boxes"][0][1] > 0.96
        assert "visual_difference_outside_proposal" in s["warnings"]
        assert auto_stage(s)["status"] == "unresolved"
        assert s["metrics"].get("visual_cache_hits", 0) == i


def test_revision_object_keeps_neighboring_geometry(people):
    from revregister.deliver import auto_stage

    def issue(letter, extra=False):
        buf = io.BytesIO()
        c = Canvas(buf, pagesize=(1000, 1000), invariant=True)
        c.drawString(80, 300, "P-001")
        c.drawString(800, 100, letter)
        if extra:
            c.line(800, 102, 811, 102)
        c.showPage()
        c.save()
        buf.seek(0)
        return buf

    db, r, *_ = people
    cfg = Manifest(
        name="Utility",
        before_revision="A",
        after_revision="B",
        revision_cell=[0.795, 0.875, 0.84, 0.915],
        pairs=[{"sheet": "A", "before": 1, "after": 1}],
    )
    for after, extra, expected in [
        ("B", False, "clear"),
        ("B", True, "unresolved"),
        ("C", False, "unresolved"),
    ]:
        pkg = svc.create(db, r, cfg, issue("A"), issue(after, extra))
        run_one(db)
        s = svc.sheet(db, r, pkg, 1)
        assert auto_stage(s)["status"] == expected
        if after == "C":
            assert s["visual"]["issue_evidence"] is None and "verify_issue_cell" in s["warnings"]
        else:
            assert s["visual"]["issue_evidence"]["after"]["label"] == "B"
            assert bool(s["visual"]["pixels"]) == extra
