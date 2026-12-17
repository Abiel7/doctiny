"""Deterministic serialization used in evidence, reports and audit records."""

import hashlib
import json
import os
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path

VERSION = "0.1.0"
EXTRACTOR = "native-geometry-1.indra-tiny-v1.1"
MAX_PAGES = 2000
MAX_BYTES = 512 * 1024**2
MAX_TAGS = 10000


def canonical(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, sort_keys=True, separators=(",", ":"))


def sha(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def digest(obj) -> str:
    return sha(canonical(obj).encode())


def file_digest(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def stamp() -> int:
    return time.time_ns() // 1000_000


def iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, UTC).isoformat(timespec="milliseconds")


def new_id() -> str:
    return uuid.uuid4().hex


class Problem(Exception):
    def __init__(self, detail: str, status: int = 422):
        super().__init__(detail)
        self.detail, self.status = detail, status


def data_root():
    return Path(
        os.environ.get("DOCTINY_DRAWINGS_DATA", str(Path.home() / ".local/share/doctiny-drawings"))
    ).resolve()
