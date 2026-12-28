import json
import tempfile
import unittest
from pathlib import Path
from data_pipeline.import_appeals import clean_record,extract
CODE="BDU-2026-ABC234"
BASE={"code":CODE,"category":"tedris","subject":"Test subject","description":"Synthetic test description",
      "created_at":"2026-12-01T00:00:00Z","anonymous":True,"email":"test@example.org"}

class ImportTests(unittest.TestCase):
    def test_anonymous_pii_removed(self):
        main,content,events,files=clean_record(BASE,CODE)
        self.assertEqual(main[0],CODE)
        self.assertEqual(content[3:],(None,None,None,None))
        self.assertEqual(events,[])
    def test_invalid_code_and_date(self):
        for row in [{**BASE,"code":"bad"},{**BASE,"created_at":"2026-12-01"}]:
            with self.assertRaises(ValueError): clean_record(row,CODE)
    def test_invalid_attachment(self):
        with self.assertRaises(ValueError):
            clean_record({**BASE,"attachments":[{"path":"attachments/other/a"}]},CODE)
    def test_extract_reports_invalid_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            (folder/f"{CODE}.json").write_text(json.dumps(BASE))
            (folder/"invalid.json").write_text("invalid")
            rows,errors=extract(folder)
            self.assertEqual(len(rows),1)
            self.assertEqual(errors,{"invalid_record":1})
if __name__=="__main__": unittest.main()
