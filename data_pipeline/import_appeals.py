"""Import a private local Storage export; dry-run by default, no source mutation.

Apply 001_normalized_appeals.sql first on a staging database.
Use DATABASE_URL only on the server or locally; never commit exports/credentials.
"""
import argparse
import hashlib
import json
import os
import re
from datetime import date, datetime, timezone
from pathlib import Path

CODE = re.compile(r"BDU-[0-9]{4}-[A-Z2-9]{6}")
STATUS = {"new", "in_review", "forwarded", "resolved", "rejected"}
PRIORITY = {"normal", "high", "critical"}

def timestamp(value):
    if not isinstance(value, str):
        raise ValueError("missing timestamp")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("timestamp missing timezone")
    return parsed.astimezone(timezone.utc)

def text(value):
    return value.strip() if isinstance(value, str) and value.strip() else None

def clean_record(raw, expected_code):
    if not isinstance(raw, dict):
        raise ValueError("not an object")
    code = str(raw.get("code") or raw.get("id") or "").strip().upper()
    if not CODE.fullmatch(code) or code != expected_code:
        raise ValueError("code mismatch")
    created = timestamp(raw.get("created_at"))
    updated = timestamp(raw.get("updated_at") or raw.get("created_at"))
    if created > updated:
        raise ValueError("invalid chronology")
    status, priority = raw.get("status") or "new", raw.get("priority") or "normal"
    if status not in STATUS or priority not in PRIORITY:
        raise ValueError("unknown status/priority")
    category = text(raw.get("category"))
    subject, description = text(raw.get("subject")), text(raw.get("description"))
    if not category or len(category) > 100 or not subject or not description:
        raise ValueError("missing required field")
    anonymous = raw.get("anonymous", False)
    if isinstance(anonymous, str) and anonymous in ("true","false"):
        anonymous = anonymous == "true"
    if not isinstance(anonymous, bool):
        raise ValueError("invalid anonymous flag")
    deadline = date.fromisoformat(raw["due_date"]) if raw.get("due_date") else None
    digest = hashlib.sha256(json.dumps(raw,sort_keys=True,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
    main = (code,category,status,priority,anonymous,text(raw.get("faculty")),text(raw.get("direction")),text(raw.get("study_level")),created,updated,deadline,digest)
    pii = [None]*4 if anonymous else [text(raw.get(k)) for k in ("full_name","email","phone","student_id")]
    if pii[1]:
        pii[1] = pii[1].lower()
    content = (code,subject,description,*pii)
    events, attachments = [], []
    event_ids, object_paths = set(),set()
    for i,event in enumerate(raw.get("history") or []):
        if not isinstance(event,dict):
            raise ValueError("invalid history event")
        event_id = text(event.get("id")) or f"legacy-{i}"
        occurred = timestamp(event.get("at"))
        kind = text(event.get("type"))
        event_status = event.get("status") or None
        if event_id in event_ids or occurred < created or not kind or (event_status is not None and event_status not in STATUS):
            raise ValueError("invalid history event")
        event_ids.add(event_id)
        events.append((code,event_id,occurred,kind,event_status,text(event.get("by")),text(event.get("text"))))
    prefix = f"attachments/{code}/"
    for entry in raw.get("attachments") or []:
        if not isinstance(entry,dict):
            raise ValueError("invalid attachment metadata")
        path = text(entry.get("path")) or ""
        if not path.startswith(prefix) or ".." in path.split("/") or path in object_paths or not path[len(prefix):]:
            raise ValueError("invalid attachment path")
        object_paths.add(path)
        size = entry.get("size")
        if size is not None and (type(size) is not int or size<0):
            raise ValueError("invalid attachment size")
        attachments.append((code,path,text(entry.get("name")),text(entry.get("type")),size,timestamp(entry["uploaded_at"]) if entry.get("uploaded_at") else None))
    return main,content,events,attachments

def extract(folder):
    rows, errors = [], {}
    for file in sorted(folder.glob("*.json")):
        try:
            rows.append(clean_record(json.loads(file.read_text(encoding="utf-8")),file.stem.upper()))
        except (ValueError,TypeError,KeyError,OverflowError,AttributeError,OSError):
            # Only counts, never log contents or paths containing personal data.
            errors["invalid_record"] = errors.get("invalid_record",0)+1
    return rows,errors

def load(rows, connection):
    with connection.transaction(), connection.cursor() as cur:
        cur.execute("select pg_advisory_xact_lock(217845619)")
        loaded,skipped=0,0
        for main,content,events,attachments in rows:
            cur.execute("""insert into torrent_data.appeals(code,category,status,priority,anonymous,faculty,direction,study_level,created_at,updated_at,due_date,source_digest)
                values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                on conflict(code) do update set category=excluded.category,status=excluded.status,priority=excluded.priority,
                anonymous=excluded.anonymous,faculty=excluded.faculty,direction=excluded.direction,study_level=excluded.study_level,
                created_at=excluded.created_at,updated_at=excluded.updated_at,due_date=excluded.due_date,source_digest=excluded.source_digest,
                source_imported_at=now()
                where excluded.updated_at>torrent_data.appeals.updated_at
                returning code""",main)
            if cur.fetchone() is None:
                skipped+=1
                continue
            cur.execute("insert into torrent_data.appeal_content(code,subject,description,full_name,email,phone,student_id) values (%s,%s,%s,%s,%s,%s,%s) on conflict(code) do update set subject=excluded.subject,description=excluded.description,full_name=excluded.full_name,email=excluded.email,phone=excluded.phone,student_id=excluded.student_id",content)
            cur.execute("delete from torrent_data.appeal_events where code=%s",(main[0],))
            cur.executemany("insert into torrent_data.appeal_events(code,event_id,occurred_at,event_type,status,actor,message) values (%s,%s,%s,%s,%s,%s,%s)",events)
            cur.execute("delete from torrent_data.appeal_attachments where code=%s",(main[0],))
            cur.executemany("insert into torrent_data.appeal_attachments(code,object_path,filename,mime_type,byte_size,uploaded_at) values (%s,%s,%s,%s,%s,%s)",attachments)
            loaded+=1
    return {"loaded":loaded,"skipped":skipped}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder",type=Path)
    parser.add_argument("--apply",action="store_true",help="write to the explicitly configured database")
    args=parser.parse_args()
    if not args.folder.is_dir(): parser.error("folder must exist")
    rows,errors=extract(args.folder)
    print(json.dumps({"valid":len(rows),"errors":errors,"mode":"apply" if args.apply else "dry-run"}))
    if errors: return 2
    if args.apply:
        if not os.environ.get("DATABASE_URL"): parser.error("DATABASE_URL is required")
        import psycopg
        with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
            print(json.dumps(load(rows,conn)))
    return 0

if __name__=="__main__":
    raise SystemExit(main())
