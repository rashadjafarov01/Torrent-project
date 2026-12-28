/** Data contract shared between storage and analytics. Existing JSON shape is preserved. */
import { STATUS_ORDER } from './constants.js';
export const CODE_RE = /^BDU-\d{4}-[A-Z2-9]{6}$/;
const PRIORITIES = new Set(['normal', 'high', 'critical']);
export function normalizeStoredAppeal(raw, expectedCode = '') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('Invalid appeal object');
  const code = String(raw.code || raw.id || '').trim().toUpperCase();
  if (!CODE_RE.test(code) || (expectedCode && code !== expectedCode)) throw new TypeError('Invalid appeal code');
  if (!Number.isFinite(Date.parse(raw.created_at))) throw new TypeError('Invalid creation timestamp');
  const anonymous = raw.anonymous === true || raw.anonymous === 'true';
  const row = {
    ...raw, code, id: code, anonymous,
    status: STATUS_ORDER.includes(raw.status) ? raw.status : 'new',
    priority: PRIORITIES.has(raw.priority) ? raw.priority : 'normal',
    history: Array.isArray(raw.history) ? raw.history.filter(h => h && typeof h === 'object' && !Array.isArray(h)) : [],
    attachments: Array.isArray(raw.attachments) ? raw.attachments.filter(a => a && typeof a === 'object' && !Array.isArray(a)) : []
  };
  if (anonymous) for (const key of ['full_name','email','phone','student_id']) row[key] = '';
  else {
    if (typeof row.email === 'string') row.email = row.email.trim().toLowerCase();
    if (typeof row.phone === 'string') row.phone = row.phone.trim();
  }
  return row;
}

export function isStorageConflict(error) {
  return String(error?.statusCode || error?.status || '') === '409'
    || /already exists|duplicate/i.test(String(error?.message || ''));
}
