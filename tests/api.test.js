import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built = await build({entryPoints:['functions/api/[[path]].js'],bundle:true,platform:'neutral',format:'esm',write:false});
const {onRequest}=await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
const call=(path,options={},env={})=>onRequest({request:new Request('https://example.com/api/'+path,options),env});
test('returns a helpful response when D1 is not bound',async()=>{const r=await call('auth');assert.equal(r.status,503);assert.match((await r.json()).error,/database/i)});
test('rejects cross-origin mutations before touching the database',async()=>{const r=await call('auth',{method:'POST',headers:{Origin:'https://evil.example'},body:'{}'});assert.equal(r.status,403)});
test('returns a signed-out session without a cookie',async()=>{const r=await call('auth',{}, {DB:{}});assert.deepEqual(await r.json(),{user:null})});
test('health check reports missing bindings without exposing internals',async()=>{const r=await call('health');assert.equal(r.status,503);const body=await r.json();assert.equal(body.ok,false);assert.deepEqual(body.bindings,{db:false,media:false});assert.equal(body.database,'not-configured')});
test('health check reports a working database',async()=>{const DB={prepare(){return {first:async()=>({ok:1})}}};const r=await call('health',{},{DB,MEDIA:{}});assert.equal(r.status,200);const body=await r.json();assert.equal(body.ok,true);assert.equal(body.database,'ok');assert.deepEqual(body.bindings,{db:true,media:true})});
test('health check reports a broken database binding',async()=>{const DB={prepare(){throw new Error('no such database')}};const r=await call('health',{},{DB});assert.equal(r.status,503);assert.equal((await r.json()).database,'error')});
test('returns 404 for unknown API paths',async()=>{const r=await call('unknown',{}, {DB:{}});assert.equal(r.status,404)});

test('account, social and upload flows work with D1 and R2 bindings', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:'); sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values) || null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const objects=new Map();
  const MEDIA={async put(key,body){objects.set(key,body)},async get(key){const data=objects.get(key);return data?{body:data,size:data.byteLength}:null},async delete(key){objects.delete(key)}};
  const env={DB,MEDIA};
  const request=(path,body,cookie)=>call(path,{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)},env);
  let r=await request('auth',{action:'register',name:'Test Creator',email:'test@example.com',password:'a-strong-password'});
  assert.equal(r.status,201);const session=r.headers.get('set-cookie').split(';')[0];assert.equal((await r.json()).user.name,'Test Creator');
  r=await call('auth',{headers:{Cookie:session}},env);assert.equal((await r.json()).user.name,'Test Creator');
  const form=new FormData();form.append('file',new File([new Uint8Array([1,2,3])],'test.mp4',{type:'video/mp4'}));form.append('title','My first video');form.append('category','Education');
  r=await call('upload',{method:'POST',headers:{Origin:'https://example.com',Cookie:session},body:form},env);assert.equal(r.status,201);const {id}=await r.json();
  r=await call('videos',{},env);assert.equal((await r.json()).videos[0].title,'My first video');
  r=await call(`media/${id}`,{},env);assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[1,2,3]);
  r=await request(`videos/${id}/likes`,{},session);assert.equal(r.status,200);
  r=await call(`videos/${id}/likes`,{headers:{Cookie:session}},env);assert.deepEqual(await r.json(),{count:1,liked:true});
  r=await request(`videos/${id}/comments`,{body:'Great video'},session);assert.equal(r.status,200);
  r=await call(`videos/${id}/comments`,{},env);assert.equal((await r.json()).comments[0].body,'Great video');
  r=await request('auth',{action:'logout'},session);assert.equal(r.status,200);
  r=await call('auth',{headers:{Cookie:session}},env);assert.equal((await r.json()).user,null);
  sql.close();
});

test('admin endpoints enforce roles and manage members', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:'); sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values) || null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const register=async(name,email)=>{const r=await call('auth',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({action:'register',name,email,password:'a-strong-password'})},env);assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0]};
  const ownerCookie=await register('Site Owner','owner@example.com');
  const memberCookie=await register('Site Member','member@example.com');
  const get=(path,cookie)=>call(path,{headers:cookie?{Cookie:cookie}:{}},env);
  assert.equal((await get('admin/overview',memberCookie)).status,403);
  assert.equal((await get('admin/overview')).status,403);
  sql.prepare("UPDATE users SET role='owner' WHERE email='owner@example.com'").run();
  const overview=await get('admin/overview',ownerCookie);assert.equal(overview.status,200);assert.equal((await overview.json()).counts.users,2);
  const found=await (await get('admin/users?q=member@example.com',ownerCookie)).json();assert.equal(found.users.length,1);assert.equal(found.users[0].role,'user');
  const post=(path,body,cookie)=>call(path,{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)},env);
  const promote=await post(`admin/users/${found.users[0].id}/role`,{role:'admin'},ownerCookie);assert.equal(promote.status,200);
  assert.equal((await get('admin/overview',memberCookie)).status,200);
  const me=(await (await get('auth',ownerCookie)).json()).user;assert.equal(me.role,'owner');
  const self=await post(`admin/users/${me.id}/role`,{role:'user'},ownerCookie);assert.equal(self.status,403);
  sql.close();
});

test('uploads are stored in D1 chunks and streamed with range support when R2 is absent', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:'); sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values) || null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const register=await call('auth',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({action:'register',name:'Chunk Creator',email:'chunks@example.com',password:'a-strong-password'})},env);
  assert.equal(register.status,201);
  const session=register.headers.get('set-cookie').split(';')[0];
  const bytes=new Uint8Array(1024*1024+123).map((_,i)=>i%251);
  const form=new FormData();
  form.append('file',new File([bytes],'chunked.mp4',{type:'video/mp4'}));
  form.append('title','Chunked video');
  form.append('category','Technology');
  form.append('duration','42');
  form.append('poster',new File([new Uint8Array([255,216,255,224])],'poster.jpg',{type:'image/jpeg'}));
  let r=await call('upload',{method:'POST',headers:{Origin:'https://example.com',Cookie:session},body:form},env);
  assert.equal(r.status,201);
  const {id,storage}=await r.json();assert.equal(storage,'d1');
  r=await call('videos',{},env);const listed=(await r.json()).videos.find(v=>v.id===id);assert.equal(listed.durationSec,42);assert.equal(listed.thumb,`/api/thumb/${id}`);assert.equal(listed.url,`/api/media/${id}`);
  r=await call(`thumb/${id}`,{},env);assert.equal(r.headers.get('content-type'),'image/jpeg');assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[255,216,255,224]);
  r=await call(`media/${id}`,{},env);assert.equal(r.status,200);assert.equal(r.headers.get('accept-ranges'),'bytes');assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[...bytes]);
  r=await call(`media/${id}`,{headers:{Range:'bytes=100-199'}},env);assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),`bytes 100-199/${bytes.length}`);assert.deepEqual([...new Uint8Array(await r.arrayBuffer())],[...bytes.slice(100,200)]);
  sql.close();
});

test('publishes external video links without storing media', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:'); sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values) || null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const register=await call('auth',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({action:'register',name:'Link Creator',email:'links@example.com',password:'a-strong-password'})},env);
  const session=register.headers.get('set-cookie').split(';')[0];
  const post=body=>call('videos',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json',Cookie:session},body:JSON.stringify(body)},env);
  let r=await post({url:'https://cdn.example.com/trailers/clip.mp4',title:'Linked clip',category:'Movies'});
  assert.equal(r.status,201);
  const {id}=await r.json();
  r=await call('videos',{},env);const listed=(await r.json()).videos.find(v=>v.id===id);assert.equal(listed.provider,'external');assert.equal(listed.sourceUrl,'https://cdn.example.com/trailers/clip.mp4');assert.equal(listed.embed,null);
  r=await call(`media/${id}`,{},env);assert.equal(r.status,302);assert.equal(r.headers.get('location'),'https://cdn.example.com/trailers/clip.mp4');
  r=await post({url:'https://cdn.example.com/trailers/clip.mp4',title:'Duplicate'});assert.equal(r.status,409);
  r=await post({url:'not-a-url'});assert.equal(r.status,400);
  sql.close();
});

test('owners manage roles and deletions while admins can only suspend members', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:'); sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values) || null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const register=async(name,email)=>{const r=await call('auth',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({action:'register',name,email,password:'a-strong-password'})},env);assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0]};
  const ownerCookie=await register('Owner','owner2@example.com');
  const adminCookie=await register('Admin','admin2@example.com');
  const memberCookie=await register('Member','member2@example.com');
  const otherCookie=await register('Other','other2@example.com');
  sql.prepare("UPDATE users SET role='owner' WHERE email='owner2@example.com'").run();
  const post=(path,body,cookie)=>call(path,{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)},env);
  const authUser=async cookie=>(await (await call('auth',{headers:{Cookie:cookie}},env)).json()).user;
  const ownerId=(await authUser(ownerCookie)).id, adminId=(await authUser(adminCookie)).id;
  const users=(await (await call('admin/users',{headers:{Cookie:ownerCookie}},env)).json()).users;
  const member=users.find(u=>u.email==='member2@example.com'), other=users.find(u=>u.email==='other2@example.com');
  assert.equal((await post(`admin/users/${member.id}/role`,{role:'admin'},adminCookie)).status,403);
  assert.equal((await call(`admin/users/${member.id}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:adminCookie}},env)).status,403);
  assert.equal((await post(`admin/users/${adminId}/role`,{role:'admin'},ownerCookie)).status,200);
  const suspended=await post(`admin/users/${member.id}/suspend`,{minutes:60},adminCookie);assert.equal(suspended.status,200);assert.ok((await suspended.json()).suspendedUntil>Date.now());
  assert.equal((await post(`admin/users/${adminId}/suspend`,{minutes:60},adminCookie)).status,403);
  assert.equal((await authUser(memberCookie)),null);
  const blocked=await post('auth',{action:'login',email:'member2@example.com',password:'a-strong-password'});assert.equal(blocked.status,403);
  assert.equal((await post(`admin/users/${member.id}/restore`,{},adminCookie)).status,200);
  assert.equal((await post('auth',{action:'login',email:'member2@example.com',password:'a-strong-password'})).status,200);
  assert.equal((await post(`admin/users/${member.id}/suspend`,{duration:'365d'},adminCookie)).status,403);
  const longSuspend=await post(`admin/users/${member.id}/suspend`,{duration:'1y'},ownerCookie);assert.equal(longSuspend.status,200);assert.ok((await longSuspend.json()).suspendedUntil>Date.now()+300*86400000);
  assert.equal((await post(`admin/users/${member.id}/restore`,{},ownerCookie)).status,200);
  const forever=await post(`admin/users/${member.id}/suspend`,{duration:'forever'},ownerCookie);assert.equal(forever.status,200);assert.equal((await forever.clone().json()).suspendedUntil,0);
  assert.equal((await post('auth',{action:'login',email:'member2@example.com',password:'a-strong-password'})).status,403);
  assert.equal((await post(`admin/users/${member.id}/restore`,{},ownerCookie)).status,200);
  assert.equal((await call(`admin/users/${other.id}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:ownerCookie}},env)).status,200);
  assert.equal((await call(`admin/users/${ownerId}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:ownerCookie}},env)).status,403);
  const salt='test-salt', passwordHash='x'.repeat(64);
  sql.prepare("INSERT INTO users (id,email,name,password,salt,created_at) VALUES ('email-owner','sujeetraut217@gmail.com','Email Owner','"+passwordHash+"','"+salt+"',1)").run();
  const {createHash}=await import('node:crypto');
  const emailTokenHash=createHash('sha256').update('abcdef1234567890abcdef1234567890').digest('hex');
  sql.prepare("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?, 'email-owner', ?)").run(emailTokenHash,Date.now()+86400000);

  const emailOwner=(await (await call('auth',{headers:{Cookie:'arinx_session=abcdef1234567890abcdef1234567890'}},env)).json()).user;
  assert.equal(emailOwner.role,'owner');assert.equal(emailOwner.panel,'owner');
  sql.close();
});

test('Arinx AI creates a playable artifact through keyless Kilo', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:'); sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values) || null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async url=>{
    assert.match(String(url),/api\.kilo\.ai/);
    const payload={model:'kilo-auto/free',choices:[{message:{content:'<!doctype html><html><head><title>AI motion study</title></head><body style="background:#06122a"><h1>Motion study</h1><script>alert(1)</script></body></html>'}}]};
    return new Response(JSON.stringify(payload),{status:200,headers:{'Content-Type':'application/json'}});
  };
  try {
    const body={prompt:'Animate a blue waveform',code:'const wave = () => 42;',category:'Technology'};
    const r=await call('arinx-ai',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify(body)},env);
    assert.equal(r.status,201);
    const data=await r.json();assert.equal(data.provider,'arinx-ai');assert.equal(data.embed.type,'artifact');
    const artifact=await call(`artifact/${data.id}`,{},env);assert.equal(artifact.status,200);assert.match(artifact.headers.get('content-type'),/text\/html/);
    const html=await artifact.text();assert.match(html,/Motion study/);assert.doesNotMatch(html,/<script/i);assert.match(artifact.headers.get('content-security-policy'),/script-src 'none'/);
    const listed=(await (await call('videos',{},env)).json()).videos.find(v=>v.id===data.id);
    assert.equal(listed.embed.type,'artifact');assert.equal(listed.author,'ARINX AI');assert.equal(listed.authorRole,'user');
  } finally { globalThis.fetch=originalFetch; sql.close(); }
});

test('Arinx AI exposes models and accepts BYOK provider selection', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:'); sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values) || null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const originalFetch=globalThis.fetch, seen=[];
  globalThis.fetch=async(url,options={})=>{
    seen.push({url:String(url),headers:options.headers||{},body:options.body?JSON.parse(options.body):null});
    if (String(url).includes('/models')) return new Response(JSON.stringify({data:[{id:'kilo-auto/free',name:'Auto Free'},{id:'test/model:free',name:'Test Free'},{id:'paid/model'}]}),{status:200,headers:{'Content-Type':'application/json'}});
    return new Response(JSON.stringify({model:'gpt-4o-mini',choices:[{message:{content:'<!doctype html><html><head><title>BYOK scene</title></head><body style="background:#06122a"><h1>BYOK scene</h1></body></html>'}}]}),{status:200,headers:{'Content-Type':'application/json'}});
  };
  try {
    const models=await call('arinx-ai/models',{},env);assert.equal(models.status,200);
    const data=await models.json();assert.deepEqual(data.models.map(m=>m.id),['kilo-auto/free','test/model:free']);
    assert.ok(data.providers.some(p=>p.id==='openrouter'&&p.needsKey));
    const missing=await call('arinx-ai',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({prompt:'Test',provider:'openrouter',model:'gpt-4o'})},env);assert.equal(missing.status,400);
    const byok=await call('arinx-ai',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({prompt:'Test',provider:'openrouter',model:'gpt-4o-mini',apiKey:'sk-test'})},env);
    assert.equal(byok.status,201);
    const chat=seen.find(entry=>entry.url.includes('openrouter.ai'));assert.ok(chat);assert.equal(chat.headers.Authorization,'Bearer sk-test');assert.equal(chat.body.model,'gpt-4o-mini');
    const artifact=await call(`artifact/${(await byok.json()).id}`,{},env);assert.match(await artifact.text(),/BYOK scene/);
  } finally { globalThis.fetch=originalFetch; sql.close(); }
});

test('Arinx AI streams live Kilo output and takedowns hide videos temporarily', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:'); sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values) || null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const register=async(name,email)=>{const r=await call('auth',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({action:'register',name,email,password:'a-strong-password'})},env);assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0]};
  const ownerCookie=await register('Owner','owner3@example.com');
  const adminCookie=await register('Admin','admin3@example.com');
  const memberCookie=await register('Maker','maker3@example.com');
  sql.prepare("UPDATE users SET role='owner' WHERE email='owner3@example.com'").run();
  sql.prepare("UPDATE users SET role='admin' WHERE email='admin3@example.com'").run();
  const post=(path,body,cookie)=>call(path,{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)},env);
  const form=new FormData();form.append('file',new File([new Uint8Array([9,9,9])],'clip.mp4',{type:'video/mp4'}));form.append('title','Moderated clip');form.append('category','Education');
  const upload=await call('upload',{method:'POST',headers:{Origin:'https://example.com',Cookie:memberCookie},body:form},env);assert.equal(upload.status,201);const videoId=(await upload.json()).id;
  assert.equal((await call(`admin/videos/${videoId}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:adminCookie}},env)).status,403);
  const down=await post(`admin/videos/${videoId}/takedown`,{duration:'24h'},adminCookie);assert.equal(down.status,200);assert.ok((await down.json()).takenDownUntil>Date.now());
  const publicList=(await (await call('videos',{},env)).json()).videos;assert.equal(publicList.find(v=>v.id===videoId),undefined);
  assert.equal((await call(`media/${videoId}`,{},env)).status,403);
  assert.equal((await post(`admin/videos/${videoId}/restore`,{},adminCookie)).status,200);
  assert.ok((await (await call('videos',{},env)).json()).videos.some(v=>v.id===videoId));
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{
    assert.match(String(url),/api\.kilo\.ai/);
    assert.equal(JSON.parse(options.body).stream,true);
    const chunks=['<!doctype html><html><head><title>Live scene</title></head><body><h1>Live scene</h1>','<style>@keyframes drift{from{transform:translateX(0)}to{transform:translateX(40px)}}</style><div class="scene">Streaming</div></body></html>'];
    const body=chunks.map(text=>`data: ${JSON.stringify({model:'kilo-auto/free',choices:[{delta:{content:text}}]})}`).join('\n')+'\ndata: [DONE]\n';
    return new Response(body,{status:200,headers:{'Content-Type':'text/event-stream'}});
  };
  try {
    const streamed=await call('arinx-ai/stream',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({prompt:'Live blue scene',code:'animate()',category:'Science'})},env);
    assert.equal(streamed.status,200);assert.match(streamed.headers.get('content-type'),/ndjson/);
    const text=await streamed.text();assert.match(text,/"type":"delta"/);assert.match(text,/"type":"done"/);
    const done=JSON.parse(text.trim().split('\n').pop());assert.equal(done.video.provider,'arinx-ai');
    const artifact=await call(`artifact/${done.video.id}`,{},env);assert.match(await artifact.text(),/Live scene/);
  } finally { globalThis.fetch=originalFetch; }
  assert.equal((await call(`admin/videos/${videoId}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:ownerCookie}},env)).status,200);
  sql.close();
});

test('Streams posts and Series playlists work with owner moderation', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:');
  sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values)||null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const jsonHeaders={Origin:'https://example.com','Content-Type':'application/json'};
  const request=(path,method,cookie,body)=>call(path,{method,headers:{...jsonHeaders,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body||{})},env);
  const reg=await request('auth','POST','',{action:'register',name:'Series Creator',email:'series@example.com',password:'a-strong-password'});
  assert.equal(reg.status,201);
  const cookie=reg.headers.get('set-cookie').split(';')[0];
  const user=sql.prepare('SELECT id FROM users WHERE email=?').get('series@example.com');
  sql.prepare("INSERT INTO videos (id,user_id,title,description,category,object_key,content_type,created_at,provider) VALUES ('series-video','"+user.id+"','Episode One','','Entertainment','','video/mp4',1,'d1')").run();
  const post=await request('posts','POST',cookie,{body:'A new community post',linkUrl:'https://example.com/watch'});
  assert.equal(post.status,201);
  const posts=await call('posts',{},env);assert.equal((await posts.json()).posts[0].body,'A new community post');
  const created=await request('series','POST',cookie,{title:'Blue Planet',description:'A cinematic series',category:'Science'});
  assert.equal(created.status,201);
  const series=await created.json();
  const added=await request(`series/${series.id}/episodes`,'POST',cookie,{videoId:'series-video',title:'Pilot'});
  assert.equal(added.status,201);
  const list=await call('series',{},env);
  const listed=(await list.json()).series.find(s=>s.id===series.id);
  assert.equal(listed.episodeCount,1);assert.equal(listed.firstEpisodeId,'series-video');
  const detail=await call(`series/${series.id}`,{},env);
  const body=await detail.json();
  assert.equal(body.episodes[0].episodeTitle,'Pilot');
  const missing=await request('series','POST','',{title:'No auth'});assert.equal(missing.status,401);
  const removed=await request(`series/${series.id}/episodes/series-video`,'DELETE',cookie);assert.equal(removed.status,200);
  assert.equal((await (await call(`series/${series.id}`,{},env)).json()).episodes.length,0);
  const deleted=await request(`posts/${(await post.json()).id}`,'DELETE',cookie);assert.equal(deleted.status,200);
  sql.close();
});

test('posts support uploaded images with text', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:');
  sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values)||null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const reg=await call('posts/image',{method:'POST',headers:{Origin:'https://example.com',Cookie:'arinx_session=image-user'}},env);
  assert.equal(reg.status,401);
  const created=await call('auth',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify({action:'register',name:'Image Poster',email:'image@example.com',password:'a-strong-password'})},env);
  const cookie=created.headers.get('set-cookie').split(';')[0];
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=','base64');
  const form=new FormData();form.append('file',new File([new Uint8Array(png)],'pic.png',{type:'image/png'}));
  const uploaded=await call('posts/image',{method:'POST',headers:{Origin:'https://example.com',Cookie:cookie},body:form},env);
  assert.equal(uploaded.status,201);
  const image=await uploaded.json();
  assert.match(image.url,/^\/api\/post-image\//);
  assert.equal((await call(image.url.slice(5),{},env)).status,200);
  const made=await call('posts',{method:'POST',headers:{Origin:'https://example.com','Content-Type':'application/json',Cookie:cookie},body:JSON.stringify({body:'Look at this',imageUrl:image.url})},env);
  assert.equal(made.status,201);
  const list=await call('posts',{},env);
  assert.equal((await list.json()).posts[0].imageUrl,image.url);
  await call(`posts/${(await made.json()).id}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:cookie}},env);
  assert.equal((await call(image.url.slice(5),{},env)).status,404);
  sql.close();
});

test('owner can warn users and delete series from the console', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:');
  sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values)||null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const env={DB};
  const headers={'Content-Type':'application/json',Origin:'https://example.com'};
  const register=(name,email)=>call('auth',{method:'POST',headers,body:JSON.stringify({action:'register',name,email,password:'a-strong-password'})},env);
  const ownerReg=await register('Boss','sujeetraut217@gmail.com');
  const ownerCookie=ownerReg.headers.get('set-cookie').split(';')[0];
  const userReg=await register('Member','member-notify@example.com');
  const userCookie=userReg.headers.get('set-cookie').split(';')[0];
  const member=sql.prepare('SELECT id FROM users WHERE email=?').get('member-notify@example.com');
  const warn=await call(`admin/users/${member.id}/warn`,{method:'POST',headers:{...headers,Cookie:ownerCookie},body:JSON.stringify({message:'Please keep uploads respectful.'})},env);
  assert.equal(warn.status,200);
  const notes=await call('notifications',{headers:{Cookie:userCookie}},env);
  assert.equal((await notes.json()).notifications[0].body,'Please keep uploads respectful.');
  const made=await call('series',{method:'POST',headers:{...headers,Cookie:ownerCookie},body:JSON.stringify({title:'Remove me'})},env);
  const series=await made.json();
  const denied=await call(`admin/series/${series.id}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:userCookie}},env);
  assert.equal(denied.status,403);
  const removed=await call(`admin/series/${series.id}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:ownerCookie}},env);
  assert.equal(removed.status,200);
  assert.equal((await (await call('admin/series',{headers:{Cookie:ownerCookie}},env)).json()).series.length,0);
  sql.close();
});

test('R2 holds every binary and D1 keeps text only', async()=>{
  const {DatabaseSync}=await import('node:sqlite');
  const {readFileSync}=await import('node:fs');
  const sql=new DatabaseSync(':memory:');
  sql.exec(['migrations/0001_initial.sql','migrations/0002_admin_role.sql','migrations/0003_media_and_imports.sql','migrations/0004_suspensions_and_ai.sql','migrations/0005_video_takedowns.sql','migrations/0006_posts_and_series.sql','migrations/0007_upload_kinds_and_post_images.sql','migrations/0008_notifications.sql','migrations/0009_r2_object_keys.sql'].map(f=>readFileSync(f,'utf8')).join('\n'));
  const DB={prepare(query){const bound=(values=[])=>({async first(){return sql.prepare(query).get(...values)||null},async all(){return {results:sql.prepare(query).all(...values)}},async run(){sql.prepare(query).run(...values);return {success:true}}});return {...bound(),bind(...values){return bound(values)}}}};
  const objects=new Map();
  const MEDIA={
    async put(key,body,options){objects.set(key,{body,type:options?.httpMetadata?.contentType||''})},
    async get(key){const row=objects.get(key);return row?{body:row.body,size:row.body.byteLength??row.body.size}:null},
    async delete(key){objects.delete(key)}
  };
  const env={DB,MEDIA};
  const jsonHeaders={'Content-Type':'application/json',Origin:'https://example.com'};
  const reg=await call('auth',{method:'POST',headers:jsonHeaders,body:JSON.stringify({action:'register',name:'R2 Creator',email:'r2@example.com',password:'a-strong-password'})},env);
  const cookie=reg.headers.get('set-cookie').split(';')[0];
  const form=new FormData();
  form.append('file',new File([new Uint8Array([9,8,7,6])],'clip.mp4',{type:'video/mp4'}));
  form.append('title','R2 clip');
  form.append('category','Technology');
  form.append('poster',new File([new Uint8Array([5,5,5])],'poster.png',{type:'image/png'}));
  const uploaded=await call('upload',{method:'POST',headers:{Origin:'https://example.com',Cookie:cookie},body:form},env);
  assert.equal(uploaded.status,201);
  const {id,storage}=await uploaded.json();
  assert.equal(storage,'r2');
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM media_chunks').get().n,0);
  const video=sql.prepare('SELECT object_key FROM videos WHERE id=?').get(id);
  assert.equal(video.object_key,`videos/${id}`);
  assert.equal(objects.has(`videos/${id}`),true);
  const thumb=sql.prepare('SELECT object_key,bytes FROM video_thumbs WHERE video_id=?').get(id);
  assert.equal(thumb.object_key,`thumbs/${id}`);
  assert.equal(thumb.bytes,null);
  assert.equal((await call(`thumb/${id}`,{},env)).status,200);
  const media=await call(`media/${id}`,{},env);
  assert.equal(media.status,200);
  assert.deepEqual([...new Uint8Array(await media.arrayBuffer())],[9,8,7,6]);
  const imageForm=new FormData();
  imageForm.append('file',new File([new Uint8Array([1,1,2,2])],'pic.png',{type:'image/png'}));
  const imageUp=await call('posts/image',{method:'POST',headers:{Origin:'https://example.com',Cookie:cookie},body:imageForm},env);
  assert.equal(imageUp.status,201);
  const image=await imageUp.json();
  const imageId=image.url.split('/').pop();
  const stored=sql.prepare('SELECT object_key,bytes FROM post_images WHERE id=?').get(imageId);
  assert.equal(stored.object_key,`images/${imageId}`);
  assert.equal(stored.bytes,null);
  assert.equal((await call(image.url.slice(5),{},env)).status,200);
  const made=await call('posts',{method:'POST',headers:{...jsonHeaders,Cookie:cookie},body:JSON.stringify({body:'R2 image',imageUrl:image.url})},env);
  assert.equal(made.status,201);
  await call(`posts/${(await made.json()).id}`,{method:'DELETE',headers:{Origin:'https://example.com',Cookie:cookie}},env);
  assert.equal(objects.has(`images/${imageId}`),false);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM post_images').get().n,0);
  const health=await (await call('health',{},env)).json();
  assert.equal(health.storage,'r2');
  assert.equal(health.r2,true);
  sql.close();
});
