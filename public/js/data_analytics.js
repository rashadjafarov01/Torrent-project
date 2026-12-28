/** Pure data processing functions; no DOM or external services. */
const FINAL = new Set(['resolved', 'rejected']);
const HOURS = 3600000;
const validTime = (value) => typeof value === 'string' ? Date.parse(value) : NaN;
const round = (n) => Math.round(n * 10) / 10;
const mean = (v) => v.length ? round(v.reduce((a, b) => a + b, 0) / v.length) : null;
const median = (v) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const i = Math.floor(s.length / 2);
  return round(s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2);
};

/** Use history events rather than updated_at: editing a closed appeal is not resolution. */
export function lifecycleMetrics(appeals, now = Date.now()) {
  const replies = [], resolutions = [];
  let closedWithDeadline = 0, onTime = 0, overdue = 0, unknownClosure = 0;
  for (const row of appeals || []) {
    const start = validTime(row?.created_at);
    if (!Number.isFinite(start) || start > now) continue;
    const events = (Array.isArray(row.history) ? row.history : [])
      .map(e => ({ ...e, time: validTime(e?.at) }))
      .filter(e => Number.isFinite(e.time) && e.time >= start && e.time <= now)
      .sort((a,b) => a.time - b.time);
    const first = events.find(e => e.type === 'reply');
    if (first) replies.push((first.time - start) / HOURS);
    // Use final transition matching current status, not notes or later edits.
    const last = events.filter(e => e.type === 'status').at(-1);
    const closure = FINAL.has(row.status) && last?.status === row.status ? last.time : null;
    // Deadlines are calendar dates in Baku (UTC+04:00).
    const due = /^\d{4}-\d{2}-\d{2}$/.test(row.due_date || '') ? Date.parse(row.due_date + 'T23:59:59.999+04:00') : NaN;
    if (FINAL.has(row.status)) {
      if (closure === null) unknownClosure++;
      else {
        resolutions.push((closure - start) / HOURS);
        if (Number.isFinite(due)) { closedWithDeadline++; if (closure <= due) onTime++; }
      }
    } else if (Number.isFinite(due) && now > due) overdue++;
  }
  return {
    avgResponseHours: mean(replies), medianResponseHours: median(replies),
    avgResolutionHours: mean(resolutions), medianResolutionHours: median(resolutions),
    responseSampleSize: replies.length, resolutionSampleSize: resolutions.length,
    unknownClosure, overdue, closedWithDeadline, onTime,
    slaRate: closedWithDeadline ? round(100 * onTime / closedWithDeadline) : null
  };
}

/** Proportional stratified sample, stable under input order; retain time coverage within strata. */
export function sampleAppeals(appeals, limit = 25) {
  const rows = (Array.isArray(appeals) ? appeals : []).filter(Boolean);
  const n = Math.min(rows.length, Math.max(0, Math.floor(Number(limit) || 0)));
  if (!n) return [];
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.category || '', row.status || 'new']);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const strata = [...groups].sort(([a],[b]) => a.localeCompare(b)).map(([key, list]) => {
    list.sort((a,b) => (validTime(a.created_at) || 0) - (validTime(b.created_at) || 0) || String(a.code).localeCompare(String(b.code)));
    const exact = n * list.length / rows.length;
    return { key, list, count: Math.floor(exact), remainder: exact % 1 };
  });
  const remaining = n - strata.reduce((sum, s) => sum + s.count, 0);
  strata.sort((a,b) => b.remainder - a.remainder || a.key.localeCompare(b.key));
  for (let i = 0; i < remaining; i++) strata[i].count++;
  return strata.flatMap(({ list, count }) => Array.from({length: count}, (_, i) => list[Math.floor((i + .5) * list.length / count)]));
}

/** Mask common contact identifiers in free text before aggregate AI analysis. */
export function redactContactText(value) {
  return String(value ?? '')
    .replace(/[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi, '[email]')
    .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, match => match.replace(/\D/g, '').length >= 7 ? '[phone]' : match);
}
