"""Approval envelope shared by the service and its independent archive reader."""

from .util import Problem, digest


def validate_labor(history, work):
    ledger = {}
    for e in history:
        action = e["action"]
        item = e["payload"]
        if action in ("time_start", "time_add"):
            if item["id"] in ledger:
                raise Problem("Duplicate time ID", 409)
            ledger[item["id"]] = {
                "id": item["id"],
                "actor": e["actor"],
                "role": item["role"],
                "started": e["at"],
                "stopped": e["at"] if action == "time_add" else None,
                "manual_ms": item["manual_ms"],
                "reason": item["reason"],
            }
        elif action == "time_stop":
            entry = ledger.get(item["id"])
            if not entry or entry["stopped"] is not None or entry["actor"] != e["actor"]:
                raise Problem("Time entry mismatch", 409)
            entry["stopped"] = e["at"]
    for item in ledger.values():
        if item["stopped"] is None or item["stopped"] < item["started"]:
            raise Problem("Open or invalid time entry", 409)
        item["elapsed_ms"] = item["manual_ms"] or item["stopped"] - item["started"]
    if sorted(ledger.values(), key=lambda x: (x["started"], x["id"])) != work:
        raise Problem("Time ledger disagrees with history", 409)


def seal(meta, history, sheet_digests, labor, signoff=None):
    if signoff is None and history[-1]["action"] == "approve":
        last = history[-1]
        history = history[:-1]
        signoff = {"actor": last["actor"], "at": last["at"], "note": last["payload"]["note"]}
    validate_labor(history, labor)
    return digest(
        {
            "schema": 1,
            "package": {
                k: meta[k] for k in ("id", "workspace", "creator", "created", "manifest", "name")
            },
            "signoff": signoff,
            "history_head": history[-1]["hash"],
            "sheets": sheet_digests,
            "labor": labor,
        }
    )
