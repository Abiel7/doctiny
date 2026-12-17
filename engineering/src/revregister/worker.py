"""Durable, resumable CPU queue. A worker owns one leased package at a time."""

import json
import logging
import time
from contextlib import ExitStack

import pypdfium2 as pdf

from .extract import extract
from .files import PDF_LOCK, verify_file
from .model import compare
from .store import Store, event, pack
from .util import EXTRACTOR, Problem, canonical, digest, new_id, sha, stamp
from .visual import compare_pair, outside_changes

LEASE = 900_000
logger = logging.getLogger("register")


def claim(store):
    now = stamp()
    with store.transaction(True) as db:
        job = db.execute(
            """SELECT * FROM packages WHERE state='queued' OR (state='processing' AND lease<?)
                ORDER BY updated LIMIT 1""",
            (now,),
        ).fetchone()
        if not job:
            return None
        token = new_id()
        db.execute(
            """UPDATE packages SET state='processing', worker=?, lease=?, efforts=efforts+1,
                    updated=?, version=version+1 WHERE id=?""",
            (token, now + LEASE, now, job["id"]),
        )
        event(db, job["id"], "@cpu", "processing", {"attempt": job["efforts"] + 1})
        return dict(job) | {"worker": token}


def next_sheet(store, job):
    with store.transaction() as db:
        active = db.execute(
            "SELECT priority FROM packages WHERE id=? AND state='processing' AND worker=?",
            (job["id"], job["worker"]),
        ).fetchone()
        if not active:
            return None
        row = db.execute(
            """SELECT n,sheet,before_page,after_page,tags FROM sheets
                  WHERE pkg=? AND state='pending' ORDER BY (n=?) DESC,n LIMIT 1""",
            (job["id"], active["priority"]),
        ).fetchone()
        return dict(row) if row else None


def page_record(store, workspace, doc, doc_hash, number, tags):
    if number is None:
        return None, {}
    key = digest([EXTRACTOR, "page", doc_hash, number, sorted(set(tags))])
    cached = store.cached(workspace, key)
    if cached is not None:
        return cached, {"page_cache_hits": 1}
    with PDF_LOCK:
        pg = doc[number - 1]
        try:
            data, cost = extract(
                pg,
                tags,
                cache_get=lambda k: store.cached(workspace, k),
                cache_put=lambda k, item: store.remember(workspace, k, item),
            )
        finally:
            pg.close()
    data.update(page=number, sha256=doc_hash)
    store.remember(workspace, key, data)
    return data, cost


def analyze(store, job, manifest, docs, sheet):
    if manifest.get("kind") == "document":
        page, stats = page_record(
            store, job["workspace"], docs["source"], manifest["source"]["sha256"], sheet["n"], []
        )
        return {"page": page}, stats
    data = {}
    tags = json.loads(sheet["tags"])
    metrics = {
        "page_cache_hits": 0,
        "inference_calls": 0,
        "ocr_cache_hits": 0,
        "scan_ms": 0.0,
        "processing_ms": 0.0,
    }
    warnings = []
    if manifest["pairing"] == "position":
        warnings.append("confirm_pairing")
    for side in ("before", "after"):
        page, stats = page_record(
            store, job["workspace"], docs[side], manifest[side]["sha256"], sheet[side + "_page"], tags
        )
        data[side] = page
        for key, val in stats.items():
            metrics[key] += val
        if not page:
            warnings.append("no_" + side + "_page")
        else:
            warnings.extend(f"{side}.{flag}" for flag in page["flags"])
    findings = compare(data["before"], data["after"], tags)
    if not findings:
        warnings.append("no_candidates")
    visual, stats = compare_pair(store, job["workspace"], docs, data, manifest)
    metrics.update(stats)
    if manifest.get("revision_cell") and not (visual and visual.get("issue_evidence")):
        warnings.append("verify_issue_cell")
    if outside_changes(data, findings, visual):
        warnings.append("visual_difference_outside_proposal")
    data.update(findings=findings, warnings=warnings, visual=visual)
    return data, metrics


def save(store, job, n, details, stats, failure=None):
    body = pack(details) if details else None
    checksum = sha(body) if body else None
    findings = (details or {}).get("findings", [])
    index = None
    if details and "page" in details:
        index = [hit["tag"] for hit in details["page"]["occurrences"]]
    state = "error" if failure else "ready"
    now = stamp()
    with store.transaction(True) as db:
        token = db.execute(
            """UPDATE packages SET lease=?,updated=?,version=version+1,
        priority=CASE WHEN priority=? THEN NULL ELSE priority END
        WHERE id=? AND worker=? AND state='processing'""",
            (now + LEASE, now, n, job["id"], job["worker"]),
        )
        if not token.rowcount:
            return False
        db.execute(
            """UPDATE sheets SET state=?, version=version+1,details=?,details_hash=?,total=?,
               uncertain=?,possible=?,metrics=?,failure=?,tags=coalesce(?,tags) WHERE pkg=? AND n=?""",
            (
                state,
                body,
                checksum,
                len(index) if index is not None else len(findings),
                sum(i["kind"] == "uncertain" for i in findings),
                sum(i["kind"] not in ("unchanged", "uncertain") for i in findings),
                canonical(stats),
                failure,
                canonical(index) if index is not None else None,
                job["id"],
                n,
            ),
        )
        event(
            db,
            job["id"],
            "@cpu",
            "sheet_" + state,
            {"n": n, "digest": checksum, "stats": stats, "error": failure},
        )
        return True


def finish(store, job, wall, cpu, error=None):
    with store.transaction(True) as db:
        row = db.execute(
            "SELECT * FROM packages WHERE id=? AND worker=? AND state='processing'",
            (job["id"], job["worker"]),
        ).fetchone()
        if not row:
            return
        if error:
            db.execute(
                "UPDATE sheets SET state='error', failure=? WHERE pkg=? AND state='pending'",
                (error, job["id"]),
            )
        failed = db.execute(
            "SELECT COUNT(*) FROM sheets WHERE pkg=? AND state IN ('pending','error')", (job["id"],)
        ).fetchone()[0]
        done = "ready" if json.loads(job["manifest"]).get("kind") == "document" else "review"
        status = "failed" if error or failed else done
        db.execute(
            """UPDATE packages SET state=?,version=version+1,worker=NULL,lease=NULL,priority=NULL,updated=?,failure=?
                    WHERE id=?""",
            (
                status,
                stamp(),
                error or (f"{failed} sheet(s) require retry" if failed else None),
                job["id"],
            ),
        )
        event(
            db,
            job["id"],
            "@cpu",
            status,
            {
                "failed_sheets": failed,
                "wall_ms": round(wall * 1000, 3),
                "cpu_ms": round(cpu * 1000, 3),
                "error": error,
            },
        )


def run_one(store):
    job = claim(store)
    if not job:
        return False
    start = time.perf_counter()
    cpu = time.process_time()
    error = None
    try:
        manifest = json.loads(job["manifest"])
        with ExitStack() as stack:
            docs = {}
            sources = ("source",) if manifest.get("kind") == "document" else ("before", "after")
            for side in sources:
                h = manifest[side]["sha256"]
                path = store.blob(job["workspace"], h)
                verify_file(path, h)
                with PDF_LOCK:
                    docs[side] = stack.enter_context(pdf.PdfDocument(path))
            while row := next_sheet(store, job):
                begin = time.perf_counter()
                details = None
                stats = {}
                failure = None
                try:
                    details, stats = analyze(store, job, manifest, docs, row)
                except Exception as exc:  # noqa: BLE001 - Preserve failed work in the durable queue.
                    failure = (
                        str(exc)
                        if isinstance(exc, Problem)
                        else "Processing failed. Check the source or retry."
                    )
                    logger.warning("Page job %s/%s failed (%s)", job["id"], row["n"], type(exc).__name__)
                stats["wall_ms"] = round(1000 * (time.perf_counter() - begin), 4)
                if not save(store, job, row["n"], details, stats, failure):
                    break
    except Exception as exc:  # noqa: BLE001 - Preserve failed work in the durable queue.
        logger.warning("Job %s failed (%s)", job["id"], type(exc).__name__)
        error = str(exc) if isinstance(exc, Problem) else "Document processing failed"
    finally:
        finish(store, job, time.perf_counter() - start, time.process_time() - cpu, error)
    return True


def serve(store: Store, once=False):
    while True:
        busy = run_one(store)
        if once:
            return
        if not busy:
            time.sleep(0.25)
