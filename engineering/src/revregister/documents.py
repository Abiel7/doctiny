"""Single drawing sets use the durable CPU queue, without revision or approval semantics."""

import csv
import io
import json

from .files import install_files, prepared
from .store import event, get_sheet, lookup, unpack
from .util import EXTRACTOR, Problem, canonical, new_id, stamp


def create(store, user, stream, filename):
    user.require("reviewer")
    name = (filename or "").replace("\\", "/").split("/")[-1]
    name = "".join(c for c in name if c.isprintable()).strip()[:200] or "Drawing.pdf"
    with prepared(store, user, stream) as staged:
        source = staged[0][1]
        doc = new_id()
        now = stamp()
        manifest = {"kind": "document", "source": source, "engine": EXTRACTOR}
        with store.transaction(True) as db:
            install_files(store, user, staged)
            db.execute(
                """INSERT INTO packages(id, workspace, name, creator, created, updated, manifest, state)
                   VALUES (?,?,?,?,?,?,?,'queued')""",
                (doc, user.workspace, name, user.name, now, now, canonical(manifest)),
            )
            db.executemany(
                "INSERT INTO sheets(pkg,n,sheet,tags,state) VALUES(?,?,?,'[]','pending')",
                ((doc, i, f"Page {i}") for i in range(1, source["pages"] + 1)),
            )
            event(db, doc, user.name, "document_received", manifest, now)
    return info(store, user, doc)


def summary(db, row):
    counts = db.execute(
        """SELECT sum(state='ready') AS ready, sum(state='error') AS errors,
                  sum(total) AS locations FROM sheets WHERE pkg=?""",
        (row["id"],),
    ).fetchone()
    return (
        {k: row[k] for k in ("id", "name", "state", "created", "failure", "version")}
        | dict(counts)
        | {"source": json.loads(row["manifest"])["source"]}
    )


def recent(store, user):
    with store.transaction() as db:
        docs = db.execute(
            """SELECT * FROM packages WHERE workspace=?
                    AND json_extract(manifest,'$.kind')='document' ORDER BY created DESC,id""",
            (user.workspace,),
        )
        return [summary(db, d) for d in docs]


def info(store, user, doc):
    with store.transaction() as db:
        return summary(db, lookup(db, user, doc, document=True))


def source(store, user, doc):
    with store.transaction() as db:
        record = lookup(db, user, doc, document=True)
        ref = json.loads(record["manifest"])["source"]
    return store.blob(user.workspace, ref["sha256"]), ref


def page(store, user, doc, n):
    with store.transaction() as db:
        record = lookup(db, user, doc, document=True)
        s = get_sheet(db, doc, n)
        result = {
            "document": summary(db, record),
            "number": n,
            "state": s["state"],
            "failure": s["failure"],
        }
        if s["state"] == "ready":
            result.update(unpack(s["details"], s["details_hash"]))
            result["metrics"] = json.loads(s["metrics"])
    return result


def priority(store, user, doc, n):
    user.require("reviewer")
    with store.transaction(True) as db:
        lookup(db, user, doc, document=True)
        if get_sheet(db, doc, n)["state"] == "pending":
            db.execute(
                "UPDATE packages SET priority=? WHERE id=? AND state IN ('processing','queued')",
                (n, doc),
            )


def retry(store, user, doc):
    user.require("reviewer")
    with store.transaction(True) as db:
        record = lookup(db, user, doc, document=True)
        if record["state"] != "failed":
            raise Problem("Only failed extractions can be retried", 409)
        db.execute(
            "UPDATE sheets SET state='pending',failure=NULL WHERE pkg=? AND state='error'", (doc,)
        )
        db.execute(
            "UPDATE packages SET state='queued',failure=NULL,version=version+1,updated=? WHERE id=?",
            (stamp(), doc),
        )
        event(db, doc, user.name, "retry_document", {})
    return info(store, user, doc)


def search(store, user, doc, query, offset):
    """Use a compact per-page index to navigate duplicates without unpacking OCR for every page."""
    q = query.strip().casefold()
    hits = []
    count = 0
    with store.transaction() as db:
        lookup(db, user, doc, document=True)
        for row in db.execute(
            "SELECT n,tags FROM sheets WHERE pkg=? AND state='ready' ORDER BY n", (doc,)
        ):
            for i, label in enumerate(json.loads(row["tags"])):
                if q not in label.casefold():
                    continue
                if offset <= count < offset + 100:
                    hits.append({"tag": label, "page": row["n"], "index": i})
                count += 1
    return {"locations": hits, "count": count}


def export(store, user, doc, kind):
    """Emit a complete, ordered export. Never silently drop pending or unsuccessful pages."""
    with store.transaction() as db:
        record = lookup(db, user, doc, document=True)
        if record["state"] != "ready":
            raise Problem("Finish processing every page before exporting", 409)
        ref = json.loads(record["manifest"])["source"]

    def rows():
        # StreamingResponse can resume the iterator on a different pool thread.
        # Close the SQLite connection before yielding each batch.
        for first in range(1, ref["pages"] + 1, 8):
            with store.transaction() as db:
                batch = db.execute(
                    "SELECT n,details,details_hash FROM sheets WHERE pkg=? AND n>=? ORDER BY n LIMIT 8",
                    (doc, first),
                ).fetchall()
            yield from batch

    def content():
        buffer = io.StringIO()
        writer = csv.writer(buffer)
        if kind == "csv":
            writer.writerow(
                [
                    "Page",
                    "Tag",
                    "Source",
                    "Left",
                    "Top",
                    "Right",
                    "Bottom",
                    "Confidence",
                    "Flags",
                    "PDF SHA-256",
                ]
            )
            yield "\ufeff" + buffer.getvalue()
        elif kind == "json":
            yield '{"source":' + canonical(ref) + ',"pages":['
        for row in rows():
            p = unpack(row["details"], row["details_hash"])["page"]
            if kind == "json":
                yield ("," if row["n"] > 1 else "") + canonical(p)
            elif kind == "txt":
                scan = "\n".join(line["text"] for line in (p["ocr"] or {}).get("lines", []))
                yield (
                    f"--- Page {row['n']} ---\n"
                    + p["native_text"]
                    + ("\n\n[OCR]\n" + scan if scan else "")
                    + "\n\n"
                )
            else:
                buffer.seek(0)
                buffer.truncate(0)
                for hit in p["occurrences"]:
                    writer.writerow(
                        [
                            row["n"],
                            hit["tag"],
                            hit["route"],
                            *hit["box"],
                            hit.get("confidence"),
                            " ".join(hit["flags"]),
                            ref["sha256"],
                        ]
                    )
                yield buffer.getvalue()
        if kind == "json":
            yield "]}"

    return content()
