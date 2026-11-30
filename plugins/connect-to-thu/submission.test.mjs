import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {callSubmission,parseSubmissionForm} from './submission.mjs';
import {homework,homeworkPage} from './urls.mjs';

const target=['course','student-assignment'];
const form=(body='',source='')=>`<form action="/b/wlxt/kczy/zy/student/tjzy">
  <input name="xszyid" value="student-assignment"><textarea name="zynr">${body}</textarea>
  <input name="fileupload" type="file" accept=".txt" data-max-bytes="2000" ${source}>
  <button type="submit">提交</button></form>`;
const readback=body=>`<div class="boxbox"><div class="left">上交作业内容</div><div class="right"><p>${body}</p></div></div>`;
const submitted=(time='')=>JSON.stringify({result:'success',object:time?[{xszyid:target[1],scsjStr:time}]:[]});

function fixture(t,{post,initial=''}={}){
  const dir=mkdtempSync(join(tmpdir(),'omw-submission-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  let attempt=0,schoolTime=initial,previous='',schoolBody='',attachment='',remoteHash='';
  const context={dataDirectory:dir,async uploadWebSession(request){
    attempt++;
    return post?.(request,attempt)??{status:200,body:'{"result":"success"}'};
  }};
  async function getSession(){return {access:'official',token:'fixture-csrf',async verifyAttachment(){return {status:200,sha256:remoteHash,bytes:12};},async read(path){
    if(path.endsWith('/tijiao'))return form(previous);
    if(path===homework.submitted)return submitted(schoolTime);
    if(path===homework.graded)return submitted();
    if(path===homeworkPage)return readback(schoolBody)+attachment;
    assert.fail('unexpected school request '+path);
  }};}
  const call=async(method,input,alternative=context)=>JSON.parse(await callSubmission(method,input,alternative,getSession));
  const prepare=(mode='open')=>call('submissionForm',[...target,mode]);
  const send=(revision,key,body='正文',mode='open')=>call('submitHomework',[...target,mode,revision,key,body]);
  return {dir,prepare,send,call,context,attempts:()=>attempt,receipt(time,body,file,hash){
    schoolTime=time;schoolBody=body;remoteHash=hash;
    if(file)attachment='<div class="list fujian"></div><div class="list fujian"></div>'+
      '<div class="list fujian"><a href="/b/wlxt/kczy/zy/student/downloadFile/course/file">'+file+'</a></div>';
  },previous(body){previous=body;schoolBody=body;}};
}

test('submission form uses enabled controls, authoritative attachment settings and rich-text handoff',()=>{
  const ready=parseSubmissionForm(form('','required'),target[1],'open');
  assert.equal(ready.needsFile,true);
  assert.deepEqual(ready.accept,['.txt']);
  assert.equal(ready.maxBytes,2000);
  assert.equal(parseSubmissionForm(form().replace('<textarea','<textarea disabled'),target[1],'open'),null);
  assert.equal(parseSubmissionForm(form(),'different','open'),null);
  assert.equal(parseSubmissionForm('<form><textarea name="zynr" hidden></textarea></form><form><button type="submit">Search</button></form>'+
    '<script>const unrelated="/b/wlxt/kczy/zy/student/tjzy";</script>',target[1],'open'),null);
  assert.equal(parseSubmissionForm(form('&lt;p&gt;&lt;img src="/media"&gt;&lt;/p&gt;'),target[1],'submitted').rich,true);
});

test('verified multipart write checks the business result and matches the school record',async t=>{
  const f=fixture(t,{post(request){
    assert.match(request.url,/\/tjzy\?_csrf=fixture-csrf$/);
    assert.equal(request.fields.xszyid,target[1]);
    assert.equal(request.fields.zynr,'<p>正文 &amp; 核对</p>');
    assert.equal(request.fields.fileupload,'undefined');
    assert.equal(request.fields.isDeleted,'0');
    f.receipt('2026-11-30 17:22:50','正文 &amp; 核对');
    return {status:200,body:'{"result":"success"}'};
  }});
  const preview=await f.prepare();
  assert.match(preview.revision,/^[a-f0-9]{64}$/);
  assert.deepEqual(await f.send(preview.revision,'once','正文 & 核对'),{outcome:'accepted',submittedAt:'2026-11-30 17:22:50'});
  assert.equal((await f.call('submissionStatus',target)).attempt.outcome,'accepted');
  const db=new DatabaseSync(join(f.dir,'campus.sqlite'));
  try{assert.doesNotMatch(db.prepare('SELECT evidence FROM submission_attempt').get().evidence,/正文|核对/);}
  finally{db.close();}
});

test('a disconnected write survives reopen as unknown and only readback can resolve it',async t=>{
  const f=fixture(t,{post(){throw Error('socket disconnected');}});
  const preview=await f.prepare();
  const first=await f.send(preview.revision,'one');
  assert.equal(first.outcome,'unknown');
  assert.equal((await f.prepare()).unavailable,'pending');
  await f.send(preview.revision,'another');
  assert.equal(f.attempts(),1);
  f.receipt('2026-11-30 18:11:07','其他正文');
  assert.equal((await f.call('reconcileHomework',target)).attempt.outcome,'unknown');
  f.receipt('2026-11-30 18:11:07','正文');
  assert.equal((await f.call('reconcileHomework',target)).attempt.outcome,'accepted');
  assert.equal(f.attempts(),1);
});

test('preflight changes and explicit school rejection permit a fresh manual review',async t=>{
  const f=fixture(t,{post:()=>({status:200,body:'{"result":"error"}'})});
  const preview=await f.prepare();
  assert.equal((await f.send('a'.repeat(64),'wrong')).reason,'changed');
  assert.equal(f.attempts(),0);
  assert.equal((await f.send(preview.revision,'first')).outcome,'rejected');
  assert.equal((await f.prepare()).revision,preview.revision);
  assert.equal((await f.call('submitHomework',[...target,'open',preview.revision,'outside','正文'],{dataDirectory:f.dir})).reason,'unsupported');
  assert.equal(f.attempts(),1);
});


test('readback preserves line breaks and compares new attachment bytes by digest',async t=>{
  const f=fixture(t,{post(request){
    assert.equal(request.fileField,'fileupload');
    assert.equal(request.fields.zynr,'<p>第一行<br>第二行</p>');
    f.receipt('2026-11-30 18:11:07','第一行 第二行','answer.txt','a'.repeat(64));
    return {status:200,body:'{"result":"success"}'};
  }});
  const preview=await f.prepare();
  const hash='a'.repeat(64);
  const context={...f.context,selectedUpload:{name:'answer.txt',size:12,sha256:hash}};
  const result=await f.call('submitHomework',[...target,'open',preview.revision,'one','第一行\n第二行'],context);
  assert.equal(result.outcome,'unknown');
  f.receipt('2026-11-30 18:11:07','第一行<br>第二行','answer.txt','b'.repeat(64));
  assert.equal((await f.call('reconcileHomework',target)).attempt.outcome,'unknown');
  f.receipt('2026-11-30 18:11:07','第一行<br>第二行','answer.txt',hash);
  assert.equal((await f.call('reconcileHomework',target)).attempt.outcome,'accepted');
  assert.equal(f.attempts(),1);
});
