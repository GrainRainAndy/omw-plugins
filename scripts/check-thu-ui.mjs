import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const cwd=fileURLToPath(new URL('..',import.meta.url));
const repo=resolve(process.argv[2]??join(cwd,'..','OhMyWorkbench'));
const {build}=await import(pathToFileURL(join(repo,'node_modules','esbuild','lib','main.js')).href);
const dir=await mkdtemp(join(tmpdir(),'omw-thu-ui-check-'));
const chrome=process.env.OMW_CHROME??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
try{
  const bundle=await build({absWorkingDir:cwd,outdir:dir,bundle:true,write:false,jsx:'automatic',
    nodePaths:[repo+'/node_modules'],define:{'process.env.NODE_ENV':'"production"'},
    alias:{'@omw/ui-kit':repo+'/packages/ui-kit/src/index.jsx','@omw/plugin-tools/ui-kit':repo+'/packages/ui-kit/src/index.jsx'},
    stdin:{resolveDir:cwd,loader:'jsx',contents:`
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import CampusView from './plugins/connect-to-thu/view.jsx';
      const term='2026-2027-1';
      const course='长中文课程名称'.repeat(12);
      let opens=[], reads=[], sends=[], favorite=new Set();
      const courseRows=[{id:'c1',title:course,teacher:'教师一',pending:2,schedule:'星期一 1–2 节'}, {id:'c2',title:'第二门课',teacher:'教师二',pending:0}];
      const answer=(items)=>({items,next:null,access:'official'});
      const fail={error:'network'};
      const service={async call(_id,_version,method,args){
        reads.push([method,args]);
        return JSON.stringify((()=>{
          switch(method){
            case 'terms':return answer([term,'2025-2026-2']);
            case 'courses':return answer(args[0]===term?courseRows:[{id:'c3',title:'旧学期课程'}]);
            case 'assignments':return args[0]==='c2'?fail:answer([{id:'a1',title:'作业一',status:args[1],due:'2026-12-04 12:00',submittedAt:'2026-11-29 22:00',grade:'已阅'}]);
            case 'submissionStatus':return {};
            case 'submissionForm':return {revision:'revision-id',body:'原始正文',fileAvailable:true,needsBody:true,needsFile:false,
              accept:['.pdf'],maxBytes:4000000,previousAttachment:'原附件.pdf',access:'official'};
            case 'reconcileHomework':return {attempt:{outcome:'accepted',key:sends[0].key,submittedAt:'2026-11-30 19:45'}};
            case 'assignmentDetail':return {description:'作业说明正文',attachments:[],access:'official',submission:{description:'实际提交文本',attachments:[]}};
            case 'categoryFiles':return args[1]==='empty'?answer([]):answer([{id:'f1',title:'指定分类实录',categoryId:'media',format:'MP4'}]);
            case 'fileCategories':return args[0]==='c2'?fail:answer([{id:'media',title:'课程录屏'},{id:'empty',title:'电子教案'}]);
            case 'files':return answer([{id:'f1',title:args[0]==='c1'?'课程实录':'课件保留',categoryId:'media',format:'MP4',unread:true,size:'22 MB'}]);
            case 'notifications':return answer([{id:'n1',title:'课程通知一',author:'教师一',description:'通知正文',date:'2026-11-29 18:00',unread:true,important:true,attachmentTitle:'附件.pdf',url:'https://learn.tsinghua.edu.cn/notice'}]);
            case 'notificationAttachment':return {attachments:[{title:'附件.pdf',url:'https://learn.tsinghua.edu.cn/notice.pdf'}],access:'official'};
            case 'meetings':return answer(['星期一 1–2 节 教室']);
            case 'fileFavorites':return answer([...favorite]);
            case 'setFileFavorite':if(args[2]==='true')favorite.add(args[0]+'/'+args[1]);else favorite.delete(args[0]+'/'+args[1]);return {saved:args[2]==='true'};
            default:throw Error(method);
          }
        })());
      }};
      const root=document.querySelector('#root'), view=createRoot(root);
      const jobs={
        async chooseUploadFile(){return {id:'allowed-token',name:'新附件.pdf',size:1024};},
        async releaseUploadFile(){},
        async submitUpload(job,key,input,file){sends.push({job,key,input,file});return {status:'unknown'};},
        async receipt(){return sends.length?{status:'unknown',result:null}:null;}
      };
      view.render(<CampusView services={service} jobs={jobs} webSession={{open:async(url)=>opens.push(url),clear:async()=>{}}}/>);
      const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const check=(condition,label)=>{if(!condition)throw Error(label);};
      async function until(condition,label){
        for(let i=0;i<120;i++){const result=condition();if(result)return result;await wait(20);}
        throw Error(label);
      }
      const buttons=()=>[...root.querySelectorAll('button')].filter(node=>node.getClientRects().length);
      const button=(label)=>buttons().find(node=>node.textContent.trim()===label||node.querySelector('.thu-navigation-label')?.textContent===label||node.getAttribute('aria-label')===label||node.matches('.thu-record-row')&&node.querySelector('strong')?.textContent===label);
      const text=(label)=>root.innerText.includes(label);
      const click=async(label)=>(await until(()=>button(label),'missing button '+label)).click();
      const search=()=>root.querySelector('input[type=search]');
      function input(node,value){
        const prototype=node instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype,'value').set.call(node,value);
        node.dispatchEvent(new Event('input',{bubbles:true}));
      }
      const setSelect=(node,value)=>{node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));};
      function noOverflow(){
        const shell=root.querySelector('.thu-campus');
        const workspace=root.querySelector('.thu-workspace');
        const theme=document.documentElement.dataset.appearance;
        const dark=theme==='dark'||theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches;
        check(getComputedStyle(shell).backgroundColor===(dark?'rgb(43, 43, 46)':'rgb(255, 255, 255)'),'host theme did not reach campus');
        check(shell.scrollWidth<=shell.clientWidth+1,'campus horizontal overflow');
        check(workspace.scrollWidth<=workspace.clientWidth+1,'workspace horizontal overflow');
        const collection=root.querySelector('.thu-collection'), detail=root.querySelector('.thu-detail-body');
        if(collection.getClientRects().length)check(collection.scrollWidth<=collection.clientWidth+1,'collection horizontal overflow');
        if(detail)check(detail.scrollWidth<=detail.clientWidth+1,'detail horizontal overflow');
      }
      (async()=>{
        await until(()=>text(course),'courses not loaded');
        check(['课程','作业','课件','通知','课表'].every(label=>root.querySelector('nav')?.innerText.includes(label)),'requires five navigation entries');
        check(root.querySelector('[data-thu-view=assignments] .thu-nav-count')?.textContent==='2','school count has not reached navigation');
        await click(course);
        const summary=await until(()=>root.querySelector('.thu-course-summary [data-summary-item="assignments/a1"]'),'missing course task summary');
        await until(()=>root.querySelector('.thu-course-summary [data-summary-item="files/f1"]'),'missing course file summary');
        summary.click();
        await until(()=>text('作业说明正文'),'course summary did not open assignment detail');
        root.querySelector('.thu-detail-heading').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        await until(()=>document.activeElement?.dataset.summaryItem==='assignments/a1','summary row focus did not restore');
        await click('课件');
        await until(()=>text('课件保留')&&text('课程实录')&&text('分类'),'files with partial category failure');
        const pick=root.querySelector('select[aria-label=课程]');
        setSelect(pick,'c1');
        await until(()=>text('此分类暂无课件'),'empty categories absent');
        check(!text('课件保留'),'scope leaked');
        await click('课程实录');
        await until(()=>text('预览课件')&&text('下载课件'),'files detail missing');
        const wide=Number(new URL(location.href).searchParams.get('pane'))>=760;
        check(Boolean(root.querySelector('.thu-collection').getClientRects().length)===wide,'narrow replaces collection; wide retains it');
        noOverflow();
        await click('本地收藏');
        await until(()=>button('取消本地收藏'),'favorite result was not read back');
        root.querySelector('.thu-detail-heading').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        await until(()=>!root.querySelector('.thu-detail'),'Escape did not close file detail');
        check(document.activeElement?.textContent.includes('课程实录'),'file row focus failed to restore');
        await click('课程录屏');
        await until(()=>text('指定分类实录'),'selected category endpoint was not used');
        check(!text('此分类暂无课件'),'another category leaked into selected category');
        await click('作业');
        await click('已交待批');
        await until(()=>text('作业一'),'submitted list missing');
        input(search(),'作业');
        const row=await until(()=>buttons().find(node=>node.classList.contains('thu-record-row')&&node.textContent.includes('作业一')),'assignment row missing');
        row.focus();row.click();
        await until(()=>text('实际提交文本'),'student submission section missing');
        noOverflow();
        root.querySelector('.thu-detail-heading').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        await until(()=>!root.querySelector('.thu-detail'),'Escape did not close assignment detail');
        check(search().value==='作业','search did not persist');
        check(document.activeElement===row,'assignment focus did not restore');
        row.click();
        await click('修改提交');
        const editor=await until(()=>root.querySelector('textarea'),'native submission editor missing');
        input(editor,'本地草稿正文');
        await click('返回详情');
        await until(()=>!root.querySelector('dialog:modal'),'native submission editor did not close');
        root.querySelector('.thu-detail-heading').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        await until(()=>!root.querySelector('.thu-detail'),'assignment detail did not close before draft restore');
        row.click();
        await click('修改提交');
        const restored=await until(()=>root.querySelector('textarea'),'draft editor did not reopen');
        check(restored.value==='本地草稿正文','draft not kept when closing assignment detail');
        await click('选择附件');
        await until(()=>text('新附件.pdf'),'draft attachment selection missing');
        await click('核对提交');
        await until(()=>text('本次提交将覆盖原正文。'),'resubmission impact missing');
        check(sends.length===0,'review step triggered send');
        await click('确认提交');
        await until(()=>text('提交结果未知'),'unknown submission result missing');
        check(sends.length===1&&sends[0].input.at(-1)==='本地草稿正文'&&sends[0].file==='allowed-token','unexpected submission payload');
        await click('核对学校记录');
        await until(()=>text('学校已确认提交'),'known receipt not rendered after read-only reconciliation');
        check(sends.length===1,'reconciliation replayed remote submission');
        await click('查看我的提交');
        await until(()=>!root.querySelector('dialog:modal'),'native submission receipt did not close');
        await click('通知');
        await until(()=>text('课程通知一'),'notification list missing');
        const notice=buttons().find(node=>node.classList.contains('thu-record-row')&&node.textContent.includes('课程通知一'));
        notice.click();
        await until(()=>text('通知正文'),'notice detail missing');
        check(!reads.some(([method])=>method==='notificationAttachment'),'opening details should not preload attachment endpoint');
        await click('下载附件 附件.pdf');
        await until(()=>opens.includes('https://learn.tsinghua.edu.cn/notice.pdf'),'attachment URL missing');
        await click('课表');
        await until(()=>text('星期一')&&text('调课安排以课程通知为准'),'schedule missing');
        document.body.dataset.input='pointer';
        await click('连接与同步');
        const dialog=await until(()=>root.querySelector('dialog:modal'),'connection dialog missing');
        check(text('同步尚未接通'),'missing sync status');
        const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
        check(getComputedStyle(dialog).animationDuration===(reduced?'0.12s':'0.22s'),'dialog entrance motion mismatch');
        dialog.dispatchEvent(new Event('cancel',{cancelable:true}));
        await until(()=>dialog.querySelector('[data-exiting]'),'dialog exit transition did not start');
        check(getComputedStyle(dialog).animationDuration===(reduced?'0.12s':'0.16s'),'dialog exit motion mismatch');
        await until(()=>!root.querySelector('dialog:modal'),'Escape did not close connection dialog');
        check(document.activeElement===button('连接与同步'),'dialog focus restoration failed');
        setSelect(root.querySelector('select[aria-label=学期]'),'2025-2026-2');
        await until(()=>text('旧学期课程'),'term change did not reset to courses');
        check(!text(course),'previous term appeared in new scope');
        noOverflow();
        document.documentElement.dataset.pass='true';
      })().catch(error=>document.documentElement.dataset.failed=error.message);
    `}});
  const javascript=bundle.outputFiles.find(item=>item.path.endsWith('.js'));
  const css=bundle.outputFiles.find(item=>item.path.endsWith('.css'));
  await writeFile(join(dir,'campus.js'),javascript.contents);
  await writeFile(join(dir,'campus.css'),css.contents);
  const theme=(await readFile(repo+'/apps/desktop/src/style.css','utf8')).replaceAll(/@font-face\s*\{[^}]+\}/g,'');
  await writeFile(join(dir,'theme.css'),theme);
  for(const item of [{width:1440,pane:1100,theme:'light'},{width:660,pane:620,theme:'dark'},
    {width:390,pane:380,theme:'system',systemDark:true,reduced:true},{width:900,pane:220,theme:'dark'}]){
    const path=join(dir,'index-'+item.pane+'.html');
    await writeFile(path,`<!doctype html><html lang="zh-CN" data-appearance="${item.theme}"><meta charset="utf-8"><link href="theme.css" rel="stylesheet"><link href="campus.css" rel="stylesheet"><div id="root" style="width:${item.pane}px;max-width:100vw;height:96vh"></div><script src="campus.js"></script></html>`);
    const url=pathToFileURL(path).href+'?pane='+item.pane;
    const html=execFileSync(chrome,['--headless','--disable-gpu','--disable-background-networking','--no-first-run',
      ...(item.systemDark?['--force-dark-mode']:[]),...(item.reduced?['--force-prefers-reduced-motion']:[]),
      '--user-data-dir='+join(dir,'profile'+item.pane),'--window-size='+item.width+',700',
      '--virtual-time-budget=12000','--dump-dom',url],{encoding:'utf8',timeout:25000,stdio:['ignore','pipe','ignore']});
    if(!/data-pass="true"/.test(html))assert.fail(html.match(/data-failed="([^"]+)/)?.[1]||html.slice(0,300));
    console.log(`Connect to THU UI verified in ${item.pane}px pane (${item.theme})`);
  }
}finally{
  await rm(dir,{recursive:true,force:true});
}
