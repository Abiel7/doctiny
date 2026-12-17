"""Seed fictional material and two local training accounts outside the distribution."""

import argparse
import os
from pathlib import Path

from revregister.model import Manifest
from revregister.service import create
from revregister.store import Store
from revregister.util import data_root
from revregister.worker import run_one


def seed(directory):
    directory.mkdir(mode=0o700, parents=True, exist_ok=False)
    marker = directory / "training-only"
    marker.write_text("Fictional package only. No operational use.\n")
    db = Store(directory)
    for role in ["reviewer", "approver"]:
        token = db.issue("Training", role.capitalize(), role)
        with (directory / (role + ".key")).open("x") as f:
            f.write(token + "\n")
        if role == "reviewer":
            actor = db.authenticate(token)
    base = Path(__file__).resolve().parents[1] / "example"
    manifest = Manifest.model_validate_json((base / "manifest.json").read_bytes())
    with (base / "before.pdf").open("rb") as a, (base / "after.pdf").open("rb") as b:
        create(db, actor, manifest, a, b)
    run_one(db)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=data_root().parent / "doctiny-training")
    parser.add_argument("--port", type=int, default=8674)
    parser.add_argument("--seed-only", action="store_true")
    args = parser.parse_args()
    root = args.data.expanduser().resolve()
    if not root.exists():
        seed(root)
    elif not all(
        (root / x).is_file()
        for x in ("training-only", "reviewer.key", "approver.key", "register.sqlite3")
    ):
        parser.error("Choose an unused training directory")
    print("Choose a training key file from", root, flush=True)
    if not args.seed_only:
        import sys

        from revregister.cli import main as serve

        sys.argv = [
            "doctiny-drawings",
            "--data",
            str(root),
            "serve",
            "--accounts",
            "--port",
            str(args.port),
        ]
        serve()


if __name__ == "__main__":
    main()
