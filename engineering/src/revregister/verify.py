"""Verify an exported register using a separately held approval digest."""

import hashlib
import io
import json
import zipfile

from .deliver import Tables, add_sheet, auto_stage, clean, final_stage, pairing, submission_info
from .seal import seal
from .util import Problem, canonical, digest, iso


def require(test, detail):
    if not test:
        raise Problem("Invalid archive. " + detail)


def verify(archive, pin):
    try:
        with zipfile.ZipFile(archive) as z:
            return _read(z, pin)
    except (KeyError, ValueError, IndexError, TypeError, zipfile.BadZipFile, EOFError) as exc:
        raise Problem("Invalid or incomplete archive") from exc


class Expected:
    def __init__(self, book):
        self.rows = {n: book[n].values for n in Tables.headers}
        require(list(book.sheetnames) == list(self.rows), "Workbook sheets differ")
        for k, h in Tables.headers.items():
            self.write(k, h)

    def write(self, k, row):
        expected = [clean(x) for x in row]
        found = list(next(self.rows[k], ()))
        found += [None] * (len(expected) - len(found))
        require(len(found) == len(expected), "Workbook width differs")
        for a, b in zip(found, expected):
            if b == "":
                b = None
            if type(b) is float and type(a) in (int, float) and abs(a - b) < 1e-10:
                continue
            require(a == b, f"Workbook cell differs in {k}")

    def finish(self):
        require(
            all(next(stream, None) is None for stream in self.rows.values()), "Unexpected workbook rows"
        )


def _read(z, pin):
    from openpyxl import load_workbook

    names = set(z.namelist())
    require(len(names) == len(z.namelist()), "Duplicate members")
    sums = {}
    for name in sorted(names - {"SHA256SUMS"}):
        with z.open(name) as f:
            sums[name] = hashlib.file_digest(f, "sha256").hexdigest()
    require(
        z.read("SHA256SUMS") == "".join(f"{v}  {n}\n" for n, v in sums.items()).encode(),
        "Member checksums differ",
    )

    def obj(name):
        return json.loads(z.read(name))

    m = obj("metadata.json")
    h = obj("audit.json")
    trail = "0" * 64
    for i, e in enumerate(h, 1):
        val = {k: v for k, v in e.items() if k != "hash"}
        require(
            e["pkg"] == m["id"] and e["seq"] == i and e["prev"] == trail and digest(val) == e["hash"],
            "Broken event chain",
        )
        trail = e["hash"]
    require(
        h[-1]["action"] == "approve"
        and m["state"] == "approved"
        and m["trail_digest"] == trail
        and m["approved_at"] == h[-1]["at"] == m["updated"]
        and m["approved_by"] == h[-1]["actor"]
        and m["approved_digest"] == h[-1]["payload"]["digest"] == pin,
        "Approval does not match the independent receipt",
    )
    manifest = m["manifest"]
    for side in ("before", "after"):
        name = side + ".pdf"
        ref = manifest[side]
        require(
            sums[name] == ref["sha256"] and z.getinfo(name).file_size == ref["bytes"], "Source differs"
        )
    trial = submission_info(m | {"manifest": canonical(manifest)}, m["labor"])
    wb = load_workbook(io.BytesIO(z.read("register.xlsx")), read_only=True, data_only=False)
    try:
        expected = Expected(wb)
        expected.write(
            "Approval",
            [
                m["name"],
                manifest["before_revision"],
                manifest["after_revision"],
                m["approved_by"],
                iso(m["approved_at"]),
                pin,
                manifest["before"]["sha256"],
                manifest["after"]["sha256"],
            ],
        )
        for w in m["labor"]:
            expected.write(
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
        fixed = {
            "metadata.json",
            "trial-package.json",
            "register.xlsx",
            "audit.json",
            "before.pdf",
            "after.pdf",
            "SHA256SUMS",
        }
        checks = []
        for n in range(1, len(names - fixed) + 1):
            s = obj(f"sheets/{n:04d}.json")
            require(s["n"] == n, "Sheet order differs")
            checks.append(digest(s))
            add_sheet(expected, s)
            trial["sheets"].append(pairing(s) | {"auto": auto_stage(s), "final": final_stage(s, True)})
        expected.finish()
    finally:
        wb.close()
    require(
        checks and seal(m, h, checks, m["labor"]) == pin, "Evidence, decisions, labor or signoff changed"
    )
    require(trial == obj("trial-package.json"), "Scoring input differs from the decisions")
    return f"Verified {len(checks)} sheets, both issues, workbook, trial record and {len(h)} events against {pin}"
