import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildLite,inspectKnowledge,compareKnowledge} from '../../scripts/kb-quality.mjs';
const a={id:'test1',category:'general',title:'title',question:'question',answer:'answer',source_title:'source',locator:'page 1'};
test('keep provenance without fabricating URL',()=>{
  const [row]=buildLite([a,{id:'disabled',default_enabled:false}]);
  assert.equal(row.locator,'page 1'); assert.equal(row.source_url,undefined);
  assert.equal(inspectKnowledge([a]).missingUrl,1);
});
test('reject duplicate and corrupted active rows',()=>{
  assert.throws(()=>buildLite([a,a])); assert.throws(()=>buildLite([null])); assert.throws(()=>buildLite([{...a,answer:''}]));
});
test('detect differences across knowledge sources',()=>{
  const drift=compareKnowledge([a],[{...a,answer:'changed'},{...a,id:'extra'}]);
  assert.deepEqual(drift.contentDrift,['test1']);assert.deepEqual(drift.onlyBackend,['extra']);
});
