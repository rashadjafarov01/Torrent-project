import {test} from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStoredAppeal, isStorageConflict } from '../../public/js/appeal_data.js';
const base={code:'BDU-2026-ABC234',created_at:'2026-12-01T12:00:00Z'};
test('reject malformed and mismatched records',()=>{
  for (const row of [null, [], {}, {...base,created_at:'invalid'}]) assert.throws(()=>normalizeStoredAppeal(row));
  assert.throws(()=>normalizeStoredAppeal(base,'BDU-2026-ABC235'));
});
test('normalize legacy shape and clear anonymous contact fields',()=>{
  const data=normalizeStoredAppeal({...base,anonymous:'true',email:'x@example.org',full_name:'Test',history:[null,{type:'created'}],priority:'invalid'});
  assert.equal(data.email,''); assert.equal(data.full_name,''); assert.equal(data.history.length,1); assert.equal(data.priority,'normal');
});
test('false string does not become anonymous',()=>{
  assert.equal(normalizeStoredAppeal({...base,anonymous:'false',email:' TEST@EXAMPLE.ORG '}).email,'test@example.org');
});
test('only storage conflicts are retried',()=>{
  assert.equal(isStorageConflict({statusCode:409}),true);
  assert.equal(isStorageConflict({message:'Object already exists'}),true);
  assert.equal(isStorageConflict({status:403}),false);
});
import { toCsv } from '../../public/js/utils.js';
test('CSV protects whitespace-prefixed formulas and removes anonymous IDs',()=>{
  const result=toCsv([{...base,anonymous:true,student_id:'PRIVATE-ID',subject:'  =1+2',status:'new',category:'tedris'}]);
  assert.ok(!result.includes('PRIVATE-ID'));
  assert.ok(result.includes("'  =1+2"));
});
