"""Build review sheets, traceable decisions and the independent judge's submission."""

import csv
import io
import json
import zipfile
from typing import ClassVar

from .model import MUTATIONS
from .service import approval_payload, details, header, verify_originals
from .store import lookup, read_history, time_log
from .util import Problem, canonical, iso, sha


def outcome_record(d):
    return {k: d[k] for k in ("outcome", "old", "new", "old_box", "new_box")}


def auto_stage(s):
    if s["state"] != "ready":
        return {"status": "unsupported", "changes": []}
    uncertain = bool(s["warnings"] or not s["findings"])
    changes = []
    for f in s["findings"]:
        if f["kind"] == "uncertain" or f["flags"]:
            uncertain = True
        if f["kind"] in MUTATIONS:
            old = s["before"]["occurrences"][f["before"][0]]["box"] if f["before"] else None
            new = s["after"]["occurrences"][f["after"][0]]["box"] if f["after"] else None
            changes.append(
                {"outcome": f["kind"], "old": f["old"], "new": f["new"], "old_box": old, "new_box": new}
            )
    # These are hypotheses. The service never signs an automatic clearance.
    return {
        "status": "unresolved" if uncertain else ("changed" if changes else "clear"),
        "changes": changes,
    }


def final_stage(s, approved):
    if not approved:
        return {"status": "unresolved", "changes": []}
    changes = [outcome_record(d) for d in s["review"]["decisions"] if d["outcome"] in MUTATIONS]
    return {"status": "changed" if changes else "clear", "changes": changes}


def identities(m):
    return {k: {**m[k], "revision": m[k + "_revision"]} for k in ("before", "after")}


def pairing(s):
    return {"sheet": s["sheet"], "before": s["before_page"], "after": s["after_page"]}


def clean(value):
    if isinstance(value, (dict, tuple, list)):
        value = canonical(value)
    if isinstance(value, str):
        value = "".join(c if c in "\t\n\r" or ord(c) >= 32 else " " for c in value)
        if value.lstrip().startswith(("=", "+", "-", "@")) or value.startswith(("\t", "\r", "\n")):
            value = "'" + value
    return value


class Tables:
    headers: ClassVar[dict[str, list[str]]] = {
        "Decisions": [
            "Sheet",
            "Before page",
            "After page",
            "Row ID",
            "Proposal",
            "Decision",
            "Previous tag",
            "New tag",
            "Before region",
            "After region",
            "Reviewer",
            "Explanation",
        ],
        "Sheets": [
            "Sheet",
            "Before page",
            "After page",
            "Reviewer",
            "Confirmed UTC",
            "Sheet note",
            "Warnings",
            "Candidate digest",
        ],
        "Locations": [
            "Sheet",
            "Issue",
            "Page",
            "Source SHA-256",
            "Occurrence",
            "Tag",
            "Method",
            "Left",
            "Top",
            "Right",
            "Bottom",
            "Confidence",
            "Flags",
        ],
        "Issue cells": [
            "Sheet",
            "Issue",
            "Page",
            "Label",
            "Left",
            "Top",
            "Right",
            "Bottom",
            "Text start",
            "Text stop",
        ],
        "Visual differences": [
            "Sheet",
            "Before page",
            "After page",
            "Method",
            "Left",
            "Top",
            "Right",
            "Bottom",
        ],
        "Labor": ["User", "Role", "Start UTC", "End UTC", "Seconds", "Source", "Reason"],
        "Approval": [
            "Package",
            "From",
            "To",
            "Approver",
            "Approved UTC",
            "Digest",
            "Before SHA-256",
            "After SHA-256",
        ],
    }

    def __init__(self, kind):
        self.kind = kind
        if kind == "csv":
            self.buffer = io.StringIO(newline="")
            self.writer = csv.writer(self.buffer)
            self.writer.writerow(self.headers["Decisions"])
        else:
            from openpyxl import Workbook
            from openpyxl.cell import WriteOnlyCell
            from openpyxl.styles import Font, PatternFill
            from openpyxl.utils import get_column_letter

            self.book = Workbook(write_only=True)
            for title, head in self.headers.items():
                page = self.book.create_sheet(title)
                page.freeze_panes = "B2"
                hdr = []
                for i, name in enumerate(head, 1):
                    cell = WriteOnlyCell(page, value=name)
                    cell.font = Font(name="Calibri", color="FFFFFF", bold=True)
                    cell.fill = PatternFill("solid", fgColor="173D4B")
                    page.column_dimensions[get_column_letter(i)].width = (
                        40
                        if name
                        in (
                            "Explanation",
                            "Sheet note",
                            "Reason",
                            "Flags",
                            "Before region",
                            "After region",
                        )
                        else max(16, len(name) + 4)
                    )
                    hdr.append(cell)
                page.append(hdr)

    def write(self, table, row):
        if self.kind == "csv":
            if table == "Decisions":
                self.writer.writerow([clean(i) for i in row])
        else:
            self.book[table].append([clean(i) for i in row])

    def finish(self):
        if self.kind == "csv":
            return self.buffer.getvalue().encode("utf-8-sig")
        f = io.BytesIO()
        self.book.save(f)
        return f.getvalue()


def add_sheet(tables, s):
    label = s["sheet"]
    tables.write(
        "Sheets",
        [
            label,
            s["before_page"],
            s["after_page"],
            s["reviewer"],
            iso(s["reviewed"]),
            s["review"]["note"],
            s["warnings"],
            s["details_hash"],
        ],
    )
    if s["visual"]:
        for side, label_info in (s["visual"].get("issue_evidence") or {}).items():
            tables.write(
                "Issue cells",
                [
                    label,
                    side,
                    s[side + "_page"],
                    label_info["label"],
                    *label_info["box"],
                    label_info["start"],
                    label_info["stop"],
                ],
            )
        for box in s["visual"]["boxes"]:
            tables.write(
                "Visual differences",
                [label, s["before_page"], s["after_page"], s["visual"]["method"], *box],
            )
    proposals = {v["id"]: v["kind"] for v in s["findings"]}
    for d in s["review"]["decisions"]:
        tables.write(
            "Decisions",
            [
                label,
                s["before_page"],
                s["after_page"],
                d["id"],
                proposals.get(d["id"], "manual"),
                d["outcome"],
                d["old"],
                d["new"],
                d["old_box"],
                d["new_box"],
                s["reviewer"],
                d["note"],
            ],
        )
    for k in ("before", "after"):
        p = s[k]
        if not p:
            continue
        for i, item in enumerate(p["occurrences"]):
            tables.write(
                "Locations",
                [
                    label,
                    k,
                    p["page"],
                    p["sha256"],
                    i,
                    item["tag"],
                    item["route"],
                    *item["box"],
                    item.get("confidence"),
                    item["flags"],
                ],
            )


def submission_info(p, work):
    return dict(
        id=p["id"],
        **identities(json.loads(p["manifest"])),
        sheets=[],
        labor=[
            {"actor": x["actor"], "role": x["role"], "ms": x["elapsed_ms"], "ref": x["id"]} for x in work
        ],
        costs_usd=dict.fromkeys(
            (
                "service",
                "compute",
                "storage",
                "network",
                "setup",
                "integration",
                "support",
                "corrections",
                "other",
            )
        ),
        approval=p["approved_digest"],
        receipt_sha256=None,
    )


def build(store, user, pkg, kind, target):
    if kind not in ("zip", "xlsx", "csv", "trial", "draft"):
        raise Problem("Unknown export format")
    verify_originals(store, user, pkg)
    with store.transaction() as db:
        p = lookup(db, user, pkg)
        approved = p["state"] == "approved"
        if kind != "draft" and not approved:
            raise Problem("An independent approval is required for this export", 409)
        history = read_history(db, pkg)
        if approved:
            last = history[-1]
            if (
                last["action"] != "approve"
                or last["actor"] != p["approved_by"]
                or last["at"] != p["approved_at"]
                or last["payload"]["digest"] != p["approved_digest"]
                or approval_payload(db, p, history) != p["approved_digest"]
            ):
                raise Problem("Approval verification failed", 409)
        work = time_log(db, pkg)
        trial = submission_info(p, work)
        metadata = header(p) | {
            "labor": work,
            "trail_digest": history[-1]["hash"],
            "coordinates": "Displayed page, [left, top, right, bottom] fractions, origin at top left. Page numbers start at 1.",
        }
        m = metadata["manifest"]
        tables = Tables("csv" if kind == "csv" else "xlsx") if kind in ("zip", "xlsx", "csv") else None
        if tables:
            tables.write(
                "Approval",
                [
                    p["name"],
                    m["before_revision"],
                    m["after_revision"],
                    p["approved_by"],
                    iso(p["approved_at"]),
                    p["approved_digest"],
                    m["before"]["sha256"],
                    m["after"]["sha256"],
                ],
            )
            for w in work:
                tables.write(
                    "Labor",
                    [
                        w["actor"],
                        w["role"],
                        iso(w["started"]),
                        iso(w["stopped"]),
                        w["elapsed_ms"] / 1000,
                        "external" if w["manual_ms"] else "clock",
                        w["reason"],
                    ],
                )
        archive = (
            zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=3)
            if kind == "zip"
            else None
        )
        hashes = {}

        def include(name, contents):
            if not isinstance(contents, bytes):
                contents = canonical(contents).encode()
            archive.writestr(name, contents)
            hashes[name] = sha(contents)

        try:
            for dbrow in db.execute("SELECT * FROM sheets WHERE pkg=? ORDER BY n", (pkg,)):
                s = details(dbrow)
                if archive:
                    include(f"sheets/{s['n']:04d}.json", s)
                if tables:
                    add_sheet(tables, s)
                trial["sheets"].append(
                    pairing(s) | {"auto": auto_stage(s), "final": final_stage(s, approved)}
                )
            if archive:
                include("metadata.json", metadata)
                include("audit.json", history)
                include("register.xlsx", tables.finish())
                include("trial-package.json", trial)
                for side in ("before", "after"):
                    ref = m[side]["sha256"]
                    archive.write(store.blob(user.workspace, ref), side + ".pdf")
                    hashes[side + ".pdf"] = ref
                include("SHA256SUMS", "".join(f"{v}  {k}\n" for k, v in sorted(hashes.items())).encode())
            elif tables:
                target.write(tables.finish())
            elif kind == "trial":
                target.write(canonical(trial).encode())
            else:
                target.write(
                    canonical(
                        {
                            "watermark": "UNAPPROVED — FOR ADJUDICATION ONLY",
                            "metadata": metadata,
                            "extraction": trial,
                        }
                    ).encode()
                )
        finally:
            if archive:
                archive.close()
