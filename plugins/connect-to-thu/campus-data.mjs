import {useEffect,useRef,useState} from 'react';
import {service,version} from './urls.mjs';

const queue=[];
let runningReads=0;
function nextRead(){
  if(runningReads>=3||!queue.length)return;
  const {work,resolve}=queue.shift();
  runningReads++;
  Promise.resolve().then(work).then(resolve,()=>resolve(null)).finally(()=>{
    runningReads--;
    nextRead();
  });
}

export async function read(services,method,input,active=()=>true){
  return new Promise(resolve=>{
    queue.push({resolve,work:async()=>{
      if(!active())return null;
      let result;
      try{result=JSON.parse(await services.call(service,version,method,input));}
      catch{return {error:'network',stage:method};}
      if(result?.error||Array.isArray(result?.items)||method==='assignmentDetail'&&Array.isArray(result?.attachments)||
        method==='notificationAttachment'&&Array.isArray(result?.attachments)||
        method==='setFileFavorite'&&typeof result?.saved==='boolean')return result;
      return {error:'format',stage:method};
    }});
    nextRead();
  });
}

export async function readPages(services,method,input,active=()=>true,favoriteScope=false){
  const items=[];
  const seen=new Set();
  let offset=0,access,limited;
  while(active()){
    const args=favoriteScope?[String(offset),...input]:[...input,String(offset)];
    const response=await read(services,method,args,active);
    if(!response||!active())return null;
    if(response.error)return {...response,items,access,limited};
    if(offset!==0&&response.access!==access)return {items,access,limited,error:'network',stage:method};
    for(const item of response.items){
      const key=item?.id&&(method==='files'||method==='categoryFiles'?
        JSON.stringify([item.recordId??item.id,item.categoryId]):item.id);
      if(key&&seen.has(key))continue;
      if(key)seen.add(key);
      items.push(item);
    }
    access=response.access;
    limited=limited||response.limited;
    if(response.next===null)return {items,access,limited};
    if(!Number.isInteger(response.next)||response.next<=offset||response.next>99999)
      return {items,access,error:'format',stage:method};
    offset=response.next;
  }
  return null;
}

function retained(previous,response){
  if(!response?.error||response.items?.length||!previous?.items?.length)return response;
  return {...response,items:previous.items,access:previous.access,stale:true};
}

export function useData(services,method,input,revision,paged=false){
  const caller=useRef(services);
  caller.current=services;
  const key=JSON.stringify([method,input]);
  const [result,setResult]=useState(null);
  useEffect(()=>{
    const [name,args]=JSON.parse(key);
    if(!name)return;
    let active=true;
    const stillActive=()=>active;
    const request=paged?readPages(caller.current,name,args,stillActive):read(caller.current,name,args,stillActive);
    void request.then(data=>{
      if(active)setResult(previous=>({key,revision,data:retained(previous?.key===key?previous.data:null,data)}));
    });
    return ()=>{active=false;};
  },[key,paged,revision]);
  if(result?.key!==key)return {data:null,loading:!!method};
  return {data:result.data,loading:result.revision!==revision};
}

export function useCourseReads(services,courses,section,status,revision){
  const caller=useRef(services);
  caller.current=services;
  const current=useRef(null);
  const key=JSON.stringify([section,status,courses.map(course=>course.id)]);
  const [loaded,setLoaded]=useState(null);

  useEffect(()=>{
    const [kind,filter,ids]=JSON.parse(key);
    const active={pending:new Set(ids),valid:true};
    current.current=active;
    const isActive=()=>active.valid;
    setLoaded(previous=>({
      key,pending:new Set(ids),
      values:previous?.key===key?previous.values:new Map()
    }));

    async function fetchCourse(id){
      const api=caller.current;
      const result=await readPages(api,kind,kind==='assignments'?[id,filter]:[id],isActive);
      const categories=kind==='files'&&isActive()?await readPages(api,'fileCategories',[id],isActive):null;
      if(!active.valid)return;
      active.pending.delete(id);
      setLoaded(previous=>{
        const before=previous.values.get(id);
        const values=new Map(previous.values);
        values.set(id,{result:retained(before?.result,result),categories:categories?.error?categories:retained(before?.categories,categories)});
        return {key,values,pending:new Set(active.pending)};
      });
    }

    let next=0;
    async function lane(){
      while(active.valid&&next<ids.length){
        const id=ids[next++];
        await fetchCourse(id);
      }
    }
    active.retry=id=>{
      if(!active.valid||active.pending.has(id)||!ids.includes(id))return;
      active.pending.add(id);
      setLoaded(previous=>({...previous,pending:new Set(active.pending)}));
      void fetchCourse(id);
    };
    void Promise.all([lane(),lane()]);
    return ()=>{active.valid=false;};
  },[key,revision]);

  return {
    values:loaded?.key===key?loaded.values:new Map(),
    pending:loaded?.key===key?loaded.pending:new Set(courses.map(course=>course.id)),
    retry:id=>current.current?.retry(id)
  };
}

export function deadlineOrder(a,b){
  const first=a.due||'',second=b.due||'';
  if(!first!==!second)return first?-1:1;
  return first.localeCompare(second)||a.title.localeCompare(b.title,'zh-CN');
}
