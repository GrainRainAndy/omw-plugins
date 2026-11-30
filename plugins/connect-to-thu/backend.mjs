import * as paths from './urls.mjs';
import {submissionService,callSubmission} from './submission.mjs';
import {descriptionFromFragment,parseHomeworkPage,parseNoticeAttachments} from './assignment-detail.mjs';
import {callFavorites} from './file-favorites.mjs';

class Unavailable extends Error{
  constructor(code,status){super(code);this.code=code;this.status=status;}
}
const invalid=()=>new Unavailable('format');
const termPattern=/^\d{4}-\d{4}-[1-3]$/;
const idPattern=/^[A-Za-z0-9_-]{1,100}$/;
const entities={amp:'&',lt:'<',gt:'>',apos:"'",quot:'"',nbsp:' '};
const dateFormatter=new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
});
const gradeLevels=new Map([
  [-100,'已阅'],[-99,'A+'],[-98,'A'],[-92,'A-'],[-87,'B+'],[-85,'优秀'],[-82,'B'],[-78,'B-'],[-74,'C+'],
  [-71,'C'],[-68,'C-'],[-67,'G'],[-66,'D+'],[-65,'免课'],[-64,'D'],[-63,'P'],[-62,'EX'],[-61,'免修'],
  [-60,'通过'],[-59,'不通过'],[-55,'W'],[-51,'I'],[-50,'缓考'],[-31,'NA'],[-30,'F']
]);
const noticeLimit=10000;
const noticePageSize=12;
const readMethods=new Set(['terms','courses','meetings','assignments','assignmentDetail',
  'files','fileCategories','categoryFiles','notifications','notificationAttachment']);
function text(value,max=240){
  if(typeof value!=='string')return '';
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|apos|quot|nbsp);/gi,(whole,entity)=>{
    if(entity[0]!=='#')return entities[entity.toLowerCase()]??whole;
    const hexadecimal=entity[1].toLowerCase()==='x';
    const point=Number.parseInt(entity.slice(hexadecimal?2:1),hexadecimal?16:10);
    return point>0&&point<=0x10ffff?String.fromCodePoint(point):whole;
  }).replace(/\s+/g,' ').trim().slice(0,max);
}
function deadline(value){
  if(typeof value==='string'){
    const plain=/^(\d{4}-\d{2}-\d{2})(?:[ T]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?)?$/.exec(value);
    if(plain){
      const day=new Date(plain[1]+'T00:00:00Z');
      if(!Number.isFinite(+day)||day.toISOString().slice(0,10)!==plain[1])return '';
      return plain[2]?plain[1]+' '+plain[2]+':'+plain[3]:plain[1];
    }
    const dotnet=/^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(value);
    if(dotnet||/^\d{10,13}$/.test(value))return deadline(Number(dotnet?.[1]??value));
    if(!/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value))return '';
  }
  if(typeof value!=='string'&&typeof value!=='number')return '';
  const instant=new Date(typeof value==='number'&&Math.abs(value)<1e11?value*1000:value);
  return Number.isFinite(+instant)?dateFormatter.format(instant):'';
}
function list(value){
  if(!Array.isArray(value))throw invalid();
  return value;
}
function contentRows(value){
  return list(value?.object?.aaData??value?.object?.resultsList??value?.object??value?.resultList);
}
function id(value){
  if(typeof value==='number'&&Number.isSafeInteger(value))value=String(value);
  if(typeof value!=='string'||!idPattern.test(value))throw invalid();
  return value;
}
function optionalId(value){
  try{return id(value);}catch{return undefined;}
}
function schoolTime(...values){
  for(const value of values){
    if(value===0||value==='0')continue;
    const normalized=deadline(value);
    if(normalized)return normalized;
  }
}
function grade(value){
  if(typeof value==='number'&&Number.isFinite(value))return gradeLevels.get(value)??String(value);
  if(typeof value!=='string')return undefined;
  const code=text(value,32);
  return gradeLevels.get(Number(code))??(code||undefined);
}
function flag(value){
  if([true,1,'1','是'].includes(value))return true;
  if([false,0,'0','否'].includes(value))return false;
}
function pendingCount(value){
  if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+$/.test(value)))return undefined;
  const count=Number(value);
  return Number.isSafeInteger(count)&&count>=0?count:undefined;
}
function title(value){
  const valueText=text(value);
  if(!valueText)throw invalid();
  return valueText;
}
function shortDescription(value,limit){
  const plain=typeof value==='string'&&value?descriptionFromFragment(value).description:'';
  return plain.slice(0,limit)||undefined;
}
function sizeInBytes(value){
  const bytes=pendingCount(value);
  if(bytes===undefined)return '';
  if(bytes<1024)return bytes+' B';
  const unit=Math.min(3,Math.floor(Math.log(bytes)/Math.log(1024)));
  return (bytes/1024**unit).toFixed(1).replace(/\.0$/,'')+' '+['B','KB','MB','GB'][unit];
}
function fileEntry(row,category){
  if(category&&(!Array.isArray(row)||row.length!==15))throw invalid();
  if(category){
    const [recordId,name,important,,,description,date,downloadId,unread,bytes,publishDate,,,format]=row;
    return {
      id:id(downloadId),recordId:id(recordId),categoryId:category,title:title(name),size:sizeInBytes(bytes),
      format:text(format,24).toUpperCase()||undefined,date:schoolTime(date,publishDate),
      description:shortDescription(description,320),unread:flag(unread),important:flag(important)
    };
  }
  const categoryId=Object.hasOwn(row??{},'kjflid')?
    row.kjflid===null||row.kjflid===''?null:optionalId(row.kjflid):undefined;
  return {
    id:id(row?.wjid),recordId:optionalId(row?.kjxxid),categoryId,title:title(row?.bt),
    size:text(row?.fileSize,32)||sizeInBytes(row?.wjdx),format:text(row?.wjlx,24).toUpperCase()||undefined,
    date:schoolTime(row?.scsj,row?.scsjStr),description:shortDescription(row?.ms,320),
    unread:flag(row?.isNew),important:flag(row?.sfqd)
  };
}
function noticeEntry(row,key,access,expired){
  const noticeId=id(row?.ggid??row?.id);
  if(row.wlkcid!==undefined&&id(row.wlkcid)!==key)throw invalid();
  let description='',hasMedia=false,descriptionError;
  try{
    if(typeof row.ggnr==='string'&&row.ggnr.trim()){
      const html=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.fromBase64(row.ggnr));
      ({description,hasMedia}=descriptionFromFragment(html));
    }else if(row.ggnr!=null&&typeof row.ggnr!=='string')descriptionError=true;
  }catch{descriptionError=true;}
  const hasRead=flag(row.sfyd);
  return {
    id:noticeId,title:title(row.bt??row.ggbt),author:text(row.fbrxm,100),
    date:schoolTime(row.fbsj,row.fbsjStr)??'',
    description:description.slice(0,900),descriptionLimited:description.length>900||undefined,descriptionError,
    hasMedia:hasMedia||undefined,
    unread:hasRead===undefined?undefined:!hasRead,important:flag(row.sfqd),expired:expired||undefined,
    attachmentTitle:text(row.fjmc,120)||undefined,url:paths.noticePage(key,noticeId,access)
  };
}
function noticeTotal(result){
  const object=result?.object;
  for(const key of ['iTotalDisplayRecords','iTotalRecords','totalRecords','totalCount','total']){
    const total=object?.[key]??result?.[key];
    if(total==null)continue;
    const count=pendingCount(typeof total==='string'?total.trim():total);
    if(count===undefined)throw invalid();
    return count;
  }
}
function notificationPage(result,key,offset,access){
  const expired=offset>=noticeLimit;
  const start=offset%noticeLimit;
  const limit=Math.min(noticePageSize,noticeLimit-start);
  const rows=contentRows(result);
  const total=noticeTotal(result);
  const loaded=start+rows.length;
  if(rows.length>limit||total!==undefined&&(loaded>total||loaded<total&&!rows.length))throw invalid();
  const more=total===undefined?rows.length===limit:loaded<total;
  const items=rows.map(row=>noticeEntry(row,key,access,expired));
  if(new Set(items.map(item=>item.id)).size!==items.length)throw invalid();
  if(more&&loaded>=noticeLimit)return {items,next:null,limited:true};
  return {items,next:more?offset+rows.length:expired?null:noticeLimit};
}
function checkResponse(response){
  const body=response.body??'';
  if(response.status===401||response.status>=300&&response.status<400||
    /\b(?:id=["']sm2publicKey|name=["']i_pass|class=["'][^"']*(?:id-login-form|learn-login-form))|login_timeout/i.test(body.slice(0,20000)))
    throw new Unavailable('sign-in');
  if(response.status===429||response.status===503)throw new Unavailable('busy');
  if(response.status===403)throw new Unavailable('denied');
  if(response.status===400)throw new Unavailable('request',400);
  if(response.status<200||response.status>=300)throw new Unavailable('remote',response.status);
  return body;
}
function failure(error,stage){
  const code=error instanceof Unavailable?error.code:'format';
  if(Number.isInteger(error.status))return {error:code,stage,status:error.status};
  return code==='format'?{error:code,stage}:{error:code};
}
function json(body){
  try{return JSON.parse(body);}catch{throw invalid();}
}
function attributes(tag){
  const pairs=tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g);
  return new Map(Array.from(pairs,match=>[match[1].toLowerCase(),match[2]??match[3]??match[4]]));
}
function csrf(body){
  const link=/(?:[?&]|&amp;)_csrf=([\w.~%+-]{8,512})/.exec(body)?.[1];
  if(link){
    try{return decodeURIComponent(link);}catch{return '';}
  }
  for(const [tag] of body.matchAll(/<(?:meta|input)\b[^>]*>/gi)){
    const fields=attributes(tag);
    const token=fields.get('content')??fields.get('value');
    if(fields.get('name')==='_csrf'&&/^[\w.~+/=-]{8,512}$/.test(token??''))return token;
  }
  return /(?:["']?_csrf["']?|["']csrfToken["'])\s*[:=]\s*["']([\w.~+/=-]{8,512})["']/i.exec(body)?.[1]??'';
}
function needsLearningSession(body){
  return body.length<4000&&/__vpn_hostname_data|wengine_vpn_ticket|访问跳转|WebVPN/i.test(body)&&
    !/\bname=["']_csrf["']/i.test(body);
}
function semesters(body){
  const content=body.trim();
  const options=Array.from(content.matchAll(/<option\b[^>]*>/gi),([tag])=>attributes(tag).get('value'));
  if(options.length){
    const values=options.filter(value=>termPattern.test(value??''));
    if(!values.length&&options.some(Boolean))throw invalid();
    return values;
  }
  const jsonp=/^[A-Za-z_$][\w.$]*\s*\(([\s\S]+)\)\s*;?$/.exec(content);
  const data=json(jsonp?.[1]??content);
  const values=list(Array.isArray(data)?data:data?.resultList??data?.object);
  const valid=values.filter(value=>typeof value==='string'&&termPattern.test(value));
  if(!valid.length&&values.some(value=>value!=null))throw invalid();
  return valid;
}
function parameters(method,input){
  if(method==='terms'&&input==='')return {offset:0};
  if(method==='assignmentDetail'){
    if(!Array.isArray(input)||input.length!==3||input.some(value=>typeof value!=='string')||
      !idPattern.test(input[0])||!idPattern.test(input[1])||input[2]&&!idPattern.test(input[2]))throw new Unavailable('input');
    return {key:input[0],assignmentId:input[1],baseId:input[2]};
  }
  if(method==='notificationAttachment'){
    if(!Array.isArray(input)||input.length!==2||input.some(value=>typeof value!=='string'||!idPattern.test(value)))
      throw new Unavailable('input');
    return {key:input[0],noticeId:input[1]};
  }
  const length=['assignments','categoryFiles'].includes(method)?3:2;
  if(!Array.isArray(input)||input.length!==length||input.some(value=>typeof value!=='string')||!/^\d{1,5}$/.test(input.at(-1)))
    throw new Unavailable('input');
  const [key,state]=input;
  const offset=Number(input.at(-1));
  if(!(method==='courses'?termPattern:idPattern).test(key)||method==='assignments'&&!Object.hasOwn(paths.homework,state)||
    method==='categoryFiles'&&!idPattern.test(state)||method==='notifications'&&offset>=noticeLimit*2)
    throw new Unavailable('input');
  return {key,state,offset};
}
function paginate(items,offset){
  const page=[];
  let bytes=0;
  for(const item of items.slice(offset,offset+40)){
    bytes+=Buffer.byteLength(JSON.stringify(item))+1;
    if(bytes>60000)break;
    page.push(item);
  }
  return {items:page,next:offset+page.length<items.length?offset+page.length:null};
}
function assignmentSection(attachments,group,content){
  const files=attachments.filter(file=>file.group===group).map(({title,url})=>({title,url}));
  if(!files.length&&!content?.description&&!content?.hasMedia)return undefined;
  return {description:content?.description.slice(0,1500)??'',hasMedia:content?.hasMedia||undefined,attachments:files};
}
async function openCampusSession(context,readStage){
  if(!context.requestWebSession)throw new Unavailable('unsupported');
  async function fetch(request){
    try{return await context.requestWebSession(request);}catch{throw new Unavailable('network');}
  }
  let landing='',access='webvpn',needsLogin;
  try{landing=checkResponse(await fetch({url:paths.wrapped(paths.student)}));}
  catch(error){
    if(error.code!=='sign-in')throw error;
    needsLogin=error;
  }
  let token=csrf(landing);
  if(!token&&(needsLogin||needsLearningSession(landing))){
    access='official';
    try{token=csrf(checkResponse(await fetch({url:paths.learningUrl(paths.student,null,access)})));}
    catch(error){
      if(error.code==='sign-in')throw needsLogin??new Unavailable('learn-session');
      throw error;
    }
    if(!token)throw new Unavailable('learn-session');
  }
  if(!token){
    const fallback=await fetch({url:paths.wrapped(paths.student+'index')});
    if(fallback.status!==404)token=csrf(checkResponse(fallback));
  }
  if(!token)throw invalid();
  async function read(path,query,body){
    const url=paths.learningUrl(path,{...query,_csrf:token},access);
    return checkResponse(await fetch(body?{
      url,method:'POST',body:body.toString(),
      requestedWith:'XMLHttpRequest',
      referer:paths.learn+paths.student+(access==='webvpn'||readStage==='notifications'?'index':'')
    }:{url}));
  }
  function verifyAttachment(value){
    const url=new URL(value);
    url.searchParams.set('_csrf',token);
    return fetch({url:url.href,responseMode:'sha256'});
  }
  return {access,token,read,verifyAttachment};
}
export async function call(service,method,input,context){
  if(service===submissionService)return callSubmission(method,input,context,()=>openCampusSession(context,'submission'));
  if(service!==paths.service)return '{"error":"input"}';
  if(method==='fileFavorites'||method==='setFileFavorite')return callFavorites(method,input,context);
  if(!readMethods.has(method))return '{"error":"input"}';
  if(!context.requestWebSession)return '{"error":"unsupported"}';
  let stage='home';
  try{
    const {key,state,offset,assignmentId,baseId,noticeId}=parameters(method,input);
    const {read,access}=await openCampusSession(context,method);
    const session=access==='official'?{access}:{};
    stage=method;
    if(method==='terms'){
      return JSON.stringify({items:[...new Set(semesters(await read(paths.terms)))].sort().reverse(),next:null,...session});
    }
    if(method==='assignmentDetail'){
      let description=null,hasMedia=false,attachments=[],descriptionError,attachmentsError,submission,answer,feedback;
      try{
        const markup=await read(paths.homeworkPage,{wlkcid:key,xszyid:assignmentId});
        const page=parseHomeworkPage(markup,key,assignmentId,access);
        ({description,hasMedia,attachments,submission,answer,feedback}=page);
        if(!page.recognized)attachmentsError={error:'format',stage};
      }catch(error){
        if(!['denied','remote'].includes(error.code))throw error;
        attachmentsError=failure(error,stage);
      }
      if(description===null&&baseId){
        try{
          const detail=json(await read(paths.homeworkDetail,{},new URLSearchParams({id:baseId})));
          const markup=detail?.msg??detail?.message;
          if(detail?.result!==undefined&&detail.result!=='success'||typeof markup!=='string')throw invalid();
          ({description,hasMedia}=descriptionFromFragment(markup));
        }catch(error){descriptionError=failure(error,stage);}
      }
      const limited=(description?.length??0)>5000||attachments.length>16||
        [submission,answer,feedback].some(section=>(section?.description.length??0)>1500);
      attachments=attachments.slice(0,16);
      return JSON.stringify({description:description?.slice(0,5000)??null,attachments,
        submission:assignmentSection(attachments,'已提交附件',submission),
        answer:assignmentSection(attachments,'答案附件',answer),
        feedback:assignmentSection(attachments,'批改附件',feedback),
        ...session,descriptionError,attachmentsError,...(hasMedia?{hasMedia:true}:{}),...(limited?{limited:true}:{})});
    }
    if(method==='notifications'){
      const form=new URLSearchParams({aoData:JSON.stringify([
        {name:'wlkcid',value:key},
        {name:'iDisplayStart',value:offset%noticeLimit},
        {name:'iDisplayLength',value:Math.min(noticePageSize,noticeLimit-offset%noticeLimit)}
      ])});
      const result=json(await read(paths.notificationLists[offset>=noticeLimit?'expired':'active'],{},form));
      if(result?.result!=='success'&&result?.message!=='success')throw invalid();
      return JSON.stringify({...notificationPage(result,key,offset,access),...session});
    }
    if(method==='notificationAttachment'){
      const content=await read(paths.notificationPage,{wlkcid:key,id:noticeId});
      return JSON.stringify({attachments:parseNoticeAttachments(content,key,noticeId,access),...session});
    }
    let items,limited=false;
    if(method==='courses'){
      const result=json(await read(paths.courses+key+'/zh'));
      items=list(result?.resultList).map(row=>({
        id:id(row?.wlkcid),title:title(row?.kcm||row?.zywkcm),teacher:text(row?.jsm),pending:pendingCount(row?.wjzys),
        schedule:text(row?.sjddb,320)||undefined,unreadNotifications:pendingCount(row?.xggs),unreadFiles:pendingCount(row?.xkjs)
      }));
    }else if(method==='assignments'){
      const form=new URLSearchParams({aoData:JSON.stringify([{name:'wlkcid',value:key}])});
      const result=json(await read(paths.homework[state],{},form));
      if(result?.result!=='success'&&result?.message!=='success')throw invalid();
      items=contentRows(result).map(row=>({
        id:id(row?.xszyid),baseId:optionalId(row?.zyid),title:title(row?.bt),due:schoolTime(row?.jzsj,row?.jzsjStr)??'',status:state,
        submittedAt:state!=='open'?schoolTime(row?.scsj,row?.scsjStr):undefined,
        gradedAt:state==='graded'?schoolTime(row?.pysj,row?.pysjStr):undefined,
        grade:state==='graded'?grade(row?.cj):undefined,feedback:state==='graded'?shortDescription(row?.pynr,600):undefined
      }));
    }else if(method==='fileCategories'){
      const result=json(await read(paths.fileCategories,{wlkcid:key}));
      if(result?.result!=='success'&&result?.message!=='success')throw invalid();
      items=list(result?.object?.rows).map(row=>({id:id(row?.kjflid),title:title(row?.bt)}));
      if(new Set(items.map(item=>item.id)).size!==items.length)throw invalid();
    }else if(method==='categoryFiles'){
      const result=json(await read(paths.categoryFiles+key+'/'+state));
      if(result?.result!=='success'&&result?.message!=='success')throw invalid();
      items=contentRows(result).map(row=>fileEntry(row,state));
    }else if(method==='files'){
      const size=Math.min(500,offset+41);
      const result=json(await read(paths.files,{wlkcid:key,size:String(size)}));
      if(result?.result!=='success'&&result?.message!=='success')throw invalid();
      items=contentRows(result).map(row=>fileEntry(row));
      limited=size===500&&items.length>=size;
    }else{
      items=list(json(await read(paths.meetings,{id:key}))).map(row=>title(row));
    }
    return JSON.stringify({...paginate(items,offset),...session,...(limited?{limited:true}:{})});
  }catch(error){
    return JSON.stringify(failure(error,stage));
  }
}
