/** Deterministic knowledge-data validation and explicit source synchronization. */
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const REQUIRED = ['id','category','title','question','answer'];
export const OUTPUT_FIELDS = [...REQUIRED,'keywords','source_title','source_url','source_id','source_file','locator','verification_status','data_origin','source_sha256','alternate_questions'];
const active = rows => rows.filter(r => r?.default_enabled !== false);
const validString = value => typeof value === 'string' && value.trim().length > 0;
export function inspectKnowledge(rows) {
  if (!Array.isArray(rows)) throw new TypeError('Knowledge dataset must be an array');
  let invalid = 0, missingUrl = 0, missingProvenance = 0;
  const seen = new Set(), duplicates = [];
  for (const record of active(rows)) {
    if (!record || REQUIRED.some(k => !validString(record[k]))) { invalid++; continue; }
    if (seen.has(record.id)) duplicates.push(record.id);
    seen.add(record.id);
    if (!validString(record.source_url)) missingUrl++;
    if (!validString(record.source_title) || !(validString(record.locator) || validString(record.source_url) || validString(record.source_file))) missingProvenance++;
  }
  return {total:rows.length,active:active(rows).length,invalid,duplicates,missingUrl,missingProvenance};
}
export function compareKnowledge(front, back) {
  const f = new Map(active(front).filter(Boolean).map(x=>[x.id,x]));
  const b = new Map(active(back).filter(Boolean).map(x=>[x.id,x]));
  return {
    onlyFrontend:[...f.keys()].filter(k=>!b.has(k)).sort(),
    onlyBackend:[...b.keys()].filter(k=>!f.has(k)).sort(),
    contentDrift:[...f.keys()].filter(k=>b.has(k) && REQUIRED.some(field=>f.get(k)[field]!==b.get(k)[field])).sort()
  };
}
export function buildLite(rows) {
  const audit = inspectKnowledge(rows);
  if (audit.invalid || audit.duplicates.length) throw new Error('Invalid or duplicate active knowledge records');
  return active(rows).map(record=>Object.fromEntries(OUTPUT_FIELDS
    .filter(key=>record[key]!==undefined && record[key]!==null && record[key]!=='' && (!Array.isArray(record[key])||record[key].length))
    .map(key=>[key,record[key]])));
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(new URL('..',import.meta.url)));
  const frontend = JSON.parse(readFileSync(resolve(root,'public/kb.json'),'utf8'));
  const backendPath = resolve(root,'ai_backend/BDU_bilik_bazasi.jsonl');
  const backend = readFileSync(backendPath,'utf8').split(/\r?\n/).filter(line=>line.trim()).map(JSON.parse);
  const frontQuality=inspectKnowledge(frontend), backQuality=inspectKnowledge(backend), drift=compareKnowledge(frontend,backend);
  console.log(JSON.stringify({frontend:frontQuality,backend:backQuality,drift},null,2));
  if (frontQuality.invalid || frontQuality.duplicates.length || backQuality.invalid || backQuality.duplicates.length) process.exitCode=2;
  else if (process.argv.includes('--sync-backend')) {
    // Explicit reviewer-approved source selection; never overwrite on an ordinary audit.
    const tmp=backendPath+'.tmp';
    writeFileSync(tmp,frontend.map(x=>JSON.stringify(x)).join('\n')+'\n','utf8');
    renameSync(tmp,backendPath);
  } else if (drift.onlyFrontend.length || drift.onlyBackend.length || drift.contentDrift.length) process.exitCode=1;
}
