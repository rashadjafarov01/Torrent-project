"""Bounded, transactional duplicate detection without retaining raw ticket text."""
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import threading
import time

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

class DuplicateStore:
    def __init__(self, path=":memory:", key=None, limit=500, ttl_seconds=86400*30):
        if path != ":memory:" and not key:
            raise ValueError("Persistent duplicate index requires BDU_DUPLICATE_SECRET")
        self.key = key or secrets.token_bytes(32)
        self.limit = max(1,int(limit))
        self.ttl = max(1,int(ttl_seconds))
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, timeout=10, check_same_thread=False)
        self.db.execute("PRAGMA busy_timeout=10000")
        self.db.execute("""CREATE TABLE IF NOT EXISTS ticket_fingerprints (
            id INTEGER PRIMARY KEY AUTOINCREMENT, fingerprint TEXT NOT NULL,
            group_id TEXT, created REAL NOT NULL)""")
        self.db.execute("CREATE INDEX IF NOT EXISTS ticket_created_idx ON ticket_fingerprints(created)")
        self.db.commit()

    def fingerprint(self, text):
        words = re.findall(r"\b\w\w+\b", text.casefold())[:1000]
        return " ".join(hmac.new(self.key, w.encode(), hashlib.sha256).hexdigest() for w in words)

    def record(self, text, threshold):
        fingerprint = self.fingerprint(text)
        with self.lock:
            self.db.execute("BEGIN IMMEDIATE")
            try:
                self.db.execute("DELETE FROM ticket_fingerprints WHERE created < ?",(time.time()-self.ttl,))
                rows = self.db.execute("SELECT id,fingerprint,group_id FROM ticket_fingerprints ORDER BY id DESC LIMIT ?",(self.limit,)).fetchall()
                score, matched, group = 0.0, None, None
                if rows and fingerprint:
                    try:
                        vectors = TfidfVectorizer().fit_transform([r[1] for r in rows]+[fingerprint])
                        scores = cosine_similarity(vectors[-1],vectors[:-1]).flatten()
                        idx = int(scores.argmax())
                        score = float(scores[idx])
                        if score >= threshold:
                            matched, _, group = rows[idx]
                    except ValueError:
                        pass
                cur = self.db.execute("INSERT INTO ticket_fingerprints(fingerprint,group_id,created) VALUES (?,?,?)",(fingerprint,group,time.time()))
                ticket_id = cur.lastrowid
                if group is None:
                    group = f"GRP-{ticket_id:03d}"
                    self.db.execute("UPDATE ticket_fingerprints SET group_id=? WHERE id=?",(group,ticket_id))
                self.db.execute("DELETE FROM ticket_fingerprints WHERE id NOT IN (SELECT id FROM ticket_fingerprints ORDER BY id DESC LIMIT ?)",(self.limit,))
                self.db.commit()
                return {"ticket_id":ticket_id,"is_duplicate":matched is not None,"similarity_score":round(score,2),"matched_ticket_id":matched,"group_id":group}
            except Exception:
                self.db.rollback()
                raise

    def count(self):
        with self.lock:
            return self.db.execute("SELECT count(*) FROM ticket_fingerprints WHERE created>=?",(time.time()-self.ttl,)).fetchone()[0]

    def close(self):
        with self.lock:
            self.db.close()

def from_environment():
    path = os.environ.get("BDU_DUPLICATE_DB",":memory:")
    secret = os.environ.get("BDU_DUPLICATE_SECRET")
    if path != ":memory:" and (not secret or len(secret)<32):
        raise ValueError("BDU_DUPLICATE_SECRET must contain at least 32 characters")
    return DuplicateStore(path,secret.encode() if secret else None)
