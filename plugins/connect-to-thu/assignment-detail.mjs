import {parse,parseFragment} from 'parse5';
import {gateway,homeworkFile,learn,learningUrl,vpn} from './urls.mjs';

const hidden=new Set(['script','style','template','iframe','object','noscript']);
const paragraphs=new Set(['p','div','section','article','blockquote','pre','h1','h2','h3','h4','h5','h6','ul','ol','table']);
const media=new Set(['img','video','audio','math','svg']);
const groups=['','答案附件','已提交附件','批改附件'];
const idPattern=/^[A-Za-z0-9_.-]{1,120}$/;
const downloadPath=/^\/b\/wlxt\/(?:kczy\/zy|kcgg\/wlkc_ggb|kc\/wj_wjb|kj\/wlkc_kjxxb)\/student\/downloadFile(?:\/[A-Za-z0-9_-]+){0,2}$/;
const previewPath='/f/wlxt/kc/wj_wjb/student/beforePlay';
const downloadFields=['fileId','wjid','wlkcid','xszyid','ggid','sfgk','mk','id'];

function attribute(node,key){return node.attrs?.find(item=>item.name===key)?.value;}
function hasClass(node,name){return (attribute(node,'class')??'').split(/\s+/).includes(name);}
function hasClasses(node,...names){
  return node.tagName==='div'&&names.every(name=>hasClass(node,name));
}
function* descendants(root){
  const stack=[root];
  while(stack.length){
    const node=stack.pop();
    if(hidden.has(node.tagName))continue;
    yield node;
    for(let index=(node.childNodes?.length??0)-1;index>=0;index--)stack.push(node.childNodes[index]);
  }
}

function plainText(root){
  const stack=[{node:root,pre:false}],parts=[];
  while(stack.length){
    const {node,pre,separator}=stack.pop();
    if(separator){parts.push(separator);continue;}
    if(hidden.has(node.tagName))continue;
    if(node.nodeName==='#text'){
      parts.push(pre?node.value:node.value.replace(/\s+/g,' '));
      continue;
    }
    if(node.tagName==='br'){parts.push('\n');continue;}
    const line=paragraphs.has(node.tagName)?'\n\n':node.tagName==='li'||node.tagName==='tr'?'\n':'';
    if(line){
      parts.push(line);
      stack.push({separator:line});
    }
    if(node.tagName==='li')parts.push('• ');
    if(node.tagName==='td'||node.tagName==='th')stack.push({separator:'\t'});
    for(let index=(node.childNodes?.length??0)-1;index>=0;index--)
      stack.push({node:node.childNodes[index],pre:pre||node.tagName==='pre'});
  }
  return parts.join('').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}

function sourceUrl(value,access){
  if(!value||value.length>4096)return null;
  const parsed=URL.parse(value,access==='official'?learn:vpn);
  if(!parsed||![learn,vpn].includes(parsed.origin)||parsed.username||parsed.password)return null;
  // The gateway can emit an absolute portal URL or omit its routing prefix on a root-relative link.
  const path=parsed.origin===vpn&&parsed.pathname.startsWith(gateway+'/')?
    parsed.pathname.slice(gateway.length):parsed.pathname;
  return {parsed,path};
}

function belongsToItem(url,courseId,itemId,kind){
  const course=url.searchParams.get('wlkcid');
  const item=url.searchParams.get(kind==='homework'?'xszyid':'ggid');
  return (!course||course===courseId)&&(!item||item===itemId);
}

function attachmentUrl(href,courseId,itemId,access,kind){
  const entry=sourceUrl(href,access);
  if(!entry||!belongsToItem(entry.parsed,courseId,itemId,kind))return null;
  const {path,parsed}=entry;
  const download=parsed.searchParams.get('downloadUrl');
  const candidate=download?sourceUrl(download,access):entry;
  if(candidate&&downloadPath.test(candidate.path)){
    if(kind==='notice'&&candidate.path.startsWith(homeworkFile)||
      kind==='homework'&&candidate.path.startsWith('/b/wlxt/kcgg/'))return null;
    const targetCourse=candidate.path.startsWith(homeworkFile+'/')?candidate.path.split('/')[7]:null;
    if(targetCourse&&targetCourse!==courseId||!belongsToItem(candidate.parsed,courseId,itemId,kind))return null;
    const query={};
    for(const name of downloadFields){
      const value=candidate.parsed.searchParams.get(name);
      if(value&&idPattern.test(value))query[name]=value;
    }
    return learningUrl(candidate.path,query,access);
  }
  if(kind!=='homework'||download||path!==previewPath)return null;
  const fileId=parsed.searchParams.get('fileId')??parsed.searchParams.get('wjid');
  return fileId&&idPattern.test(fileId)?learningUrl(homeworkFile+'/'+courseId+'/'+fileId,null,access):null;
}

function descriptionContent(node){
  return {description:plainText(node),hasMedia:Array.from(descendants(node)).some(child=>media.has(child.tagName))};
}
export function descriptionFromFragment(html){return descriptionContent(parseFragment(html));}

function attachment(link,courseId,itemId,access,kind){
  const href=attribute(link,'href');
  const url=attachmentUrl(href,courseId,itemId,access,kind);
  if(!url||url.length>512)return null;
  const label=plainText(link).replace(/\s+/g,' ');
  const params=sourceUrl(href,access)?.parsed.searchParams;
  const name=attribute(link,'download')||attribute(link,'title')||
    (/^(?:下载|预览|download|preview)$/i.test(label)?'':label)||
    params?.get('fileName')||params?.get('filename');
  const title=name?.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,120)||'附件';
  return {title,url};
}

export function parseNoticeAttachments(html,courseId,noticeId,access){
  const attachments=new Map();
  for(const node of descendants(parse(html))){
    if(node.tagName!=='a'||!hasClass(node,'ml-10'))continue;
    const file=attachment(node,courseId,noticeId,access,'notice');
    if(file&&!attachments.has(file.url))attachments.set(file.url,file);
  }
  return [...attachments.values()].slice(0,16);
}

const submittedLabel=/^(?:上交作业内容|提交内容|(?:submitted (?:homework|assignment) content|submission content|submitted content|your submission))\s*[:：]?$/i;
const feedbackLabel=/^(?:批改评语|作业评语|评语|(?:grading )?(?:feedback|comments))\s*[:：]?$/i;

export function parseHomeworkPage(html,courseId,assignmentId,access){
  let description=null,hasMedia=false,recognized=false,attachmentGroup=0;
  let submission,answer,feedback;
  const attachments=new Map();
  for(const node of descendants(parse(html))){
    if(hasClasses(node,'list','calendar','clearfix')){
      const right=node.childNodes?.find(child=>hasClasses(child,'fl','right'));
      const body=right?.childNodes?.find(child=>hasClasses(child,'c55'));
      if(body){
        if(description===null)({description,hasMedia}=descriptionContent(body));
        else if(!answer)answer=descriptionContent(body);
        recognized=true;
      }
    }
    if(hasClasses(node,'boxbox')){
      for(const label of descendants(node)){
        if(!hasClass(label,'left'))continue;
        const type=plainText(label);
        if(!submittedLabel.test(type)&&!feedbackLabel.test(type))continue;
        const siblings=label.parentNode.childNodes;
        const body=siblings.slice(siblings.indexOf(label)+1).find(sibling=>sibling.tagName);
        if(!body||!hasClass(body,'right'))continue;
        if(submittedLabel.test(type)&&!submission)submission=descriptionContent(body);
        if(feedbackLabel.test(type)&&!feedback)feedback=descriptionContent(body);
        recognized=true;
      }
    }
    if(!hasClasses(node,'list','fujian'))continue;
    recognized=true;
    const group=groups[attachmentGroup++];
    if(group===undefined)continue;
    for(const link of descendants(node)){
      if(link.tagName!=='a')continue;
      const file=attachment(link,courseId,assignmentId,access,'homework');
      if(!file)continue;
      const key=group+'\0'+file.url;
      if(!attachments.has(key))attachments.set(key,{...file,...(group?{group}:{})});
    }
  }
  return {recognized,description,hasMedia,attachments:[...attachments.values()],submission,answer,feedback};
}
