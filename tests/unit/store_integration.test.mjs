import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
globalThis.self=globalThis;
globalThis.__BDU_ENV__={SUPABASE_URL:'https://torrent-regression.test',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic'};
const records=new Map([['settings/app.json',JSON.stringify({ai_backend_url:'',gemini_model:''})]]);
const linked=[];
const calls=[];
let failNextCreate=false;
let count=0;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const outcome=(name)=>{count++; console.log('PASS',name)};
globalThis.fetch=async (input,init)=>{
 const req=new Request(input,init),u=new URL(req.url),path=u.pathname,method=req.method;
 assert.equal(u.hostname,'torrent-regression.test','prevent external network');
 calls.push([method,path]);
 if(path==='/storage/v1/object/list/bdu-muraciet'){
  const d=await req.json(),pre=d.prefix?d.prefix+'/':'';
  return json([...records.keys()].filter(k=>k.startsWith(pre)&&!k.slice(pre.length).includes('/')).sort().map(k=>({name:k.slice(pre.length),id:k,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),metadata:{size:records.get(k).length}})).slice(d.offset||0,(d.offset||0)+(d.limit||1000)));
 }
 if(path==='/storage/v1/object/bdu-muraciet'&&method==='DELETE'){const d=await req.json();for(const k of d.prefixes||[])records.delete(k);return json([])}
 if(path.startsWith('/storage/v1/object/sign/bdu-muraciet/'))return json({signedURL:'/object/sign/test?token=synthetic'});
 const prefix=['/storage/v1/object/authenticated/bdu-muraciet/','/storage/v1/object/bdu-muraciet/'].find(x=>path.startsWith(x));
 if(prefix){
  const k=decodeURIComponent(path.slice(prefix.length));
  if(method==='GET' && k.endsWith('BDU-2026-AAAAAA.json'))return json({statusCode:'400',message:'Object not found'},400);
  if(method==='GET' && k.endsWith('BDU-2026-BBBBBB.json'))return json({statusCode:'403',message:'Access denied'},403);
  if(method==='GET' && k.endsWith('BDU-2026-CCCCCC.json'))return json({statusCode:'500',message:'Internal server error'},500);
  if(method==='GET')return records.has(k)?new Response(records.get(k),{headers:{'content-type':k.endsWith('.json')?'application/json':'text/plain'}}):json({statusCode:'404',error:'Not Found',message:'Object not found'},404);
  if(method==='POST'||method==='PUT'){
   if(k.startsWith('appeals/')&&req.headers.get('x-upsert')!=='true'&&failNextCreate){failNextCreate=false;return json({statusCode:'409',error:'Duplicate',message:'Object already exists'},409);}
   if(records.has(k)&&req.headers.get('x-upsert')!=='true')return json({statusCode:'409',error:'Duplicate',message:'Object already exists'},409);
   records.set(k,await req.text());return json({Key:'bdu-muraciet/'+k});
  }
 }
 if(path==='/rest/v1/user_appeals'){
  if(method==='POST'){const value=await req.json();linked.push(value);return json(null,201)}
  if(method==='GET')return json(linked.filter(x=>u.searchParams.get('user_id')==='eq.'+x.user_id));
 }
 if(path.startsWith('/auth/v1/'))return json({error:'test-only configuration'},400);
 throw new Error('Unhandled synthetic endpoint '+method+' '+path);
};
const sdk = { exports: {} };
new Function('module','exports','self',readFileSync(new URL('../../public/vendor/supabase.js',import.meta.url),'utf8'))(sdk,sdk.exports,globalThis);
globalThis.supabase=sdk.exports;
const store=await import('../../public/js/store.js');
const {computeStats,toCsv}=await import('../../public/js/utils.js');
const payload={category:'kitabxana',subject:'Synthetic library request',description:'Synthetic workflow record for local testing.',anonymous:false,email:' TEST@example.test ',full_name:'Test Person'};
test('real Supabase SDK and synthetic storage integration',async()=>{
 failNextCreate=true;
 const {appeal:a}=await store.createAppeal(payload);
 assert.match(a.code,/^BDU-\d{4}-[A-Z2-9]{6}$/);assert.equal(a.email,'test@example.test');assert.equal(records.size,2);outcome('atomic create and retry collision');
 const {appeal:b}=await store.createAppeal({...payload,anonymous:true});assert.equal(b.email,'');assert.equal(b.full_name,'');outcome('anonymous creation + privacy');
 const x=await store.verifyAppealAccess(a.code);assert.equal(x.ok,true);assert.equal(x.appeal.code,a.code);assert.equal((await store.verifyAppealAccess('BDU-2026-ZZZZZZ')).ok,false);outcome('code tracking including unknown code');
 assert.equal(await store.getAppeal('BDU-2026-AAAAAA'),null);
 await assert.rejects(()=>store.getAppeal('BDU-2026-BBBBBB'),e=>e.code==='RLS');
 await assert.rejects(()=>store.getAppeal('BDU-2026-CCCCCC'),e=>e.status===500);
 outcome('missing 400 vs authorization and server errors');
 const named=await store.searchAppealsByEmail('TEST@example.test');assert.deepEqual(named.map(x=>x.code),[a.code]);outcome('email tracking');
 const linkedResult=await store.linkAppealToUser('synthetic-user',a.code);assert.equal(linkedResult.ok,true);assert.equal((await store.listUserAppeals('synthetic-user')).appeals[0].code,a.code);outcome('account-linked appeals');
 await store.appendToAppeal(a.code,{type:'user_message',text:'Extra information',by:'user'});assert.ok((await store.getAppeal(a.code)).history.some(x=>x.text==='Extra information'));outcome('append user history');
 await store.updateAppealStatus(a.code,'in_review',{by:'admin'});assert.equal((await store.getAppeal(a.code)).status,'in_review');outcome('admin update status');
 await store.appendToAppeal(a.code,{type:'reply',text:'Synthetic reply',by:'admin'});await store.updateAppealStatus(a.code,'resolved');const updated=await store.getAppeal(a.code);assert.equal(updated.status,'resolved');assert.equal(computeStats([updated]).responseSampleSize,1);assert.equal(computeStats([updated]).resolutionSampleSize,1);outcome('official replies and resolution analytics');
 const attached=await store.uploadAttachment(a.code,new File(['test'],'test.txt',{type:'text/plain'}));assert.ok(attached.path.includes(a.code));assert.ok((await store.listAttachments(a.code)).some(x=>x.path===attached.path));assert.ok(await store.getAttachmentUrl(attached.path));outcome('attachment upload, listing and signed link');
 const all=await store.getAllAppeals();assert.equal(all.appeals.length,2);assert.equal(all.failed.length,0);assert.equal(computeStats(all.appeals).total,2);assert.ok(toCsv(all.appeals).includes(a.code));outcome('admin listing, dashboard and CSV');
 const setting=await store.getSettings({force:true});assert.equal(setting.ai_backend_url,'');outcome('settings read');
 await store.deleteAppeal(a.code);assert.equal(await store.getAppeal(a.code),null);assert.equal(records.has(attached.path),false);outcome('appeal and attachment deletion');
 records.set('appeals/BDU-2026-ABC234.json','{"code":"invalid"}');const malformed=await store.getAllAppeals();assert.ok(malformed.failed.includes('BDU-2026-ABC234'));outcome('invalid record isolated without corrupting results');
 console.log('TOTAL',count,'integration checks passed; actual SDK, synthetic mock only');
});
