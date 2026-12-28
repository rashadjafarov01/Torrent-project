import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifecycleMetrics, sampleAppeals, redactContactText } from '../../public/js/data_analytics.js';
import { computeStats } from '../../public/js/utils.js';
const now = Date.parse('2026-12-20T00:00:00Z');
test('lifecycle uses reply and final status event, not last edit', () => {
  const record = {created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-19T00:00:00Z',status:'resolved',due_date:'2026-12-02',history:[
    {type:'status',status:'resolved',at:'2026-12-01T06:00:00Z'},
    {type:'reply',at:'2026-12-01T02:00:00Z'}, {type:'note',at:'2026-12-19T00:00:00Z'}
  ]};
  const s = computeStats([record],now);
  assert.equal(s.avgResponseHours,2); assert.equal(s.medianResolutionHours,6); assert.equal(s.slaRate,100);
});
test('no invented metrics when history is missing', () => {
  const s=lifecycleMetrics([{status:'resolved',created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-02T00:00:00Z'}],now);
  assert.equal(s.avgResponseHours,null); assert.equal(s.avgResolutionHours,null); assert.equal(s.unknownClosure,1);
});
test('sample proportional and deterministic, no duplicates', () => {
  const rows=Array.from({length:100},(_,i)=>({code:String(i),category:i<80?'a':'b',status:'new',created_at:new Date(now+i*1000).toISOString()}));
  const out=sampleAppeals(rows,20);
  assert.equal(out.length,20); assert.equal(out.filter(r=>r.category==='b').length,4); assert.equal(new Set(out.map(r=>r.code)).size,20);
  assert.deepEqual(out,sampleAppeals([...rows].reverse(),20)); assert.deepEqual(sampleAppeals(rows,0),[]);
});
test('redact common contact data',()=>assert.equal(redactContactText('Mail x@example.org, +994 50 123 45 67'),'Mail [email], [phone]'));
