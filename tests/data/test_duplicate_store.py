import tempfile
import unittest
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from ai_backend.duplicate_store import DuplicateStore

class DuplicateTests(unittest.TestCase):
    def test_restart_and_no_raw_text(self):
        with tempfile.TemporaryDirectory() as folder:
            path=str(Path(folder)/"index.sqlite")
            key=b"a"*32
            index=DuplicateStore(path,key)
            a=index.record("academic transcript request",.25)
            index.close()
            index=DuplicateStore(path,key)
            b=index.record("academic transcript request",.25)
            self.assertTrue(b["is_duplicate"])
            self.assertEqual(b["matched_ticket_id"],a["ticket_id"])
            self.assertEqual(a["group_id"],b["group_id"])
            self.assertNotIn("academic",index.db.execute("select fingerprint from ticket_fingerprints").fetchone()[0])
            index.close()
    def test_concurrent_unique_ids_and_bounded_size(self):
        index=DuplicateStore(limit=4)
        with ThreadPoolExecutor(max_workers=4) as pool:
            ids=list(pool.map(lambda n:index.record(f"unique sample {n}",.95)["ticket_id"],range(10)))
        self.assertEqual(len(set(ids)),10)
        self.assertEqual(index.count(),4)
        index.close()
    def test_persistence_requires_key(self):
        with self.assertRaises(ValueError): DuplicateStore("unused.sqlite")
if __name__=="__main__": unittest.main()
