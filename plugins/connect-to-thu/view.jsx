import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {RecordDialog} from '@omw/ui-kit';
import AssignmentSubmission from './assignment-submission.jsx';
import {CampusIcon} from './campus-icons.jsx';
import {learnLogin,service,version,vpn,wrapped} from './urls.mjs';
import {read,readPages,useCourseReads,useData} from './campus-data.mjs';
import {CourseList,CourseResults,Details,FilterBar,Notice,authError,errorMessage,sections} from './read-views.jsx';
import './view.css';
import './view-chrome.css';

const changes=new EventTarget();
const noCourses=[];
const listHeadings={courses:'本学期课程',assignments:'全部作业',files:'课程资料',notifications:'课程通知',meetings:'上课安排'};
const initialFilters={query:'',course:'',status:'open',category:'',unread:false,saved:false};
const termTypes={'1':'秋季','2':'春季','3':'夏季'};
function termLabel(term){
  const [start,end,period]=term.split('-');
  return termTypes[period]?start+'–'+end+' '+termTypes[period]:term;
}

function ConnectionDialog({connected,busy,error,message,exiting,onClose,onOpen,onClear,onRefresh}){
  const [confirm,setConfirm]=useState(false);
  const clear=useRef(null);
  const confirmCancel=useRef(null);
  useEffect(()=>{if(confirm)confirmCancel.current?.focus();},[confirm]);
  function cancel(){
    if(!confirm){onClose();return;}
    setConfirm(false);
    requestAnimationFrame(()=>clear.current?.focus({preventScroll:true}));
  }
  return <RecordDialog title="连接与同步" onCancel={cancel}>
    <div className="thu-connection" data-exiting={exiting?true:undefined}>
      {confirm?<>
        <p>清除此设备的清华登录记录并关闭校园网页？</p>
        <div className="thu-dialog-actions">
          <button className="thu-outline" ref={confirmCancel} onClick={cancel} disabled={busy}>保留登录</button>
          <button className="thu-danger" onClick={onClear} disabled={busy}>清除本机登录</button>
        </div>
      </>:<>
        <section>
          <h3>{connected&&!error?'学堂已连接':error&&authError(error)?'需要重新登录':'学堂连接'}</h3>
          {error&&<p className="thu-hint">{errorMessage(error)}</p>}
          <div className="thu-dialog-actions">
            <button className={connected?'thu-outline':'thu-primary'} disabled={busy}
              onClick={()=>onOpen(vpn,'完成 WebVPN 登录后，打开学堂网页。')}>登录 WebVPN</button>
            <button className="thu-outline" disabled={busy}
              onClick={()=>onOpen(wrapped(learnLogin),'学堂网页打开后，可返回此处刷新。')}>打开学堂网页</button>
            {!connected&&<button className="thu-link" disabled={busy} onClick={onRefresh}>重新检查连接</button>}
          </div>
        </section>
        <section>
          <h3>同步</h3>
          <p className="thu-hint">同步尚未接通。仍可在此查看课表和作业。</p>
        </section>
        <button className="thu-link" ref={clear} disabled={busy} onClick={()=>setConfirm(true)}>清除本机登录…</button>
      </>}
      {message&&<Notice danger={message.error}>{message.text}</Notice>}
    </div>
  </RecordDialog>;
}

function useFavorites(services,courses,enabled,revision){
  const [state,record]=useState(null);
  const key=JSON.stringify(courses.map(course=>course.id));
  const [attempt,reload]=useState(0);
  const caller=useRef(services);
  caller.current=services;
  useEffect(()=>{
    if(!enabled)return;
    let alive=true;
    const ids=JSON.parse(key);
    async function load(){
      const saved=[];
      for(let start=0;start<ids.length&&alive;start+=255){
        const data=await readPages(caller.current,'fileFavorites',ids.slice(start,start+255),()=>alive,true);
        if(!alive||!data)return;
        if(data.error){record({key,attempt,revision,error:data.error});return;}
        saved.push(...data.items);
      }
      if(alive)record({key,attempt,revision,values:new Set(saved)});
    }
    function refresh(){reload(value=>value+1);}
    changes.addEventListener('favorites',refresh);
    void load();
    return ()=>{alive=false;changes.removeEventListener('favorites',refresh);};
  },[key,enabled,attempt,revision]);
  const latest=state?.key===key?state:null;
  return {
    values:latest?.values??new Set(),
    loading:enabled&&(!latest||latest.attempt!==attempt||latest.revision!==revision),
    error:latest?.error,
    refresh:()=>reload(value=>value+1)
  };
}

function SemesterView({term,data,loading,termError,emptyTerms,paused,revision,api,header,onRefresh,onConnect,onOpen,notify,disabled,drafts}){
  const [kind,setKind]=useState('courses');
  const [selected,setSelected]=useState(null);
  const [parent,setParent]=useState(null);
  const [filtersByView,setFilters]=useState({});
  const [favoriteBusy,setFavoriteBusy]=useState(false);
  const [categoryAttempt,retryCategory]=useState(0);
  const rowRef=useRef(null);
  const collection=useRef(null);
  const collectionTitle=useRef(null);
  const pendingFocus=useRef(null);
  const courses=data?.items??noCourses;
  const pendingCount=!loading&&!data?.error&&!data?.limited&&data?.items&&
    courses.every(course=>Number.isSafeInteger(course.pending)&&course.pending>=0)?
    courses.reduce((total,course)=>total+course.pending,0):null;
  const filters=filtersByView[kind]??initialFilters;
  const scoped=filters.course?courses.filter(course=>course.id===filters.course):courses;
  const reads=useCourseReads(api.services,kind==='courses'?noCourses:scoped,kind,filters.status,revision);
  const categoryId=kind==='files'&&filters.course&&filters.category.startsWith('category:')?filters.category.slice(9):'';
  const selectedCategory=useData(api.services,categoryId?'categoryFiles':null,[filters.course,categoryId],
    `${revision}/${categoryAttempt}`,true);
  const categoryRead=categoryId?{...selectedCategory,retry:()=>retryCategory(value=>value+1)}:null;
  const favorites=useFavorites(api.services,courses,kind==='files'||selected?.kind==='files',revision);
  const enrollment=useRef(noCourses);
  enrollment.current=courses;
  useEffect(()=>{
    if(!api.services?.watch)return;
    return api.services.watch(service,version,()=>{
      if(enrollment.current.length)changes.dispatchEvent(new Event('favorites'));
    });
  },[api.services]);

  function changeFilters(patch,forKind=kind){
    if(selected&&forKind===kind&&(patch.course&&patch.course!==selected.course.id||
      patch.status&&patch.status!==selected.item?.status)){
      rowRef.current=null;
      setSelected(null);
    }
    setFilters(previous=>({...previous,[forKind]:{...(previous[forKind]??initialFilters),...patch}}));
  }
  function clearFilters(){
    changeFilters({query:'',course:'',category:'',unread:false,saved:false});
  }
  useLayoutEffect(()=>{
    if(selected||!pendingFocus.current)return;
    const {target,scroll,courseId}=pendingFocus.current;
    pendingFocus.current=null;
    if(collection.current&&scroll!==undefined)collection.current.scrollTop=scroll;
    const replacement=courseId&&[...collection.current?.querySelectorAll('[data-course-id]')??[]]
      .find(node=>node.dataset.courseId===courseId);
    const row=target?.isConnected&&target.getClientRects().length?target:replacement;
    (row||collectionTitle.current)?.focus({preventScroll:true});
  },[selected,kind]);

  function focusCollection(target,scroll,courseId){pendingFocus.current={target,scroll,courseId};}
  function select(selection,row){
    rowRef.current={node:row,scroll:collection.current?.scrollTop??0};
    setSelected(selection);
  }
  function selectCourseItem(selection,row){
    if(selected?.kind!=='courses')return;
    setParent({...selected,focusTarget:rowRef.current?.node,scroll:rowRef.current?.scroll,summaryChild:true,
      summaryFocus:row.dataset.summaryItem,summaryScroll:row.closest('.thu-detail-body')?.scrollTop});
    setSelected(selection);
  }
  function closeDetails(){
    const previous=rowRef.current;
    rowRef.current=null;
    focusCollection(previous?.node,previous?.scroll,selected?.kind==='courses'?selected.course.id:undefined);
    setSelected(null);
  }
  function navigate(next){
    if(next===kind&&!selected)return;
    setSelected(null);
    setParent(null);
    rowRef.current=null;
    setKind(next);
    if(collection.current)collection.current.scrollTop=0;
  }
  function jump(next,course,trigger){
    const courseOrigin=selected?.kind==='courses'?selected:{kind:'courses',course,access:data?.access};
    setParent({...courseOrigin,focusTarget:rowRef.current?.node??trigger,
      scroll:rowRef.current?.scroll??collection.current?.scrollTop??0});
    changeFilters({course:course.id,query:'',category:'',unread:false,saved:false,status:'open'},next);
    rowRef.current=null;
    focusCollection(null,0);
    setKind(next);
    setSelected(null);
  }
  function backToCourse(){
    if(!parent)return;
    rowRef.current={node:parent.focusTarget,scroll:parent.scroll};
    setKind('courses');
    const {kind,course,access,summaryFocus,summaryScroll}=parent;
    setSelected({kind,course,access,summaryFocus,summaryScroll});
    setParent(null);
  }
  async function toggleFavorite(course,file,saved){
    if(favoriteBusy)return;
    setFavoriteBusy(true);
    try{
      const result=await read(api.services,'setFileFavorite',[course,file,String(saved)]);
      if(result?.saved===saved){
        changes.dispatchEvent(new Event('favorites'));
        notify(saved?'已收藏课件。':'已取消收藏。');
      }else notify('无法保存收藏，请重试。',true);
    }finally{setFavoriteBusy(false);}
  }
  function refreshDetail(receipt){
    if(receipt&&['submitted','graded'].includes(receipt.status)&&selected?.kind==='assignments'&&selected.item.status!=='graded'){
      setSelected({...selected,item:{...selected.item,status:receipt.status,
        submittedAt:receipt.submittedAt??selected.item.submittedAt}});
    }
    onRefresh();
  }
  const latestNotification=selected?.kind==='notifications'&&reads.values.get(selected.course.id)?.result?.items?.find(
    item=>item.id===selected.item.id);
  const detail=latestNotification?{...selected,item:latestNotification}:selected;
  const detailKey=selected&&[selected.kind,selected.course.id,selected.item?.recordId??selected.item?.id].join('/');
  const problem=termError??(data?.error?data:null);
  return <>
    <header className="thu-app-header">
      <div className="thu-navigation">
        <div className="thu-brand"><span className="thu-seal" aria-hidden="true">清</span><h2>清华大学</h2></div>
        <nav aria-label="学堂导航">{Object.entries(sections).map(([id,label])=>{
          const count=id==='assignments'?pendingCount:null;
          return <button type="button" key={id} data-thu-view={id} aria-current={kind===id?'page':undefined}
            aria-label={count===null?label:`${label}，${count} 项待交`} onClick={()=>navigate(id)}>
            <CampusIcon kind={id}/><span className="thu-navigation-label">{label}</span>
            {count!==null&&<span className="thu-nav-count" aria-hidden="true">{count}</span>}
          </button>;
        })}</nav>
      </div>
      {header}
    </header>
    <div className={'thu-workspace'+(selected?' thu-has-detail':'')}>
      <section className="thu-collection" ref={collection} aria-label={sections[kind]}>
        <h2 className="thu-list-heading" ref={collectionTitle} tabIndex={-1}>{listHeadings[kind]}</h2>
        {emptyTerms&&<p className="thu-empty">网络学堂暂无可查看的学期。</p>}
        {paused&&<Notice action={event=>onConnect(null,event.currentTarget)} label="连接与同步">本机登录已清除。</Notice>}
        {problem&&<Notice danger action={authError(problem)?event=>onConnect(problem,event.currentTarget):onRefresh}
          label={authError(problem)?'连接与同步':'重试'}>
          {errorMessage(problem,termError?'terms':'courses')}{(problem.stale||data?.items?.length)?' 当前显示之前读取的课程。':''}
        </Notice>}
        {loading&&!problem&&<p className="thu-progress" role="status">{data?.items?'正在刷新…':'正在读取学期和课程…'}</p>}
        {data?.items&&<>
          <FilterBar kind={kind} courses={courses} filters={filters} change={changeFilters} reads={reads}
            favoritesLoading={favorites.loading||!!favorites.error}/>
          {kind==='files'&&favorites.error&&<Notice danger action={favorites.refresh}>无法读取本地收藏。</Notice>}
          {kind==='courses'?<CourseList courses={courses} access={data.access} query={filters.query}
            selection={selected} select={select} jump={jump} clear={clearFilters}/>:
            <CourseResults kind={kind} courses={scoped} reads={reads} filters={filters} favorites={favorites.values}
              selection={selected} select={select} clear={clearFilters} onConnect={onConnect} categoryRead={categoryRead}/>}
        </>}
      </section>
      {detail&&<Details key={detailKey} selection={detail} close={closeDetails} parent={parent} onBackToCourse={backToCourse}
        api={api} term={term&&termLabel(term)} revision={revision} onSelectCourseItem={selectCourseItem} summaryChild={!!parent?.summaryChild} disabled={disabled||favoriteBusy}
        onOpen={onOpen} onRefresh={refreshDetail} jump={jump} onRead={reads.retry}
        favorites={favorites.values} toggleFavorite={favorites.error||favorites.loading?null:toggleFavorite} Submission={AssignmentSubmission} drafts={drafts}/>}
    </div>
  </>;
}

export default function CampusView(api){
  const {webSession,services}=api;
  const [revision,refresh]=useState(0);
  const [paused,setPaused]=useState(false);
  const [term,setTerm]=useState('');
  const [connection,setConnection]=useState(null);
  const [action,setAction]=useState('');
  const [toast,setToast]=useState(null);
  const drafts=useRef(new Map());
  const actionRef=useRef(null);
  const connectButton=useRef(null);
  const pendingFocus=useRef(null);
  const closeTimer=useRef(null);
  const termControl=useRef(null);
  const focusTerm=useRef(false);
  const sequence=useRef(0);
  const terms=useData(services,webSession&&!paused?'terms':null,'',revision);
  const activeTerm=terms.data?.items?.includes(term)?term:terms.data?.items?.[0];
  const semester=useData(services,activeTerm?'courses':null,[activeTerm],revision,true);
  const authenticated=Boolean(activeTerm&&!terms.data?.error&&!semester.data?.error);
  const termError=!webSession?{error:'unsupported'}:terms.data?.error?terms.data:null;

  useEffect(()=>{
    const onClear=()=>{
      setPaused(true);
      setTerm('');
      refresh(value=>value+1);
    };
    changes.addEventListener('clear',onClear);
    return ()=>changes.removeEventListener('clear',onClear);
  },[]);
  useEffect(()=>{
    if(!toast)return;
    const duration=toast.exiting?120:3200;
    const timer=setTimeout(()=>setToast(current=>{
      if(current?.id!==toast.id)return current;
      return current.pointer&&!current.exiting?{...current,exiting:true}:null;
    }),duration);
    return ()=>clearTimeout(timer);
  },[toast]);
  useEffect(()=>()=>clearTimeout(closeTimer.current),[]);

  useLayoutEffect(()=>{
    if(!focusTerm.current)return;
    focusTerm.current=false;
    termControl.current?.focus({preventScroll:true});
  },[activeTerm]);
  useLayoutEffect(()=>{
    if(connection||!pendingFocus.current)return;
    const target=pendingFocus.current;
    pendingFocus.current=null;
    (target.isConnected?target:connectButton.current)?.focus({preventScroll:true});
  },[connection]);

  function notify(text,error=false){
    setToast({text,error,id:++sequence.current,pointer:document.body.dataset.input==='pointer'});
  }
  function closeConnection(){
    if(closeTimer.current)return;
    pendingFocus.current=connection?.trigger??connectButton.current;
    if(document.body.dataset.input!=='pointer'){setConnection(null);return;}
    setConnection(current=>current&&{...current,exiting:true});
    closeTimer.current=setTimeout(()=>{
      closeTimer.current=null;
      setConnection(null);
    },matchMedia('(prefers-reduced-motion: reduce)').matches?120:160);
  }
  function recheck(){
    setPaused(false);
    refresh(value=>value+1);
  }
  async function run(name,work,message){
    if(actionRef.current||!webSession)return;
    actionRef.current=name;
    setAction(name);
    try{
      await work();
      if(message)notify(message);
    }catch{notify(name==='clear'?'无法清除本机登录，请重试。':'无法打开网页，请检查网络后重试。',true);}
    finally{actionRef.current=null;setAction('');}
  }
  const onOpen=(url,message)=>run('open',()=>webSession.open(url),message);
  const openConnection=(result,trigger)=>webSession&&setConnection({reason:result?.error?result:null,trigger});

  const toolbar=<div className="thu-toolbar">
    {activeTerm&&<label className="thu-term">学期<select value={activeTerm} aria-label="学期" ref={termControl} onChange={event=>{
      focusTerm.current=true;
      setTerm(event.target.value);
    }}>
      {terms.data.items.map(item=><option key={item} value={item}>{termLabel(item)}</option>)}
    </select></label>}
    {webSession&&<div className="thu-header-actions">
      <button type="button" className="thu-outline" onClick={recheck} disabled={!!action}>刷新</button>
      <button type="button" className="thu-link" ref={connectButton} aria-haspopup="dialog" onClick={event=>openConnection(null,event.currentTarget)}>连接与同步</button>
    </div>}
  </div>;

  return <div className="thu-campus">
    <SemesterView key={activeTerm??'no-term'} term={activeTerm} data={semester.data}
      loading={terms.loading||semester.loading} termError={termError} emptyTerms={terms.data?.items?.length===0}
      paused={paused} revision={revision} api={api} drafts={drafts}
      header={toolbar} onRefresh={recheck} onConnect={openConnection} onOpen={onOpen} notify={notify} disabled={!!action}/>
    {connection&&<ConnectionDialog connected={authenticated} busy={!!action||connection.exiting}
      message={toast} exiting={connection.exiting}
      error={connection.reason??termError??(semester.data?.error?semester.data:null)}
      onClose={closeConnection} onOpen={onOpen} onRefresh={()=>{closeConnection();recheck();}}
      onClear={()=>run('clear',async()=>{
        await webSession.clear();
        changes.dispatchEvent(new Event('clear'));
        closeConnection();
      })}/>}
    <p className={'thu-toast'+(toast?.error?' thu-toast-error':'')}
      data-visible={toast&&!toast.exiting&&!connection?true:undefined}
      data-motion={toast?.pointer?'pointer':undefined} role="status">{connection?'':toast?.text}</p>
  </div>;
}
