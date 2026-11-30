import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {parse,parseFragment} from 'parse5';
import {descriptionFromFragment,parseHomeworkPage} from './assignment-detail.mjs';
import {gateway,homework,homeworkPage,learningUrl} from './urls.mjs';

export const submissionService='personal.connect-to-thu.submission';
const submissionForm='/f/wlxt/kczy/zy/student/tijiao';
const submitPath='/b/wlxt/kczy/zy/student/tjzy';
const identifier=/^[A-Za-z0-9_-]{1,100}$/;
const hashPattern=/^[a-f0-9]{64}$/;
const maxBodyBytes=45000;
const modes=['open','submitted'];
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const jobResult=(outcome,reason)=>reason?{outcome,reason}:{outcome};
const errorWith=code=>Object.assign(Error(code),{code});

function* nodes(root){
  yield root;
  if(root.tagName==='template')return;
  for(const child of root.childNodes??[])yield* nodes(child);
}
const attribute=(node,name)=>node?.attrs?.find(item=>item.name===name)?.value;
const textOf=node=>[...nodes(node)].filter(child=>child.nodeName==='#text').map(child=>child.value).join('');
function enabled(node){
  for(let current=node;current;current=current.parentNode){
    if(attribute(current,'hidden')!==undefined||attribute(current,'aria-hidden')==='true'||
      /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attribute(current,'style')??'')||
      attribute(current,'aria-disabled')==='true'||attribute(current,'disabled')!==undefined||attribute(current,'readonly')!==undefined)
      return false;
  }
  return true;
}
const normalized=value=>value.replace(/\r\n/g,'\n').trim();

function editableMarkup(html){
  const tree=parseFragment(html);
  const safe=new Set(['p','div','br']);
  return [...nodes(tree)].every(node=>node.nodeName==='#text'||node.nodeName==='#document-fragment'||
    safe.has(node.tagName)&&!node.attrs?.length);
}
function htmlFromText(text){
  const escaped=text.replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[char]));
  return escaped?`<p>${escaped.replace(/\r?\n/g,'<br>')}</p>`:'';
}

export function parseSubmissionForm(html,id,mode){
  const all=[...nodes(parse(html))];
  const form=all.find(node=>node.tagName==='form'&&enabled(node)&&[...nodes(node)].some(control=>
    control.tagName==='input'&&attribute(control,'name')==='xszyid'&&attribute(control,'value')===id));
  if(!form)return null;
  const controls=[...nodes(form)];
  const textarea=controls.find(node=>node.tagName==='textarea'&&attribute(node,'name')==='zynr');
  const input=controls.find(node=>node.tagName==='input'&&attribute(node,'name')==='fileupload'&&attribute(node,'type')==='file');
  const target=attribute(form,'action')?.split('?')[0];
  const scriptOwnsForm=!target&&all.some(node=>node.tagName==='script'&&textOf(node).includes(submitPath)&&
    attribute(form,'id')&&textOf(node).includes(attribute(form,'id')));
  if(!target?.endsWith(submitPath)&&!scriptOwnsForm)return null;
  const action=controls.find(node=>['button','input','a'].includes(node.tagName)&&enabled(node)&&
    !attribute(node,'formaction')&&(attribute(node,'type')==='submit'||
      /^(?:确认提交|提交作业|再次提交|提交|重交|submit|resubmit)$/i.test((attribute(node,'value')??textOf(node)).trim())));
  if(!textarea||!enabled(textarea)||!action)return null;
  const original=textOf(textarea);
  if(mode==='submitted'&&!editableMarkup(original))return {rich:true};
  const fileAvailable=Boolean(input&&enabled(input));
  const accept=fileAvailable?(attribute(input,'accept')??'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean):[];
  const atom=value=>/^\d{1,8}$/.test(value??'')&&Number(value)>0?Number(value):null;
  return {original,body:descriptionFromFragment(original).description,fileAvailable,
    needsFile:fileAvailable&&attribute(input,'required')!==undefined,
    needsBody:attribute(textarea,'required')!==undefined,
    maxCharacters:atom(attribute(textarea,'maxlength')),accept,
    maxBytes:fileAvailable?atom(attribute(input,'data-max-bytes')):null};
}

export function ensureSubmissionSchema(db){
  db.exec(`CREATE TABLE IF NOT EXISTS submission_attempt (
    course TEXT NOT NULL, assignment TEXT NOT NULL, operation TEXT NOT NULL,
    outcome TEXT NOT NULL, reason TEXT, evidence TEXT NOT NULL, remote_time TEXT,
    PRIMARY KEY (course, assignment)
  )`);
}

function withAttempts(directory,action){
  const db=new DatabaseSync(join(directory,'campus.sqlite'));
  try{
    db.exec('PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL');
    const {user_version:version}=db.prepare('PRAGMA user_version').get();
    if(version>1)throw errorWith('storage');
    ensureSubmissionSchema(db);
    if(version===0)db.exec('PRAGMA user_version=1');
    return action(db);
  }finally{db.close();}
}
const getAttempt=(db,course,assignment)=>db.prepare('SELECT * FROM submission_attempt WHERE course=? AND assignment=?').get(course,assignment);
const pending=record=>record&&['sending','unknown'].includes(record.outcome);
const info=record=>record?{key:record.operation,outcome:record.outcome,reason:record.reason,submittedAt:record.remote_time}:null;
function storeAttempt(directory,course,id,key,evidence){
  return withAttempts(directory,db=>{
    db.exec('BEGIN IMMEDIATE');
    try{
      const previous=getAttempt(db,course,id);
      if(pending(previous)||previous?.operation===key){db.exec('COMMIT');return previous;}
      db.prepare(`INSERT INTO submission_attempt VALUES(?,?,?,'sending',NULL,?,NULL)
        ON CONFLICT(course,assignment) DO UPDATE SET operation=excluded.operation,
        outcome='sending',reason=NULL,evidence=excluded.evidence,remote_time=NULL`).run(course,id,key,JSON.stringify(evidence));
      db.exec('COMMIT');
      return null;
    }catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}
  });
}
function finishAttempt(directory,course,id,key,result,submittedAt=null){
  return withAttempts(directory,db=>{
    db.prepare(`UPDATE submission_attempt SET outcome=?,reason=?,remote_time=? WHERE course=? AND assignment=? AND operation=?
      AND outcome IN ('sending','unknown')`).run(result.outcome,result.reason??null,submittedAt,course,id,key);
    return {...result,submittedAt};
  });
}

function readFiles(page){
  return page.attachments.filter(file=>file.group==='已提交附件').map(({title,url})=>{
    const {pathname,search}=new URL(url);
    const path=pathname.startsWith(gateway+'/')?pathname.slice(gateway.length):pathname;
    return {name:title,id:digest(path+search),url};
  });
}
async function submissionRecord(session,course,id){
  const fields=new URLSearchParams({aoData:JSON.stringify([{name:'wlkcid',value:course}])});
  for(const state of ['submitted','graded']){
    const result=JSON.parse(await session.read(homework[state],{},fields));
    const rows=result?.object?.aaData??result?.object?.resultsList??result?.object??result?.resultList;
    if((result.result!=='success'&&result.message!=='success')||!Array.isArray(rows))throw errorWith('format');
    const row=rows.find(item=>String(item?.xszyid)===id);
    if(!row)continue;
    const date=typeof row.scsjStr==='string'&&row.scsjStr.trim()||row.scsj;
    let time=typeof date==='string'||typeof date==='number'?String(date).slice(0,80):'';
    if(/^\d{10,13}$/.test(time))time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium'})
      .format(Number(time)*(time.length===10?1000:1));
    const page=parseHomeworkPage(await session.read(homeworkPage,{wlkcid:course,xszyid:id}),course,id,session.access);
    if(!page.recognized)throw errorWith('format');
    return {state,time,body:page.submission?.description,hasMedia:page.submission?.hasMedia,files:readFiles(page)};
  }
  return null;
}

async function preflight(session,course,id,mode){
  const form=parseSubmissionForm(await session.read(submissionForm,{wlkcid:course,xszyid:id}),id,mode);
  if(!form||form.rich)return {unavailable:form?.rich?'rich':'no-form'};
  const previous=await submissionRecord(session,course,id);
  if(previous?.state==='graded'||Boolean(previous)!==(mode==='submitted')||
    previous&&(previous.hasMedia||!previous.time||previous.body===undefined&&form.body||
      normalized(previous.body??'')!==normalized(form.body)))return {unavailable:'changed'};
  if(mode==='open'&&normalized(form.body))return {unavailable:'changed'};
  const revision=digest([session.access,form,previous]);
  const {original,...editable}=form;
  return {...editable,original,previous,revision,access:session.access};
}

function validateSelection(review,body,file){
  if(review.needsBody&&!body.trim()||review.maxCharacters&&body.length>review.maxCharacters)return 'body';
  if(file&&(!review.fileAvailable||!hashPattern.test(file.sha256)||review.maxBytes&&file.size>review.maxBytes))return 'file';
  const extensions=review.accept.filter(token=>token.startsWith('.'));
  if(file&&extensions.length&&extensions.length===review.accept.length&&
    !extensions.some(extension=>file.name.toLowerCase().endsWith(extension)))return 'file';
  if(review.needsFile&&!file&&!review.previous?.files.length)return 'file';
  if(!body.trim()&&!file&&!review.previous?.files.length)return 'empty';
  return null;
}

export function matchesSubmissionRecord(record,evidence){
  if(!record?.time||record.hasMedia||record.time===evidence.time||
    (record.body===undefined&&evidence.hasBody)||digest(normalized(record.body??''))!==evidence.body)return false;
  if(evidence.newFile)return record.files.length===1&&record.files[0].name===evidence.newFile.name&&
    !evidence.files.some(file=>file.id===record.files[0].id);
  return digest(record.files.map(({id,name})=>({id,name})))===digest(evidence.files);
}

async function reconcile(directory,course,id,record,session,manual=false){
  try{
    const school=await submissionRecord(session,course,id);
    const evidence=JSON.parse(record.evidence);
    if(!matchesSubmissionRecord(school,evidence))return jobResult('unknown','unconfirmed');
    if(evidence.newFile){
      const file=await session.verifyAttachment(school.files[0].url);
      if(file.status!==200||file.bytes!==evidence.newFile.size||file.sha256!==evidence.newFile.sha256)
        return jobResult('unknown','unconfirmed');
    }
    return finishAttempt(directory,course,id,record.operation,jobResult('accepted',manual?'reconciled':undefined),school.time);
  }catch{return jobResult('unknown','unconfirmed');}
}

async function submit(directory,course,id,mode,revision,key,body,context,openSession){
  if(!context.uploadWebSession)return jobResult('rejected','unsupported');
  let session,review;
  try{
    session=await openSession();
    review=await preflight(session,course,id,mode);
  }catch(error){return jobResult('rejected',error.code??'preflight');}
  if(review.revision!==revision)return jobResult('rejected',review.unavailable??'changed');
  const file=context.selectedUpload;
  const issue=validateSelection(review,body,file);
  if(issue)return jobResult('rejected',issue);
  const markup=body===review.body?review.original:htmlFromText(body);
  if(Buffer.byteLength(markup)>60000)return jobResult('rejected','body');
  const plain=normalized(descriptionFromFragment(markup).description);
  const evidence={body:digest(plain),hasBody:Boolean(plain),time:review.previous?.time??'',
    files:review.previous?.files.map(({id,name})=>({id,name}))??[],newFile:file};
  let exists;
  try{exists=storeAttempt(directory,course,id,key,evidence);}catch{return jobResult('rejected','storage');}
  if(exists)return jobResult(exists.outcome==='accepted'?'accepted':'unknown','existing');
  const update=(outcome,reason)=>finishAttempt(directory,course,id,key,jobResult(outcome,reason));
  let response;
  try{
    response=await context.uploadWebSession({
      url:learningUrl(submitPath,{_csrf:session.token},session.access),
      referer:learningUrl(submissionForm,{wlkcid:course,xszyid:id},session.access),
      requestedWith:'XMLHttpRequest',fields:{xszyid:id,zynr:markup,isDeleted:'0',...(!file&&{fileupload:'undefined'})},
      ...(file&&{fileField:'fileupload'})
    });
  }catch(error){return error.code==='UPLOAD_NOT_DISPATCHED'?update('rejected','proxy'):update('unknown','unconfirmed');}
  let result;
  try{result=JSON.parse(response.body);}catch{return update('unknown','unconfirmed');}
  if(response.status>=200&&response.status<300&&['error','fail','failure'].includes(result?.result)){
    const message=typeof result.msg==='string'?result.msg:typeof result.message==='string'?result.message:'';
    if(/重新登录|会话已失效|session expired|sign in|login timeout/i.test(message))return update('unknown','unconfirmed');
    const reason=/截止|逾期|补交/.test(message)?'deadline':/附件|文件/.test(message)?'file':'school';
    return update('rejected',reason);
  }
  if(response.status<200||response.status>=300||result?.result!=='success')return update('unknown','unconfirmed');
  const verified=await reconcile(directory,course,id,{operation:key,evidence:JSON.stringify(evidence)},session);
  return verified.outcome==='accepted'?verified:update('unknown','unconfirmed');
}

export async function callSubmission(method,input,context,openSession){
  const length={submissionForm:3,submissionStatus:2,reconcileHomework:2,submitHomework:6}[method];
  const write=method==='submitHomework';
  const respond=value=>JSON.stringify(value);
  if(!length||!Array.isArray(input)||input.length!==length||input.some(value=>typeof value!=='string'))
    return respond(write?jobResult('rejected','input'):{error:'input'});
  const [course,id,mode,revision,key,body]=input;
  if(!identifier.test(course)||!identifier.test(id)||length>2&&!modes.includes(mode)||
    write&&(!hashPattern.test(revision)||!identifier.test(key)||Buffer.byteLength(body)>maxBodyBytes))
    return respond(write?jobResult('rejected','input'):{error:'input'});
  const directory=context.dataDirectory;
  try{
    if(write)return respond(await submit(directory,course,id,mode,revision,key,body,context,openSession));
    if(method==='submissionForm'){
      const status=withAttempts(directory,db=>getAttempt(db,course,id));
      if(pending(status))return respond({unavailable:'pending'});
      const {original,previous,...data}=await preflight(await openSession(),course,id,mode);
      return respond({...data,previousAttachment:previous?.files[0]?.name});
    }
    const status=withAttempts(directory,db=>getAttempt(db,course,id));
    if(method==='submissionStatus'||!pending(status))return respond({attempt:info(status)});
    const outcome=await reconcile(directory,course,id,status,await openSession(),true);
    return respond({attempt:{key:status.operation,...outcome}});
  }catch(error){
    if(write)return respond(jobResult('unknown','unconfirmed'));
    return respond({error:['sign-in','learn-session','denied','busy','network','format'].includes(error.code)?error.code:'storage'});
  }
}
