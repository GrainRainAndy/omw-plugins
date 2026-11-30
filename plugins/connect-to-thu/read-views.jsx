import {useEffect,useRef,useState} from 'react';
import {assignmentPage,coursePage,fileDownload,filePage,submissionPage} from './urls.mjs';
import {deadlineOrder,read,useData} from './campus-data.mjs';
import {CampusIcon} from './campus-icons.jsx';

export const sections={
  courses:'课程',assignments:'作业',files:'课件',notifications:'通知',meetings:'课表'
};

export const statuses={open:'待交',submitted:'已交待批',graded:'已批改'};
const sources={home:'学堂首页',terms:'学期',...sections,fileCategories:'课件分类',categoryFiles:'分类课件',assignmentDetail:'作业详情',notificationAttachment:'通知附件'};
const messages={
  'sign-in':'请登录 WebVPN，再打开学堂完成认证。',
  'learn-session':'请在学堂网页完成认证，再刷新。',
  network:'连接学堂超时或中断。',
  busy:'学堂暂时限制了访问，请稍后重试。',
  denied:'学堂拒绝访问，可在网页中检查权限。',
  unsupported:'当前工作台版本无法使用网页会话。'
};
export const authError=result=>['sign-in','learn-session'].includes(result?.error);
export function errorMessage(result,method){
  const source=sources[result?.stage||method]??'学堂数据';
  const status=result?.status?'（HTTP '+result.status+'）':'';
  if(result?.error==='request')return '学堂拒绝了'+source+'请求'+status+'。';
  if(result?.error==='format')return '无法识别学堂返回的'+source+'。';
  return messages[result?.error]??'无法读取'+source+status+'。';
}

export function Notice({children,action,label='重试',danger=false}){
  return <div className={'thu-notice'+(danger?' thu-error':'')}>
    <p role="status">{children}</p>
    {action&&<button type="button" className="thu-link" onClick={action}>{label}</button>}
  </div>;
}

export function DateValue({value,prefix}){
  if(!value)return null;
  return <span className="thu-time">
    {prefix&&prefix+' '}<time dateTime={value.replace(' ','T')} title="北京时间">{value}</time>
  </span>;
}

function matches(query,...values){
  const key=query.trim().toLocaleLowerCase();
  return !key||values.some(value=>value?.toLocaleLowerCase().includes(key));
}
export const favoriteKey=(course,file)=>course+'/'+file;

function Meta({children}){
  return <span className="thu-meta">{children}</span>;
}
function CourseIcon(){
  return <span className="thu-course-icon" aria-hidden="true"><CampusIcon kind="courses"/></span>;
}
function RecordRow({title,meta,tail,icon,onClick,active,kind,courseId,summaryId,marked}){
  return <button type="button" className={'thu-record-row'+(kind?' thu-row-'+kind:'')} aria-expanded={active}
    data-course-id={courseId} data-summary-item={summaryId} onClick={onClick}>
    {kind==='course'&&<CourseIcon/>}
    {icon&&<span className="thu-file-icon" aria-hidden="true">{icon}</span>}
    <span className="thu-record-copy">
      <span className="thu-record-title">
        {marked?.unread&&<span className="thu-marked thu-mark-before">未读</span>}<strong>{title}</strong>
        {marked?.important&&<span className="thu-marked thu-mark-after">重点</span>}
      </span>
      {meta&&<Meta>{meta}</Meta>}
    </span>
    {tail&&<span className="thu-record-tail">{tail}</span>}
    <span className="thu-chevron" aria-hidden="true">›</span>
  </button>;
}

function Empty({label,clear}){
  return <div className="thu-empty"><p>{label}</p>{clear&&<button className="thu-link" onClick={clear}>清除筛选</button>}</div>;
}

function completedFiles(result){
  return Array.isArray(result?.items)&&!result.error&&!result.limited&&result.next==null;
}
export function FilterBar({kind,courses,filters,change,reads,favoritesLoading}){
  const {course,query,status,category,unread,saved}=filters;
  const selected=reads?.values.get(course);
  const categories=selected?.categories?.items??[];
  const files=selected?.result?.items??[];
  const showCategoryCounts=completedFiles(selected?.result)&&!selected?.categories?.error&&
    !reads.pending.has(course)&&files.every(item=>item.categoryId!==undefined);
  const categoryCounts=new Map();
  if(showCategoryCounts){
    for(const item of files)categoryCounts.set(item.categoryId,(categoryCounts.get(item.categoryId)??0)+1);
  }
  const hasUncategorized=files.some(file=>file.categoryId===null);
  const existingCategory=category===''||hasUncategorized&&category==='uncategorized'||
    categories.some(item=>'category:'+item.id===category);
  return <>
    <div className="thu-filter-bar">
      <label className="thu-search">
        <CampusIcon kind="search"/>
        <input type="search" aria-label={'搜索'+sections[kind]} value={query}
          placeholder={kind==='courses'?'搜索课程或教师':'搜索标题或课程'}
          onChange={event=>change({query:event.target.value})}/>
      </label>
      {kind!=='courses'&&<div className="thu-resource-filters">
        <label className="thu-course-filter">课程 <select aria-label="课程" value={course}
          onChange={event=>change({course:event.target.value,category:''})}>
          <option value="">全部课程</option>
          {courses.map(item=><option value={item.id} key={item.id}>{item.title}</option>)}
        </select></label>
        {(kind==='files'||kind==='notifications')&&<div className="thu-filter-toggles">
          <label><input type="checkbox" checked={unread} onChange={event=>change({unread:event.target.checked})}/>仅未读</label>
          {kind==='files'&&<label><input type="checkbox" checked={saved} disabled={favoritesLoading}
            onChange={event=>change({saved:event.target.checked})}/>仅本地收藏</label>}
        </div>}
      </div>}
    </div>
    {kind==='assignments'&&<div role="group" aria-label="作业状态" className="thu-segmented">
      {Object.entries(statuses).map(([id,label])=><button key={id} type="button" aria-pressed={id===status}
        onClick={()=>change({status:id})}>{label}</button>)}
    </div>}
    {kind==='files'&&course&&(!selected?.categories?.error||categories.length>0)&&
      (categories.length>0||hasUncategorized)&&<div className="thu-category-filter" role="group" aria-label="课件分类">
      <button type="button" aria-pressed={!existingCategory||category===''} onClick={()=>change({category:''})}>全部分类</button>
      {categories.map(item=><button type="button" key={item.id} aria-pressed={category==='category:'+item.id}
        aria-label={item.title} onClick={()=>change({category:'category:'+item.id})}>
        {item.title}{showCategoryCounts&&<span className="thu-category-count" aria-hidden="true"> {categoryCounts.get(item.id)??0}</span>}
      </button>)}
      {hasUncategorized&&<button type="button" aria-pressed={category==='uncategorized'}
        onClick={()=>change({category:'uncategorized'})}>未分类</button>}
    </div>}
  </>;
}

function CourseLinks({course,jump,summary=false}){
  const links=summary?[
    ['assignments','全部作业'],['files','分类课件'],['notifications','课程通知']
  ]:[
    ['assignments',Number.isInteger(course.pending)?'待交 '+course.pending:'作业'],
    ['files','课件',course.unreadFiles,'份未读'],
    ['notifications','通知',course.unreadNotifications,'条未读']
  ];
  return <div className={summary?'thu-course-links thu-detail-tabs':'thu-course-links'}>
    {links.map(([kind,label,count,unit])=><button type="button" key={kind} className="thu-link"
      aria-label={course.title+'的'+(summary?label:sections[kind])+
        (count>0?'，'+count+unit:!summary&&kind==='assignments'&&Number.isInteger(course.pending)?'，'+course.pending+'项待交':'')}
      onClick={event=>jump(kind,course,event.currentTarget)}>
      {label}{count>0&&<span className="thu-course-unread" title={count+' '+unit}>{count}</span>}
    </button>)}
  </div>;
}

export function CourseList({courses,access,query,selection,select,jump,clear}){
  const visible=courses.filter(course=>matches(query,course.title,course.teacher));
  if(!visible.length)return <Empty label={query?'没有找到符合条件的课程。':'本学期暂无课程。'} clear={query?clear:undefined}/>;
  return <ul className="thu-records">
    {visible.map(course=><li className="thu-course-record" key={course.id}>
      <RecordRow title={course.title} kind="course" courseId={course.id} meta={<>
        {course.teacher&&<span>{course.teacher}</span>}
        {course.schedule&&<span>{course.schedule}</span>}
      </>} active={selection?.kind==='courses'&&selection.course.id===course.id}
      onClick={event=>select({kind:'courses',course,access},event.currentTarget)}/>
      <CourseLinks course={course} jump={jump}/>
    </li>)}
  </ul>;
}

function BatchStatus({courses,reads,kind,onConnect}){
  const failures=courses.flatMap(course=>{
    const entry=reads.values.get(course.id);
    if(!entry)return [];
    return [{result:entry.result,method:kind},{result:entry.categories,method:'fileCategories'}]
      .filter(({result})=>result?.error).map(row=>({...row,course}));
  });
  const limited=courses.filter(course=>reads.values.get(course.id)?.result?.limited);
  return <>
    {reads.pending.size>0&&<p className="thu-progress" role="status">
      {courses.length===1?'正在读取'+sections[kind]+'…':'正在读取'+sections[kind]+'（'+(courses.length-reads.pending.size)+' / '+courses.length+' 门课程）'}
    </p>}
    {failures.map(({course,method,result})=><Notice key={course.id+'/'+method} danger
      action={authError(result)?event=>onConnect(result,event.currentTarget):reads.pending.has(course.id)?undefined:()=>reads.retry(course.id)}
      label={authError(result)?'连接与同步':'重试'+(method==='fileCategories'?'分类':'')}>
      <strong>{course.title}</strong>　{errorMessage(result,method)}{result.stale?' 当前显示上次读取结果。':''}
    </Notice>)}
    {limited.map(course=><Notice key={course.id}>{course.title}仅显示已读取的{sections[kind]}。</Notice>)}
  </>;
}

function AssignmentList({rows,filters,selection,select}){
  const order=filters.status==='open'?
    (a,b)=>deadlineOrder(a.item,b.item):
    (a,b)=>{
      const field=filters.status==='submitted'?'submittedAt':'gradedAt';
      return (b.item[field]??'').localeCompare(a.item[field]??'')||a.item.title.localeCompare(b.item.title,'zh-CN');
    };
  return <ul className="thu-records">
    {rows.sort(order).map(entry=>{
      const {item,course}=entry;
      const moment=filters.status==='open'?item.due:filters.status==='submitted'?item.submittedAt:item.gradedAt;
      return <li key={course.id+'/'+item.id} className="thu-record">
        <RecordRow title={item.title} meta={!filters.course&&<span>{course.title}</span>}
          tail={<><DateValue value={moment} prefix={filters.status==='open'?'截止':undefined}/>
            {filters.status==='graded'&&item.grade!=null&&item.grade!==''&&<span className="thu-badge">{item.grade}</span>}</>}
          active={selection?.course.id===course.id&&selection.item?.id===item.id}
          onClick={event=>select(entry,event.currentTarget)}/>
      </li>;
    })}
  </ul>;
}

function fileCategory(categoryId,categories,errored){
  if(categoryId===null)return {key:'uncategorized',title:'未分类'};
  const category=categories.find(item=>item.id===categoryId);
  if(category)return {key:'category:'+category.id,title:category.title};
  return {key:'unavailable',title:errored?'分类暂不可用':'分类未知'};
}

function FileList({courses,reads,filters,favorites,selection,select,categoryRead}){
  const groups=[];
  for(const course of courses){
    const entry=reads.values.get(course.id);
    const categories=entry?.categories?.items??[];
    const categoryFiles=categoryRead?.data?.items;
    const hasCategoryFiles=categoryFiles&&(!categoryRead.data.error||categoryFiles.length>0);
    const source=hasCategoryFiles?categoryRead.data:entry?.result;
    const files=source?.items??[];
    const complete=completedFiles(source)&&!categoryRead?.loading&&!categoryRead?.data?.error&&
      (!reads.pending.has(course.id)||hasCategoryFiles);
    const groupsByCategory=new Map();
    const activeCategory=filters.category&&(!entry?.categories?.error||categories.length>0)?
      (filters.category==='uncategorized'?filters.category:
        categories.some(item=>'category:'+item.id===filters.category)?filters.category:''):'';
    const groupFor=(key,title)=>{
      if(!groupsByCategory.has(key))groupsByCategory.set(key,{key:course.id+'/'+key,title,course,access:source?.access,complete,items:[]});
      return groupsByCategory.get(key);
    };
    if(!filters.query.trim()&&!filters.unread&&!filters.saved){
      for(const category of categories){
        const key='category:'+category.id;
        if(!activeCategory||activeCategory===key)groupFor(key,category.title);
      }
    }
    for(const item of files){
      const category=fileCategory(item.categoryId,categories,entry?.categories?.error);
      if(activeCategory&&activeCategory!==category.key||
        filters.unread&&!item.unread||filters.saved&&!favorites.has(favoriteKey(course.id,item.id))||
        !matches(filters.query,item.title,course.title,category.title))continue;
      groupFor(category.key,category.title).items.push({...item,categoryTitle:category.title});
    }
    groups.push(...groupsByCategory.values());
  }
  if(!groups.length)return null;
  return <div className="thu-file-groups">{groups.map(group=><details key={group.key} className="thu-file-group" open>
    <summary><strong>{filters.course?group.title:group.course.title+' / '+group.title}</strong>
      {group.complete&&<span className="thu-meta">{group.items.length} 份</span>}
    </summary>
    {!group.items.length&&<p className="thu-empty thu-group-empty">
      {categoryRead?.loading?'正在读取此分类的课件…':
        group.complete?'此分类暂无课件。':'此分类的课件暂未读全。'}
    </p>}
    {!!group.items.length&&<ul className="thu-records">{group.items.map(item=><li className="thu-record" key={item.recordId??item.id}>
      <RecordRow title={item.title} marked={item} icon={item.format} kind="file"
        meta={item.size||undefined}
        tail={<DateValue value={item.date}/>}
        active={selection?.course.id===group.course.id&&(selection.item?.recordId??selection.item?.id)===(item.recordId??item.id)}
        onClick={event=>select({kind:'files',item,course:group.course,access:group.access},event.currentTarget)}/>
    </li>)}</ul>}
  </details>)}</div>;
}

function NotificationList({rows,filters,selection,select}){
  return <ul className="thu-records">{rows.sort((a,b)=>(b.item.date??'').localeCompare(a.item.date??'')).map(entry=>{
    const {course,item}=entry;
    return <li className="thu-record" key={course.id+'/'+item.id}>
      <RecordRow title={item.title}
        meta={<>
          {!filters.course&&<span>{course.title}</span>}
          {item.author&&<span>{item.author}</span>}
          {item.attachmentTitle&&<span>含附件</span>}
        </>}
        tail={<>{item.unread&&<span className="thu-badge">未读</span>}{item.important&&<span className="thu-badge">重要</span>}
          <DateValue value={item.date}/></>}
        active={selection?.course.id===course.id&&selection.item?.id===item.id}
        onClick={event=>select(entry,event.currentTarget)}/>
    </li>;
  })}</ul>;
}

const days=['一','二','三','四','五','六','日'];
const dayPattern=/^(?:星期|周)([一二三四五六日天])/;
function Schedule({rows}){
  const groups=new Map();
  for(const {course,item} of rows){
    const match=dayPattern.exec(item);
    const day=match?.[1]==='天'?'日':match?.[1]??'';
    if(!groups.has(day))groups.set(day,[]);
    groups.get(day).push({course,time:match?item.slice(match[0].length).trim():item});
  }
  return <>
    <div className="thu-week">{[...days,''].filter(day=>groups.has(day)).map(day=><section key={day} className="thu-day">
      <h3>{day?'星期'+day:'星期未注明'}</h3>
      <ul className="thu-records">{groups.get(day).map(({course,time},index)=><li key={course.id+'/'+index}>
        <strong>{course.title}</strong>
        <Meta>{time&&<span>{time}</span>}{course.teacher&&<span>{course.teacher}</span>}</Meta>
      </li>)}</ul>
    </section>)}</div>
    <p className="thu-hint">调课安排以课程通知为准。</p>
  </>;
}

export function CourseResults({kind,courses,reads,filters,favorites,selection,select,clear,onConnect,categoryRead}){
  const rows=kind==='files'?[]:courses.flatMap(course=>{
    const data=reads.values.get(course.id)?.result;
    return (data?.items??[]).filter(item=>kind==='meetings'?
      matches(filters.query,course.title,course.teacher,item):
      matches(filters.query,course.title,item.title)&&(!filters.unread||item.unread))
      .map(item=>({kind,course,item,access:data.access}));
  });
  let list;
  if(kind==='files')list=FileList({courses,reads,filters,favorites,selection,select,categoryRead});
  else if(rows.length&&kind==='assignments')list=<AssignmentList rows={rows} filters={filters} selection={selection} select={select}/>;
  else if(rows.length&&kind==='notifications')list=<NotificationList rows={rows} filters={filters} selection={selection} select={select}/>;
  else if(rows.length&&kind==='meetings')list=<Schedule rows={rows}/>;
  const filtered=Boolean(filters.query.trim()||filters.unread||filters.saved||filters.category);
  const failed=courses.some(course=>reads.values.get(course.id)?.result?.error);
  const empty=kind==='assignments'?'暂无'+statuses[filters.status]+'作业。':kind==='meetings'?'暂无上课安排。':'暂无'+sections[kind]+'。';
  return <>
    <BatchStatus courses={courses} reads={reads} kind={kind} onConnect={onConnect}/>
    {categoryRead?.data?.error&&<Notice danger action={authError(categoryRead.data)?
      event=>onConnect(categoryRead.data,event.currentTarget):categoryRead.retry}
      label={authError(categoryRead.data)?'连接与同步':'重试分类课件'}>
      {errorMessage(categoryRead.data,'categoryFiles')}
    </Notice>}
    {list}
    {!list&&!reads.pending.size&&!failed&&!categoryRead?.loading&&!categoryRead?.data?.error&&<Empty label={filtered?'没有找到符合条件的'+sections[kind]+'。':empty}
      clear={filtered?clear:undefined}/>}
  </>;
}

function DetailSection({title,children}){
  return <section className="thu-detail-section"><h3>{title}</h3>{children}</section>;
}

function attachmentFormat(title){
  return /\.([A-Za-z0-9]{1,5})$/.exec(title)?.[1].toUpperCase();
}

function AttachmentList({files,onOpen,disabled}){
  if(!files?.length)return null;
  return <ul className="thu-records">{files.map(file=><li key={file.url} className="thu-record">
    <button type="button" className="thu-attachment-row" aria-label={'下载附件 '+file.title} disabled={disabled}
      onClick={()=>onOpen(file.url)}>
      {attachmentFormat(file.title)&&<span className="thu-file-icon" aria-hidden="true">{attachmentFormat(file.title)}</span>}
      <strong>{file.title}</strong><span className="thu-link" aria-hidden="true">下载</span>
    </button>
  </li>)}</ul>;
}

function DetailBody({description,hasMedia,limited}){
  return <>
    {description&&<p className="thu-description">{description}</p>}
    {hasMedia&&<p className="thu-hint">媒体内容可在学堂原页查看。</p>}
    {limited&&<p className="thu-hint">其余内容可在学堂原页查看。</p>}
  </>;
}

function SummaryState({records,method,retry,children}){
  const loading=records.some(record=>record.loading);
  const failed=records.find(record=>record.data?.error);
  const hasItems=records.some(record=>record.data?.items?.length);
  return <>
    {loading&&!hasItems&&<p className="thu-progress" role="status">正在读取{sections[method]}…</p>}
    {failed&&<Notice danger action={retry}>{errorMessage(failed.data,method)}{hasItems?' 已保留可用结果。':''}</Notice>}
    {hasItems?children:!loading&&!failed&&<p className="thu-hint">暂无{sections[method]}。</p>}
  </>;
}

function MeetingSummary({value}){
  const day=dayPattern.exec(value)?.[0];
  const schedule=day?value.slice(day.length).trim():value;
  const split=/^([0-9]{1,2}[:：][0-9]{2}\s*[-–—~至]\s*[0-9]{1,2}[:：][0-9]{2})\s+(.+)$/.exec(schedule);
  return <li>
    {day&&<span className="thu-meeting-day">{day}</span>}
    <div className="thu-meeting-time">
      <strong>{split?.[1]??schedule??value}</strong>
      {split&&<span>{split[2]}</span>}
    </div>
  </li>;
}

function CourseDetail({selection,course,access,api,revision,term,jump,onOpen,disabled,onSelectCourseItem}){
  const [meetingAttempt,retryMeetings]=useState(0);
  const [assignmentAttempt,retryAssignments]=useState(0);
  const [fileAttempt,retryFiles]=useState(0);
  const summaryRef=useRef(null);
  const restored=useRef(false);
  const meetings=useData(api.services,'meetings',[course.id,'0'],`${revision}/${meetingAttempt}`);
  const open=useData(api.services,'assignments',[course.id,'open','0'],`${revision}/${assignmentAttempt}`);
  const submitted=useData(api.services,'assignments',[course.id,'submitted','0'],`${revision}/${assignmentAttempt}`);
  const graded=useData(api.services,'assignments',[course.id,'graded','0'],`${revision}/${assignmentAttempt}`);
  const files=useData(api.services,'files',[course.id,'0'],`${revision}/${fileAttempt}`);
  const assignments=[open,submitted,graded];
  const assignmentRows=new Map();
  for(const {data} of assignments){
    for(const item of data?.items??[]){
      if(!assignmentRows.has(item.id))assignmentRows.set(item.id,{item,access:data.access});
    }
  }
  const fileRows=files.data?.items?.slice(0,4)??[];

  useEffect(()=>{
    if(restored.current||!selection.summaryFocus)return;
    const target=Array.from(summaryRef.current?.querySelectorAll('[data-summary-item]')??[])
      .find(node=>node.dataset.summaryItem===selection.summaryFocus);
    if(!target)return;
    restored.current=true;
    if(selection.summaryScroll!=null)summaryRef.current.closest('.thu-detail-body').scrollTop=selection.summaryScroll;
    target.focus({preventScroll:true});
  },[selection.summaryFocus,selection.summaryScroll,open.data,submitted.data,graded.data,files.data]);

  return <>
    <CourseLinks course={course} jump={jump} summary/>
    <p className="thu-detail-subtitle">{[course.teacher,term].filter(Boolean).join(' · ')}</p>
    <div className="thu-course-summary" ref={summaryRef}>
      <DetailSection title="上课安排">
        <SummaryState records={[meetings]} method="meetings" retry={()=>retryMeetings(value=>value+1)}>
          <ul className="thu-records thu-meeting-summary">{meetings.data?.items?.slice(0,4).map((value,index)=>
            <MeetingSummary key={index} value={value}/>)}</ul>
        </SummaryState>
      </DetailSection>
      <DetailSection title="作业">
        <SummaryState records={assignments} method="assignments" retry={()=>retryAssignments(value=>value+1)}>
          <ul className="thu-records">{[...assignmentRows.values()].slice(0,4).map(({item,access:itemAccess})=><li className="thu-record" key={item.id}>
            <RecordRow title={item.title} summaryId={'assignments/'+item.id} kind="assignment"
              meta={<DateValue value={item.due} prefix="截止"/>}
              tail={item.status&&<span className={'thu-badge'+(item.status==='open'?' thu-badge-due':'')}>{statuses[item.status]}</span>}
              onClick={event=>onSelectCourseItem({kind:'assignments',course,item,access:itemAccess},event.currentTarget)}/>
          </li>)}</ul>
        </SummaryState>
      </DetailSection>
      <DetailSection title="课件">
        <SummaryState records={[files]} method="files" retry={()=>retryFiles(value=>value+1)}>
          <ul className="thu-records">{fileRows.map(item=><li className="thu-record" key={item.recordId??item.id}>
            <RecordRow title={item.title} marked={item} summaryId={'files/'+(item.recordId??item.id)} kind="file"
              icon={item.format} meta={item.size||undefined} tail={<DateValue value={item.date}/>}
              onClick={event=>onSelectCourseItem({kind:'files',course,item,access:files.data.access},event.currentTarget)}/>
          </li>)}</ul>
        </SummaryState>
      </DetailSection>
    </div>
    <div className="thu-detail-actions">
      <button type="button" className="thu-link" onClick={()=>onOpen(coursePage(course.id,access))} disabled={disabled}>在学堂打开课程 <span aria-hidden="true">↗</span></button>
    </div>
  </>;
}

export function AssignmentDetail({selection,api,revision,onOpen,disabled,onRefresh,Submission,drafts}){
  const {course,item}=selection;
  const [attempt,retry]=useState(0);
  const {data:detail,loading}=useData(api.services,'assignmentDetail',[course.id,item.id,item.baseId??''],`${revision}/${attempt}`);
  const access=detail?.description!==undefined?detail.access:selection.access;
  const teacherFiles=detail?.attachments?.filter(file=>!file.group)??[];
  const submission=detail?.submission??{};
  const answer=detail?.answer??{};
  const feedback=detail?.feedback??{};
  function refresh(receipt){
    retry(value=>value+1);
    onRefresh(receipt);
  }
  return <>
    <div className="thu-detail-meta thu-assignment-meta">
      <span className={'thu-badge'+(item.status==='open'?' thu-badge-due':'')}>{statuses[item.status]}</span>
      <DateValue value={item.due} prefix="截止"/>
    </div>
    {loading&&!detail&&<p className="thu-progress" role="status">正在读取作业详情…</p>}
    {detail?.error&&<Notice danger action={()=>retry(value=>value+1)}>{errorMessage(detail,'assignmentDetail')}</Notice>}
    {detail&&!detail.error&&<>
      {(detail.description||detail.hasMedia||detail.descriptionError)&&<DetailSection title="作业说明">
        <DetailBody description={detail.description} hasMedia={detail.hasMedia} limited={detail.limited}/>
        {detail.descriptionError&&<Notice danger action={()=>retry(value=>value+1)}>{errorMessage(detail.descriptionError,'assignmentDetail')}</Notice>}
      </DetailSection>}
      {(teacherFiles.length>0||detail.attachmentsError)&&<DetailSection title="作业附件">
        <AttachmentList files={teacherFiles} onOpen={onOpen} disabled={disabled}/>
        {detail.attachmentsError&&<Notice danger action={()=>retry(value=>value+1)}>{errorMessage(detail.attachmentsError,'assignmentDetail')}</Notice>}
      </DetailSection>}
      {(submission.description||submission.hasMedia||submission.attachments?.length||item.submittedAt)&&<DetailSection title="我的提交">
        <p className="thu-hint"><DateValue value={item.submittedAt} prefix="提交于"/></p>
        <DetailBody {...submission}/>
        <AttachmentList files={submission.attachments} onOpen={onOpen} disabled={disabled}/>
      </DetailSection>}
      {(answer.description||answer.hasMedia||answer.attachments?.length>0)&&<DetailSection title="参考答案">
        <DetailBody {...answer}/>
        <AttachmentList files={answer.attachments} onOpen={onOpen} disabled={disabled}/>
      </DetailSection>}
      {(feedback.description||feedback.hasMedia||feedback.attachments?.length>0||item.gradedAt||item.feedback||
        item.grade!==undefined&&item.grade!=='')&&<DetailSection title="批改反馈">
        <p className="thu-detail-meta">{item.grade!=null&&item.grade!==''&&<strong>{item.grade}</strong>}
          <DateValue value={item.gradedAt} prefix="批改于"/></p>
        <DetailBody description={feedback.description||item.feedback} hasMedia={feedback.hasMedia}/>
        <AttachmentList files={feedback.attachments} onOpen={onOpen} disabled={disabled}/>
      </DetailSection>}
    </>}
    <div className="thu-detail-actions">
      {Submission&&<Submission services={api.services} selection={{...selection,access}} detail={detail} api={api}
        onRefresh={refresh} onOpen={onOpen} disabled={disabled} drafts={drafts}/>}
      {item.status==='open'&&!api.jobs?.submitUpload&&<button type="button" className="thu-outline" disabled={disabled}
        onClick={()=>onOpen(submissionPage(course.id,item.id,access))}>打开学堂提交页</button>}
      <button type="button" className="thu-link" disabled={disabled}
        onClick={()=>onOpen(assignmentPage(course.id,item.id,access))}>在学堂查看原页 <span aria-hidden="true">↗</span></button>
    </div>
  </>;
}

function FileDetail({selection,onOpen,disabled,favorites,toggleFavorite}){
  const {course,item,access}=selection;
  const marked=favorites.has(favoriteKey(course.id,item.id));
  return <>
    <div className="thu-detail-meta">
      {item.categoryTitle&&<span>{item.categoryTitle}</span>}
      {item.format&&<span>{item.format}</span>}
      {item.size&&<span>{item.size}</span>}
      <DateValue value={item.date}/>
      {item.unread&&<span className="thu-badge">未读</span>}
      {item.important&&<span className="thu-badge">重点</span>}
    </div>
    {item.description&&<DetailSection title="说明"><DetailBody description={item.description}/></DetailSection>}
    {item.id&&<div className="thu-detail-actions">
      <button type="button" className="thu-primary" onClick={()=>onOpen(filePage(item.id,access))} disabled={disabled}>预览课件</button>
      <button type="button" className="thu-outline" onClick={()=>onOpen(fileDownload(item.id,access))} disabled={disabled}>下载课件</button>
      {toggleFavorite&&<button type="button" className="thu-outline" aria-pressed={marked}
        disabled={disabled} onClick={()=>toggleFavorite(course.id,item.id,!marked)}>{marked?'取消本地收藏':'本地收藏'}</button>}
    </div>}
  </>;
}

function NotificationDetail({selection,api,onOpen,disabled,onRead}){
  const {course,item}=selection;
  const [status,setStatus]=useState(null);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return ()=>{live.current=false;};},[]);
  async function openAttachment(){
    setStatus({loading:true});
    const result=await read(api.services,'notificationAttachment',[course.id,item.id],()=>live.current);
    if(!live.current||!result)return;
    setStatus(result);
    if(!result.error){
      onRead?.(course.id);
      if(result.attachments.length===1)onOpen(result.attachments[0].url);
    }
  }
  return <>
    <div className="thu-detail-meta">
      {item.author&&<span>{item.author}</span>} <DateValue value={item.date}/>
      {item.unread&&<span className="thu-badge">未读</span>}
      {item.important&&<span className="thu-badge">重要</span>}
    </div>
    <DetailBody description={item.description} hasMedia={item.hasMedia} limited={item.descriptionLimited}/>
    {item.descriptionError&&<Notice>无法读取通知正文，可在学堂原页查看。</Notice>}
    {item.attachmentTitle&&<DetailSection title="通知附件">
      {status?.attachments?.length?<AttachmentList files={status.attachments} onOpen={onOpen} disabled={disabled}/>:
        <button type="button" className="thu-attachment-row" aria-label={'下载附件 '+item.attachmentTitle}
          onClick={()=>item.attachmentUrl?onOpen(item.attachmentUrl):openAttachment()} disabled={disabled||status?.loading}>
          <span>{item.attachmentTitle}</span><span className="thu-link" aria-hidden="true">下载</span>
        </button>}
      {status?.error&&<Notice danger action={openAttachment}>{errorMessage(status,'notificationAttachment')}</Notice>}
      {status?.attachments?.length===0&&<Notice>学堂未返回可下载附件，可在原页查看。</Notice>}
    </DetailSection>}
    {item.url&&<div className="thu-detail-actions">
      <button type="button" className="thu-outline" onClick={()=>onOpen(item.url)} disabled={disabled}>在学堂查看原页</button>
    </div>}
  </>;
}

export function Details({selection,close,parent,onBackToCourse,summaryChild,...props}){
  const heading=useRef(null);
  useEffect(()=>{heading.current?.focus({preventScroll:true});},[]);
  const title=selection.kind==='courses'?selection.course.title:selection.item.title;
  const Body={courses:CourseDetail,assignments:AssignmentDetail,files:FileDetail,notifications:NotificationDetail}[selection.kind];
  return <section className="thu-detail" aria-label={sections[selection.kind]+'详情'} onKeyDown={event=>{
    if(event.key==='Escape'&&!event.nativeEvent.isComposing&&!event.defaultPrevented){
      event.stopPropagation();
      if(summaryChild)onBackToCourse();
      else close();
    }
  }}>
    <div className="thu-detail-top">
      {parent&&<button type="button" className="thu-link thu-back-to-course" onClick={onBackToCourse}>‹ 返回课程</button>}
      <button type="button" className="thu-link thu-close-detail thu-narrow-back" onClick={summaryChild?onBackToCourse:close}>
        ‹ 返回{summaryChild?'课程':sections[selection.kind]}
      </button>
      <button type="button" className="thu-link thu-close-detail thu-wide-close" onClick={close}>关闭详情</button>
    </div>
    <div className="thu-detail-body">
      {selection.kind!=='courses'&&<p className="thu-detail-kicker">{selection.course.title}</p>}
      <h2 className="thu-detail-heading" tabIndex={-1} ref={heading}>{title}</h2>
      <Body selection={selection} course={selection.course} access={selection.access} {...props}/>
    </div>
  </section>;
}
