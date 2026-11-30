import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {RecordDialog} from '@omw/ui-kit';
import {submissionPage} from './urls.mjs';
import './assignment-submission.css';

const service='personal.connect-to-thu.submission';
const version='1.0.0';
const job='submit-homework';
const limit=8*1024*1024;
const bodyLimit=45000;
const messages={
  'no-form':'学校当前未提供可用的提交表单。',
  rich:'此作业已有富文本或媒体。请在学堂原页保留原格式并编辑。',
  changed:'学校的提交表单或原提交已变化，请重新读取后核对。',
  pending:'此作业有一笔待核对的提交。',
  'sign-in':'学校会话已失效，请登录后重新核对。',
  'learn-session':'请在学校页面完成学堂登录，再重新核对。',
  denied:'学校未授权访问此提交表单。',
  storage:'无法读取或保存本机提交状态。',
  school:'学校明确拒绝了本次提交，请检查表单限制。',
  deadline:'学校拒绝提交，当前可能已超过允许提交时间。',
  proxy:'当前网络代理不支持插件内上传，请在学堂网页提交。',
  network:'连接学堂中断，请重试读取。',
  busy:'学堂暂时限制了访问，请稍后重试。',
  body:'请检查正文长度或必填要求。',
  file:'请核对学校表单的附件类型、大小或必填要求。',
  empty:'请填写正文或选择附件。',
  unavailable:'当前无法打开插件内提交，请在学堂网页核对。'
};
const fileSize=bytes=>bytes>=1024*1024?`${(bytes/(1024*1024)).toFixed(1)} MiB`:
  bytes>=1024?`${Math.round(bytes/1024)} KiB`:`${bytes} B`;
function resultOf(receipt){
  try{return receipt?.result?JSON.parse(receipt.result):null;}catch{return null;}
}

export default function AssignmentSubmission({services,selection,api,onRefresh,onOpen,disabled,drafts}){
  const {item,course,access}=selection;
  const ids=[course.id,item.id];
  const assignmentKey=JSON.stringify(ids);
  const responseId=useId();
  const attachmentId=useId();
  const draftsForView=drafts?.current;
  const [dialog,setDialog]=useState(null);
  const [attempt,setAttempt]=useState(null);
  const [form,setForm]=useState(null);
  const [body,setBody]=useState('');
  const [file,setFile]=useState(null);
  const [error,setError]=useState('');
  const [choosing,setChoosing]=useState(false);
  const [pointer,setPointer]=useState(false);
  const [closing,setClosing]=useState(false);
  const panel=useRef(null);
  const trigger=useRef(null);
  const focus=useRef(null);
  const text=useRef(null);
  const closeTimer=useRef(null);
  const running=useRef(null);
  const mounted=useRef(false);
  const refreshed=useRef(null);
  const preparation=useRef(0);
  const jobs=api.jobs;
  const available=Boolean(jobs?.submitUpload&&jobs?.chooseUploadFile&&jobs?.receipt);
  const eligible=['open','submitted'].includes(item.status);
  const pending=['sending','unknown'].includes(attempt?.outcome);
  const call=async(method,args)=>JSON.parse(await services.call(service,version,method,args));

  useEffect(()=>{
    mounted.current=true;
    if(available)void call('submissionStatus',ids).then(result=>{
      if(mounted.current&&result.attempt&&!running.current)setAttempt(result.attempt);
    }).catch(()=>{});
    return ()=>{mounted.current=false;preparation.current++;clearTimeout(closeTimer.current);};
  },[assignmentKey,available]);

  function refreshConfirmed(key,submittedAt){
    if(refreshed.current===key)return;
    refreshed.current=key;
    onRefresh(item.status==='graded'?undefined:{status:'submitted',submittedAt});
  }

  useEffect(()=>{
    if(attempt?.outcome!=='sending'||!available)return;
    const key=attempt.key;
    let active=true, timer;
    async function poll(){
      try{
        const receipt=await jobs.receipt(job,key);
        if(!active)return;
        if(!receipt||receipt.status==='running'||receipt.status==='cancel_requested'){
          // A newly confirmed operation may not have reached the job registry yet.
          if(!receipt&&running.current!==key){setAttempt({key,outcome:'unknown',reason:'unconfirmed'});return;}
          timer=setTimeout(poll,900);
          return;
        }
        const result=resultOf(receipt);
        const outcome=receipt.status==='succeeded'&&result?.outcome==='accepted'?'accepted':
          receipt.status==='failed'||receipt.status==='cancelled'?'rejected':'unknown';
        setAttempt({key,outcome,reason:result?.reason,submittedAt:result?.submittedAt});
        running.current=null;
        if(outcome==='accepted'){
          const submittedFile=draftsForView?.get(assignmentKey)?.file;
          if(submittedFile)void jobs.releaseUploadFile(job,submittedFile.id).catch(()=>{});
          draftsForView?.delete(assignmentKey);
          setFile(null);
          refreshConfirmed(key,result?.submittedAt);
        }
      }catch{
        if(active)timer=setTimeout(poll,1500);
      }
    }
    void poll();
    return ()=>{active=false;clearTimeout(timer);};
  },[attempt?.key,attempt?.outcome,available]);

  const dialogOpen=Boolean(dialog);
  useLayoutEffect(()=>{
    if(!dialogOpen)return;
    const container=panel.current?.closest('.thu-campus');
    const overlay=panel.current?.closest('dialog');
    if(!container||!overlay)return;
    function resize(){overlay.style.setProperty('--thu-upload-height',`${Math.max(180,container.clientHeight-32)}px`);}
    const observer=new ResizeObserver(resize);
    observer.observe(container);
    resize();
    return ()=>observer.disconnect();
  },[dialogOpen]);
  useEffect(()=>{
    if(dialog==='editor')text.current?.focus({preventScroll:true});
    if(dialog==='review'||dialog==='result'||dialog==='blocked')focus.current?.focus({preventScroll:true});
  },[dialog,attempt?.outcome]);

  function saveDraft(nextBody,nextFile){
    if(form)draftsForView?.set(assignmentKey,{revision:form.revision,body:nextBody,file:nextFile});
  }
  function close(event){
    if(choosing)return;
    const finish=()=>{
      setDialog(null);
      setClosing(false);
      requestAnimationFrame(()=>{if(trigger.current?.isConnected)trigger.current.focus({preventScroll:true});});
    };
    if(closing)return;
    preparation.current++;
    if(event?.detail>0&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      setClosing(true);
      closeTimer.current=setTimeout(finish,160);
    }else finish();
  }
  async function prepare(){
    const id=++preparation.current;
    const isCurrent=()=>mounted.current&&preparation.current===id;
    setDialog('loading');setError('');
    try{
      const review=await call('submissionForm',[...ids,item.status]);
      if(!isCurrent())return;
      if(!review.revision){
        const reason=review.error??review.unavailable??'unavailable';
        if(reason==='pending'){
          const result=await call('submissionStatus',ids);
          if(!isCurrent())return;
          if(result.attempt){setAttempt(result.attempt);setDialog('result');return;}
        }
        setError(reason);setDialog('blocked');return;
      }
      const draft=draftsForView?.get(assignmentKey);
      setForm(review);setBody(draft?.body??review.body);setFile(draft?.file??null);
      setDialog('editor');
    }catch{
      if(!isCurrent())return;
      setError('network');setDialog('blocked');
    }
  }
  function open(event){
    trigger.current=event.currentTarget;
    setPointer(event.detail>0);
    if(pending||!eligible){setDialog('result');return;}
    void prepare();
  }
  async function choose(){
    setChoosing(true);setError('');
    try{
      const selected=await jobs.chooseUploadFile(job);
      if(!selected)return;
      if(!mounted.current){void jobs.releaseUploadFile(job,selected.id).catch(()=>{});return;}
      setFile(selected);saveDraft(body,selected);
    }catch{
      if(mounted.current)setError('selection');
    }finally{if(mounted.current)setChoosing(false);}
  }
  function remove(){
    if(file)void jobs.releaseUploadFile(job,file.id).catch(()=>{});
    setFile(null);saveDraft(body,null);setError('');
  }
  function review(){
    let issue='';
    const byteLength=new TextEncoder().encode(body).length;
    if(form.needsBody&&!body.trim()||form.maxCharacters&&body.length>form.maxCharacters||byteLength>bodyLimit)issue='body';
    if(form.needsFile&&!file&&!form.previousAttachment||file&&file.size>Math.min(limit,form.maxBytes??limit))issue='file';
    const extensions=form.accept.filter(token=>token.startsWith('.'));
    if(file&&extensions.length&&extensions.length===form.accept.length&&!extensions.some(ext=>file.name.toLowerCase().endsWith(ext)))issue='file';
    if(!body.trim()&&!file&&!form.previousAttachment)issue='empty';
    setError(issue);
    if(!issue)setDialog('review');
  }
  async function send(){
    if(running.current||dialog!=='review'||closing)return;
    const key=crypto.randomUUID();
    running.current=key;
    setAttempt({key,outcome:'sending'});setDialog('result');setError('');
    try{
      const receipt=await jobs.submitUpload(job,key,[...ids,item.status,form.revision,key,body],file?.id);
      if(!mounted.current)return;
      if(!receipt)throw Error('未收到任务回执');

    }catch{
      if(!mounted.current)return;
      try{
        const receipt=await jobs.receipt(job,key);
        if(!mounted.current)return;
        if(!receipt){running.current=null;setAttempt({key,outcome:'rejected',reason:'selection'});}
      }catch{
        if(mounted.current){running.current=null;setAttempt({key,outcome:'unknown',reason:'unconfirmed'});}
      }
    }
  }
  async function reconcile(){
    if(choosing)return;
    setChoosing(true);setError('');
    try{
      const result=await call('reconcileHomework',ids);
      if(!mounted.current)return;
      if(result.attempt){
        setAttempt({...result.attempt,readback:true});
        if(result.attempt.outcome==='accepted'){
          const submittedFile=draftsForView?.get(assignmentKey)?.file;
          if(submittedFile)void jobs.releaseUploadFile(job,submittedFile.id).catch(()=>{});
          draftsForView?.delete(assignmentKey);
          setFile(null);
          refreshConfirmed(result.attempt.key,result.attempt.submittedAt);
        }
      }else setError(result.error??'unconfirmed');
    }catch{if(mounted.current)setError('network');}
    finally{if(mounted.current)setChoosing(false);}
  }

  if(!available||!eligible&&!attempt)return null;
  const inResult=dialog==='result';
  const heading=inResult?({sending:'正在提交',unknown:'提交结果未知',accepted:'学校已确认提交',rejected:'提交未完成'}[attempt?.outcome]??'提交状态'):
    dialog==='review'?'核对提交':item.status==='submitted'?'修改提交':'提交作业';
  const canContinue=inResult&&attempt?.outcome==='rejected';
  const original=()=>{close();onOpen(submissionPage(course.id,item.id,form?.access??access));};

  return <>
    <button type="button" className="thu-primary" aria-haspopup="dialog" disabled={disabled} onClick={open}>
      {pending||!eligible?'查看提交状态':item.status==='submitted'?'修改提交':'提交作业'}
    </button>
    {dialog&&<RecordDialog title={heading} onCancel={close}>
      <div ref={panel} className="thu-upload-panel" data-pointer={pointer||undefined} data-closing={closing||undefined}
        onKeyDown={event=>{if(event.key==='Escape'||event.key==='Enter'&&event.nativeEvent.isComposing)event.stopPropagation();}}>
        <div className="thu-upload-body">
          <div className="thu-upload-context">
            <strong>{item.title}</strong>
            <p>{course.title}{item.due&&` · 截止 ${item.due}（北京时间）`}</p>
          </div>
          {dialog==='loading'&&<p role="status">正在检查学校提交表单…</p>}
          {dialog==='blocked'&&<p ref={focus} tabIndex={-1} role="alert">{messages[error]??messages.unavailable}</p>}
          {dialog==='editor'&&<>
            <div className="thu-upload-field">
              <label className="thu-upload-label" htmlFor={responseId}>作业正文</label>
              <textarea ref={text} id={responseId} value={body} rows={6} spellCheck={false} aria-required={form.needsBody}
                placeholder="填写作答或提交说明…"
                onChange={event=>{setBody(event.target.value);saveDraft(event.target.value,file);setError('');}}/>
            </div>
            {form.fileAvailable&&<section className="thu-upload-field" aria-labelledby={attachmentId}>
              <h3 className="thu-upload-label" id={attachmentId}>作业附件</h3>
              {file?<div className="thu-upload-file thu-upload-file-selected">
                <span className="thu-upload-filename"><strong>{file.name}</strong><span>{fileSize(file.size)}</span></span>
                <button type="button" className="thu-link" onClick={remove}>移除新附件</button>
              </div>:<div className="thu-upload-file">
                <button type="button" className="thu-outline" onClick={choose} disabled={choosing}>选择附件</button>
                <span className="thu-upload-filename">{form.previousAttachment?`保留学堂附件 ${form.previousAttachment}`:'未选择附件'}</span>
              </div>}
              <p className="thu-hint">单文件，上限 {fileSize(Math.min(form.maxBytes??limit,limit))}{form.accept.length?` · ${form.accept.join('、')}`:''}</p>
            </section>}
            {!form.fileAvailable&&form.previousAttachment&&!file&&<p className="thu-hint">保留学堂附件 {form.previousAttachment}</p>}
            {draftsForView?.has(assignmentKey)&&<p className="thu-hint thu-upload-draft">正文草稿保留到此窗格关闭。{file&&' 附件暂存 30 分钟。'}</p>}
          </>}
          {dialog==='review'&&<>
            <p ref={focus} tabIndex={-1}>{item.status==='submitted'?'本次提交将覆盖原正文。':'请核对下列内容，确认后将发送到网络学堂。'}</p>
            <div className="thu-upload-field">
              <h3 className="thu-upload-label">本次正文</h3>
              <div className="thu-upload-preview">{body||'无正文'}</div>
            </div>
            <p className="thu-upload-review-file">{file?`${file.name} · ${fileSize(file.size)}`:form.previousAttachment?`保留附件 ${form.previousAttachment}`:'无附件'}</p>
            {item.status==='submitted'&&file&&form.previousAttachment&&<p className="thu-hint">新附件将替换原附件。</p>}
          </>}
          {inResult&&<div className="thu-upload-status" data-outcome={attempt?.outcome} ref={focus} tabIndex={-1} role="status">
            {attempt?.outcome==='sending'&&<p>等待学校响应和提交记录。关闭窗口后可继续查看任务。</p>}
            {attempt?.outcome==='unknown'&&<p>学校可能已经收到。请先核对提交记录。</p>}
            {attempt?.outcome==='accepted'&&<><p>{attempt.submittedAt?`提交于 ${attempt.submittedAt}（北京时间）`:'已找到对应的学校提交记录。'}</p>
              {(attempt.readback||attempt.reason==='reconciled')&&<p className="thu-hint">已按学校记录核对。任务中心保留发出时的回执。</p>}</>}
            {attempt?.outcome==='rejected'&&<p>{attempt.reason==='selection'?'任务未启动，请检查附件后重新核对。':messages[attempt.reason]??messages.unavailable}</p>}
          </div>}
          {error&&dialog!=='blocked'&&<p className="thu-upload-error" role="alert">{error==='selection'?'无法使用所选附件，请重新选择。':
            error==='unconfirmed'?'暂时未能确认学校记录。':messages[error]??messages.unavailable}</p>}
        </div>
        <div className="thu-upload-actions" role="group" aria-label="提交操作">
          {dialog==='editor'&&<>
            <button type="button" className="thu-outline" onClick={close} disabled={choosing||closing}>返回详情</button>
            <button type="button" className="thu-primary" onClick={review} disabled={choosing||closing}>核对提交</button>
          </>}
          {dialog==='review'&&<>
            <button type="button" className="thu-outline" onClick={()=>setDialog('editor')} disabled={closing}>继续编辑</button>
            <button type="button" className="thu-primary" onClick={send} disabled={closing}>确认提交</button>
          </>}
          {dialog==='blocked'&&<>
            <button type="button" className="thu-outline" onClick={original} disabled={closing}>在学堂原页继续</button>
            {!['no-form','rich','denied'].includes(error)&&<button type="button" className="thu-primary" onClick={prepare} disabled={closing}>重新检查</button>}
          </>}
          {inResult&&<>
            <button type="button" className="thu-outline" onClick={close} disabled={choosing||closing}>{attempt?.outcome==='accepted'?'查看我的提交':'关闭'}</button>
            {attempt?.outcome==='unknown'&&<button type="button" className="thu-primary" disabled={choosing||closing} onClick={reconcile}>核对学校记录</button>}
            {canContinue&&['proxy','denied','no-form','rich'].includes(attempt.reason)&&<button type="button" className="thu-link" onClick={original} disabled={closing}>在学堂原页继续</button>}
            {canContinue&&<button type="button" className="thu-primary" onClick={prepare} disabled={closing}>重新核对</button>}
          </>}
        </div>
      </div>
    </RecordDialog>}
  </>;
}
