"""Local storage. WAL readers, one atomic writer, separate OCR process."""

from __future__ import annotations

import json
import secrets
import sqlite3
import zlib
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from .util import Problem, canonical, digest, sha, stamp

DDL = """
CREATE TABLE IF NOT EXISTS accounts(
 token_hash TEXT PRIMARY KEY, workspace TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
 role TEXT NOT NULL CHECK(role IN ('reviewer','approver','observer')), active INTEGER NOT NULL DEFAULT 1,
 UNIQUE(workspace,name)
);
CREATE TABLE IF NOT EXISTS packages(
 id TEXT PRIMARY KEY, workspace TEXT NOT NULL, name TEXT NOT NULL, creator TEXT NOT NULL,
 created INTEGER NOT NULL, updated INTEGER NOT NULL, manifest TEXT NOT NULL,
 state TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0,
 worker TEXT, lease INTEGER, priority INTEGER, failure TEXT,
 approved_digest TEXT, approved_by TEXT, approved_at INTEGER, efforts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS by_workspace ON packages(workspace,created);
CREATE TABLE IF NOT EXISTS sheets(
 pkg TEXT NOT NULL REFERENCES packages(id), n INTEGER NOT NULL, sheet TEXT NOT NULL,
 before_page INTEGER, after_page INTEGER, tags TEXT NOT NULL, state TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0, details BLOB, details_hash TEXT,
 total INTEGER NOT NULL DEFAULT 0, uncertain INTEGER NOT NULL DEFAULT 0, possible INTEGER NOT NULL DEFAULT 0,
 review TEXT, reviewer TEXT, reviewed INTEGER, failure TEXT, metrics TEXT,
 PRIMARY KEY(pkg,n), UNIQUE(pkg,sheet)
);
CREATE TABLE IF NOT EXISTS history(
 pkg TEXT NOT NULL REFERENCES packages(id), seq INTEGER NOT NULL, at INTEGER NOT NULL,
 actor TEXT NOT NULL, action TEXT NOT NULL, payload TEXT NOT NULL, prev TEXT NOT NULL,
 hash TEXT NOT NULL, PRIMARY KEY(pkg,seq)
);
CREATE TABLE IF NOT EXISTS labor(
 id TEXT PRIMARY KEY, pkg TEXT NOT NULL REFERENCES packages(id), workspace TEXT NOT NULL, actor TEXT NOT NULL, role TEXT NOT NULL,
 started INTEGER NOT NULL, stopped INTEGER, manual_ms INTEGER, reason TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS only_one_timer ON labor(workspace,actor) WHERE stopped IS NULL;
CREATE TABLE IF NOT EXISTS cache(
 workspace TEXT NOT NULL, key TEXT NOT NULL, data BLOB NOT NULL, checksum TEXT NOT NULL, created INTEGER NOT NULL,
 PRIMARY KEY(workspace,key)
);
"""


@dataclass(frozen=True)
class Actor:
    workspace: str
    name: str
    role: str

    def require(self, *roles):
        if self.role not in roles:
            raise Problem("Your role cannot perform this action", 403)


def pack(data):
    return zlib.compress(canonical(data).encode(), level=3)


def unpack(data, checksum):
    if not data or sha(data) != checksum:
        raise Problem("Stored evidence failed verification", 500)
    return json.loads(zlib.decompress(data))


def role_key(username):
    s = username.strip()
    if not s or len(s) > 80 or not s.isprintable() or s.startswith("@"):
        raise Problem("Use a valid workspace and account name")
    return s


def token_hash(token):
    return sha(token.encode())


def event(db, pkg, actor, action, details, now=None):
    last = db.execute(
        "SELECT seq,hash FROM history WHERE pkg=? ORDER BY seq DESC LIMIT 1", (pkg,)
    ).fetchone()
    data = {
        "pkg": pkg,
        "seq": (last["seq"] + 1 if last else 1),
        "at": now or stamp(),
        "actor": actor,
        "action": action,
        "payload": details,
        "prev": last["hash"] if last else "0" * 64,
    }
    mark = digest(data)
    db.execute(
        "INSERT INTO history VALUES (?,?,?,?,?,?,?,?)",
        (pkg, data["seq"], data["at"], actor, action, canonical(details), data["prev"], mark),
    )
    return mark


def read_history(db, pkg):
    chain = []
    prev = "0" * 64
    for record in db.execute("SELECT * FROM history WHERE pkg=? ORDER BY seq", (pkg,)):
        row = dict(record)
        row["payload"] = json.loads(row["payload"])
        actual = row.pop("hash")
        if digest(row) != actual or row["prev"] != prev or row["seq"] != len(chain) + 1:
            raise Problem("Audit trail mismatch", 500)
        row["hash"] = prev = actual
        chain.append(row)
    if not chain:
        raise Problem("Missing audit history", 500)
    return chain


def lookup(db, user, pkg, *, document=False):
    row = db.execute(
        "SELECT * FROM packages WHERE workspace=? AND id=?", (user.workspace, pkg)
    ).fetchone()
    if not row or (json.loads(row["manifest"]).get("kind") == "document") != document:
        raise Problem("Document not found" if document else "Package not found", 404)
    return row


def get_sheet(db, pkg, n):
    row = db.execute("SELECT * FROM sheets WHERE pkg=? AND n=?", (pkg, n)).fetchone()
    if not row:
        raise Problem("Sheet not found", 404)
    return row


def check_version(item, expected):
    if item["version"] != expected:
        raise Problem("This record changed. Reload before saving.", 409)


def touch(db, pkg):
    db.execute("UPDATE packages SET version=version+1,updated=? WHERE id=?", (stamp(), pkg))


def timer(db, pkg, user):
    return db.execute(
        "SELECT id FROM labor WHERE pkg=? AND actor=? AND stopped IS NULL", (pkg, user.name)
    ).fetchone()


def time_log(db, pkg, now=None):
    rows = []
    for r in db.execute("SELECT * FROM labor WHERE pkg=? ORDER BY started,id", (pkg,)):
        rec = {k: r[k] for k in ("id", "actor", "role", "started", "stopped", "manual_ms", "reason")}
        rec["elapsed_ms"] = (
            r["manual_ms"]
            if r["manual_ms"] is not None
            else max(0, (r["stopped"] or now or stamp()) - r["started"])
        )
        rows.append(rec)
    return rows


class Store:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.path.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.sqlite = self.path / "register.sqlite3"
        db = self.connect()
        try:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(DDL)
        finally:
            db.close()

    def connect(self):
        con = sqlite3.connect(self.sqlite, timeout=30, isolation_level=None)
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys=ON")
        con.execute("PRAGMA synchronous=FULL")
        return con

    @contextmanager
    def transaction(self, write=False):
        db = self.connect()
        try:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def issue(self, workspace, name, role, rotate=False):
        who = role_key(name)
        scope = role_key(workspace)
        if role not in ("reviewer", "approver", "observer"):
            raise Problem("Unknown role")
        token = secrets.token_urlsafe(36)
        with self.transaction(True) as db:
            if rotate:
                r = db.execute(
                    "UPDATE accounts SET token_hash=?, active=1 WHERE name=? AND workspace=? AND role=?",
                    (token_hash(token), who, scope, role),
                )
                if not r.rowcount:
                    raise Problem("No account in that role")
            else:
                try:
                    db.execute(
                        "INSERT INTO accounts(token_hash,workspace,name,role) VALUES (?,?,?,?)",
                        (token_hash(token), scope, who, role),
                    )
                except sqlite3.IntegrityError as exc:
                    raise Problem("Account name already exists") from exc
        return token

    def authenticate(self, token):
        with self.transaction() as db:
            r = db.execute(
                "SELECT * FROM accounts WHERE token_hash=? AND active=1", (token_hash(token),)
            ).fetchone()
            if not r:
                raise Problem("Sign in with a workspace key", 401)
            return Actor(r["workspace"], r["name"], r["role"])

    def directory(self, workspace):
        folder = self.path / "files" / sha(workspace.encode())
        folder.mkdir(exist_ok=True, parents=True, mode=0o700)
        return folder

    def blob(self, workspace, identity):
        if len(identity) != 64 or any(c not in "abcdef0123456789" for c in identity):
            raise Problem("Invalid source digest", 500)
        return self.directory(workspace) / (identity + ".pdf")

    def cached(self, workspace, key):
        with self.transaction() as db:
            r = db.execute(
                "SELECT data,checksum FROM cache WHERE workspace=? AND key=?", (workspace, key)
            ).fetchone()
            if r:
                return unpack(r["data"], r["checksum"])
        return None

    def remember(self, workspace, key, obj):
        data = pack(obj)
        with self.transaction(True) as db:
            db.execute(
                "INSERT OR IGNORE INTO cache VALUES(?,?,?,?,?)",
                (workspace, key, data, sha(data), stamp()),
            )
