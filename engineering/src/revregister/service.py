"""Review workflow. Every decision is attributable, versioned and independent of extraction."""

import json
from collections import Counter

from .files import install_files, prepared, verify_file
from .model import Manifest, Review, Transition, Work
from .seal import seal
from .store import (
    Actor,
    Store,
    check_version,
    event,
    get_sheet,
    lookup,
    read_history,
    time_log,
    timer,
    touch,
    unpack,
)
from .util import EXTRACTOR, Problem, canonical, digest, new_id, stamp


def create(store: Store, user: Actor, config: Manifest, before, after):
    user.require("reviewer")
    with prepared(store, user, before, after) as staged:
        a, b = (item[1] for item in staged)
        pairs = config.resolve(a["pages"], b["pages"])
        package = new_id()
        now = stamp()
        manifest = config.model_dump(exclude={"pairs"}) | {
            "before": a,
            "after": b,
            "engine": EXTRACTOR,
            "pairing": "explicit" if config.pairs else "position",
            "mapping_digest": digest([p.model_dump() for p in pairs]),
        }
        with store.transaction(True) as db:
            if config.previous:
                prior = lookup(db, user, config.previous)
                pm = json.loads(prior["manifest"])
                if (
                    pm["after"]["sha256"] != a["sha256"]
                    or pm["after_revision"] != config.before_revision
                ):
                    raise Problem("Previous package must end with this exact before issue")
            install_files(store, user, staged)
            db.execute(
                """INSERT INTO packages(id,workspace,name,creator,created,updated,manifest,state)
                VALUES (?,?,?,?,?,?,?,'queued')""",
                (package, user.workspace, config.name, user.name, now, now, canonical(manifest)),
            )
            db.executemany(
                """INSERT INTO sheets(pkg,n,sheet,before_page,after_page,tags,state)
                    VALUES (?,?,?,?,?,?,'pending')""",
                [
                    (package, i, p.sheet, p.before, p.after, canonical(p.tags))
                    for i, p in enumerate(pairs, 1)
                ],
            )
            event(db, package, user.name, "received", manifest, now)
    return package


def header(row):
    return {
        k: row[k]
        for k in (
            "id",
            "workspace",
            "name",
            "version",
            "creator",
            "state",
            "created",
            "updated",
            "failure",
            "approved_digest",
            "approved_at",
            "approved_by",
        )
    } | {"manifest": json.loads(row["manifest"])}


def packages(store, user):
    with store.transaction() as db:
        rows = db.execute(
            """SELECT p.*,count(s.n) AS total,count(s.reviewed) AS done,
                          sum(s.state='pending') as pending,sum(s.state='error') as errors
                          FROM packages p JOIN sheets s ON p.id=s.pkg WHERE workspace=?
                          AND json_extract(p.manifest,'$.kind') IS NULL GROUP BY p.id
                          ORDER BY p.updated DESC,p.id""",
            (user.workspace,),
        )
        return [header(r) | {k: r[k] for k in ("total", "done", "pending", "errors")} for r in rows]


def sheet_summary(s):
    return {
        k: s[k]
        for k in (
            "n",
            "sheet",
            "before_page",
            "after_page",
            "state",
            "version",
            "total",
            "uncertain",
            "possible",
            "reviewer",
            "reviewed",
            "failure",
            "details_hash",
        )
    }


def details(s):
    return (
        sheet_summary(s)
        | {
            "tags": json.loads(s["tags"]),
            "review": json.loads(s["review"]) if s["review"] else None,
            "metrics": json.loads(s["metrics"]) if s["metrics"] else None,
        }
        | (unpack(s["details"], s["details_hash"]) if s["details"] else {})
    )


def get(store, user, pkg):
    with store.transaction() as db:
        p = lookup(db, user, pkg)
        rows = db.execute(
            """SELECT n,sheet,before_page,after_page,state,version,total,uncertain,possible,reviewer,reviewed,
                            failure,details_hash,metrics FROM sheets WHERE pkg=? ORDER BY n""",
            (pkg,),
        ).fetchall()
        metrics = Counter()
        for s in rows:
            if s["metrics"]:
                metrics.update(json.loads(s["metrics"]))
        return header(p) | {
            "sheets": [sheet_summary(s) for s in rows],
            "labor": time_log(db, pkg),
            "metrics": dict(metrics),
            "server_time": stamp(),
        }


def sheet(store, user, pkg, n):
    with store.transaction() as db:
        lookup(db, user, pkg)
        return details(get_sheet(db, pkg, n))


def priority(store, user, pkg, n):
    user.require("reviewer")
    with store.transaction(True) as db:
        p = lookup(db, user, pkg)
        s = get_sheet(db, pkg, n)
        if p["state"] in ("queued", "processing") and s["state"] == "pending":
            db.execute("UPDATE packages SET priority=? WHERE id=?", (n, pkg))


def source(store, user, pkg, side):
    if side not in ("before", "after"):
        raise Problem("Unknown issue", 404)
    with store.transaction() as db:
        ref = json.loads(lookup(db, user, pkg)["manifest"])[side]
    return store.blob(user.workspace, ref["sha256"]), ref


def work(store, user, pkg, entry: Work):
    user.require("approver", "reviewer")
    with store.transaction(True) as db:
        p = lookup(db, user, pkg)
        now = stamp()
        if p["state"] == "approved":
            raise Problem("Approved packages are frozen", 409)
        if entry.action != "stop":
            if user.role == "reviewer" and p["state"] not in ("processing", "review", "failed"):
                raise Problem("This package is not open for review", 409)
            if user.role == "approver" and p["state"] != "submitted":
                raise Problem("Awaiting a submitted register", 409)
        if entry.action == "stop":
            if not timer(db, pkg, user):
                raise Problem("Timer is not running", 409)
            stop_timer(db, user, pkg, now)
        else:
            if entry.action == "start":
                active = db.execute(
                    "SELECT pkg FROM labor WHERE workspace=? AND actor=? AND stopped IS NULL",
                    (user.workspace, user.name),
                ).fetchone()
                if active:
                    raise Problem("Stop your active clock before starting another", 409)
                stopped = None
                manual = None
            else:
                if not entry.seconds or not entry.reason:
                    raise Problem("Log the duration and reason for external work")
                stopped = now
                manual = entry.seconds * 1000
            identity = new_id()
            db.execute(
                "INSERT INTO labor VALUES(?,?,?,?,?,?,?,?,?)",
                (
                    identity,
                    pkg,
                    user.workspace,
                    user.name,
                    user.role,
                    now,
                    stopped,
                    manual,
                    entry.reason,
                ),
            )
            event(
                db,
                pkg,
                user.name,
                "time_" + entry.action,
                {"id": identity, "role": user.role, "manual_ms": manual, "reason": entry.reason},
                now,
            )
        touch(db, pkg)
        return time_log(db, pkg)


def stop_timer(db, user, pkg, now):
    active = timer(db, pkg, user)
    if not active:
        return
    db.execute("UPDATE labor SET stopped=? WHERE id=?", (now, active["id"]))
    event(db, pkg, user.name, "time_stop", {"id": active["id"]}, now)


def require_clock(db, user, pkg):
    if not timer(db, pkg, user):
        raise Problem("Start your work clock before recording decisions", 409)


def save_review(store, user, pkg, n, review: Review):
    user.require("reviewer")
    with store.transaction(True) as db:
        p = lookup(db, user, pkg)
        if p["state"] not in ("review", "processing", "failed"):
            raise Problem("This package is locked", 409)
        require_clock(db, user, pkg)
        row = get_sheet(db, pkg, n)
        if row["state"] != "ready":
            raise Problem("Wait for the sheet evidence", 409)
        check_version(row, review.version)
        review.validate_against(details(row))
        now = stamp()
        body = review.model_dump()
        db.execute(
            """UPDATE sheets SET version=version+1,review=?,reviewer=?,reviewed=? WHERE pkg=? AND n=?""",
            (canonical(body), user.name, now if review.finish else None, pkg, n),
        )
        event(
            db,
            pkg,
            user.name,
            "sheet_confirmed" if review.finish else "draft",
            {"n": n, "review": body, "evidence": row["details_hash"]},
            now,
        )
        touch(db, pkg)
        return sheet_summary(get_sheet(db, pkg, n))


def manifest_rows(db, pkg):
    return list(
        db.execute(
            """SELECT n,sheet,before_page,after_page,tags,state,details_hash,review,
                  reviewed,reviewer FROM sheets WHERE pkg=? ORDER BY n""",
            (pkg,),
        )
    )


def approval_payload(db, p, history=None, signoff=None):
    """Freeze the exact sheet roster, candidate digests, all decisions, labor and source versions."""
    rows = manifest_rows(db, p["id"])
    manifest = json.loads(p["manifest"])
    if not rows or any(s["state"] != "ready" or s["reviewed"] is None or not s["review"] for s in rows):
        raise Problem("Complete every sheet and resolve all errors before handoff", 409)
    roster = [
        {
            "sheet": s["sheet"],
            "before": s["before_page"],
            "after": s["after_page"],
            "tags": json.loads(s["tags"]),
        }
        for s in rows
    ]
    if digest(roster) != manifest["mapping_digest"]:
        raise Problem("Sheet roster verification failed", 409)
    history = history or read_history(db, p["id"])
    if history[0]["payload"] != manifest:
        raise Problem("Input manifest mismatch", 409)
    evidence = {
        e["payload"]["n"]: e["payload"]["digest"] for e in history if e["action"] == "sheet_ready"
    }
    reviews = {e["payload"]["n"]: e for e in history if e["action"] in ("sheet_confirmed", "draft")}
    for s in rows:
        last = reviews.get(s["n"])
        if (
            not last
            or last["action"] != "sheet_confirmed"
            or last["actor"] != s["reviewer"]
            or last["payload"]["review"] != json.loads(s["review"])
            or last["at"] != s["reviewed"]
            or last["payload"]["evidence"] != s["details_hash"]
            or evidence.get(s["n"]) != s["details_hash"]
        ):
            raise Problem("Sheet record does not match history", 409)
    sheet_digests = [
        digest(details(s)) for s in db.execute("SELECT * FROM sheets WHERE pkg=? ORDER BY n", (p["id"],))
    ]
    return seal(header(p), history, sheet_digests, time_log(db, p["id"]), signoff)


def verify_originals(store, user, pkg):
    for side in ("before", "after"):
        path, ref = source(store, user, pkg, side)
        verify_file(path, ref["sha256"])


def transition(store, user, pkg, action, update: Transition):
    allowed = {
        "retry": ("failed", "cancelled"),
        "cancel": ("processing", "queued"),
        "submit": ("review",),
        "return": ("submitted",),
        "approve": ("submitted",),
    }
    if action not in allowed:
        raise Problem("Unknown transition")
    user.require("approver" if action in ("approve", "return") else "reviewer")
    if action in ("approve", "submit"):
        verify_originals(store, user, pkg)
    with store.transaction(True) as db:
        p = lookup(db, user, pkg)
        if p["state"] not in allowed[action]:
            raise Problem("The package is not in the required state", 409)
        check_version(p, update.version)
        now = stamp()
        approval = None
        if action in ("submit", "return", "approve"):
            require_clock(db, user, pkg)
            if not update.note:
                raise Problem("A handoff or approval needs a note")
            stop_timer(db, user, pkg, now)
            if db.execute("SELECT 1 FROM labor WHERE pkg=? AND stopped IS NULL", (pkg,)).fetchone():
                raise Problem("Other review clocks are still active", 409)
        if action == "approve":
            if (
                db.execute(
                    "SELECT 1 FROM sheets WHERE pkg=? AND reviewer=?", (pkg, user.name)
                ).fetchone()
                or p["creator"] == user.name
            ):
                raise Problem("An independent approver is required", 403)
            approval = approval_payload(
                db, p, signoff={"actor": user.name, "at": now, "note": update.note}
            )
        if action == "submit":
            approval_payload(db, p)
        if action == "return":
            db.execute("UPDATE sheets SET reviewed=NULL,version=version+1 WHERE pkg=?", (pkg,))
        if action == "retry":
            db.execute(
                "UPDATE sheets SET state='pending',failure=NULL WHERE pkg=? AND state='error'", (pkg,)
            )
        if action == "cancel":
            for entry in db.execute(
                "SELECT * FROM labor WHERE pkg=? AND stopped IS NULL", (pkg,)
            ).fetchall():
                stop_timer(db, Actor(entry["workspace"], entry["actor"], entry["role"]), pkg, now)
        state = {
            "retry": "queued",
            "cancel": "cancelled",
            "submit": "submitted",
            "return": "review",
            "approve": "approved",
        }[action]
        db.execute(
            """UPDATE packages SET state=?,failure=NULL,worker=NULL,lease=NULL,updated=?,version=version+1,
            approved_digest=?,approved_at=?,approved_by=? WHERE id=?""",
            (state, now, approval, now if approval else None, user.name if approval else None, pkg),
        )
        event(db, pkg, user.name, action, {"note": update.note, "digest": approval}, now)
    return get(store, user, pkg)
