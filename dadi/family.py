"""Storage for family sharing.

The browser encrypts the snapshot (AES-GCM) before upload and keeps the key in
the link fragment, which is never sent to the server. This table therefore
holds only unreadable blobs. The write token stays on the sharer's device.
"""
import hashlib
import hmac
import os
import re
import sqlite3
import tempfile
import time
from contextlib import closing

MAX_BLOB = 64_000
EXPIRY = 30 * 24 * 3600
MAX_ROWS = 20_000
_ID = re.compile(r"^[A-Za-z0-9_-]{20,64}$")


class FamilyStore:
    def __init__(self, path=None):
        folder = os.environ.get("DATA_DIR") or tempfile.gettempdir()
        self.path = path or os.path.join(folder, "dadi_family.sqlite3")
        with closing(self._db()) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS share "
                       "(id TEXT PRIMARY KEY, token TEXT NOT NULL, blob TEXT NOT NULL, updated REAL NOT NULL)")

    def _db(self):
        return sqlite3.connect(self.path, timeout=10)

    @staticmethod
    def valid_id(share_id):
        return bool(_ID.match(share_id or ""))

    @staticmethod
    def _hash(token):
        return hashlib.sha256(token.encode()).hexdigest()

    def put(self, share_id, token, blob):
        """Create or update. Returns False when the token does not own the id."""
        now = time.time()
        with closing(self._db()) as db, db:
            db.execute("DELETE FROM share WHERE updated < ?", (now - EXPIRY,))
            row = db.execute("SELECT token FROM share WHERE id=?", (share_id,)).fetchone()
            if row and not hmac.compare_digest(row[0], self._hash(token)):
                return False
            if not row and db.execute("SELECT COUNT(*) FROM share").fetchone()[0] >= MAX_ROWS:
                return False
            db.execute("INSERT OR REPLACE INTO share VALUES (?,?,?,?)",
                       (share_id, self._hash(token), blob, now))
        return True

    def get(self, share_id):
        with closing(self._db()) as db:
            row = db.execute("SELECT blob, updated FROM share WHERE id=? AND updated >= ?",
                             (share_id, time.time() - EXPIRY)).fetchone()
        return {"blob": row[0], "updated": row[1]} if row else None

    def delete(self, share_id, token):
        with closing(self._db()) as db, db:
            cur = db.execute("DELETE FROM share WHERE id=? AND token=?", (share_id, self._hash(token)))
        return cur.rowcount > 0
