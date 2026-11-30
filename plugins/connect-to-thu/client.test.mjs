import assert from 'node:assert/strict';
import test from 'node:test';
import {call} from './backend.mjs';

const service='personal.connect-to-thu.data';
const prefix='https://webvpn.tsinghua.edu.cn/https/77726476706e69737468656265737421fcf2408e297e7c4377068ea48d546d30ca8cc97bcc';
const html={status:200,contentType:'text/html',body:'<a href="/schedule?a=1&amp;_csrf=fixture-token">课程</a>'};
const data=body=>({status:200,contentType:'application/json',body:JSON.stringify(body)});
async function request(method,input,responses){
  const requests=[];
  const result=await call(service,method,input,{requestWebSession:async value=>{
    requests.push(value);
    assert.ok(responses.length,'unexpected remote request');
    return responses.shift();
  }});
  assert.equal(responses.length,0);
  return {value:JSON.parse(result),requests};
}
test('network learning reads use the WebVPN session and keep CSRF in the backend',async()=>{
  const {value,requests}=await request('courses',['2026-2027-1','0'],[
    html,data({message:'success',resultList:[{wlkcid:'course-1',kcm:'软件 &amp; 工程',jsm:'王老师'}]})
  ]);
  assert.deepEqual(value,{items:[{id:'course-1',title:'软件 & 工程',teacher:'王老师'}],next:null});
  assert.equal(requests[0].url,prefix+'/f/wlxt/index/course/student/');
  assert.equal(new URL(requests[1].url).searchParams.get('_csrf'),'fixture-token');
  assert.ok(requests[1].url.startsWith(prefix+'/'));
});
test('assignment status comes from the endpoint and deadline is local to Beijing',async()=>{
  const {value,requests}=await request('assignments',['course-1','open','0'],[
    html,data({result:'success',object:{aaData:[{xszyid:'a1',bt:'阅读',jzsj:'2026-12-09 07:05:00'}]}})
  ]);
  assert.deepEqual(value.items,[{id:'a1',title:'阅读',due:'2026-12-09 07:05',status:'open'}]);
  assert.match(requests[1].url,/zyListWj\?/);
  assert.equal(requests[1].method,'POST');
  assert.deepEqual(JSON.parse(new URLSearchParams(requests[1].body).get('aoData')),[{name:'wlkcid',value:'course-1'}]);
});
test('school login, throttling and unrecognized content have distinct outcomes',async()=>{
  for(const [response,error] of [
    [{status:302},'sign-in'],
    [{status:200,body:'<input name="i_pass">'},'sign-in'],
    [{status:429},'busy'],
    [{status:403},'denied'],
    [{status:200,body:'<h1>Unrecognized</h1>'},'format']
  ])assert.deepEqual((await request('terms','',error==='format'?[response,response]:error==='sign-in'?[response,{status:302}]:[response])).value,
    error==='format'?{error,stage:'home'}:{error});
  assert.deepEqual((await request('courses',['2026-2027-1','0'],[html,data({resultList:null})])).value,{error:'format',stage:'courses'});
});
test('course meeting text is retained and opaque IDs must stay in their allowed characters',async()=>{
  const {value}=await request('meetings',['course-1','0'],[
    html,data(['星期六第1节(9,11周)，六教6A414'])
  ]);
  assert.deepEqual(value,{items:['星期六第1节(9,11周)，六教6A414'],next:null});
  assert.deepEqual((await request('meetings',['course-1/../other','0'],[])).value,{error:'input'});
});
test('file lists are paged without leaking raw server data',async()=>{
  const rows=Array.from({length:42},(_,index)=>({wjid:String(index),bt:'讲义',fileSize:'12 KB',other:'server-only'}));
  const {value}=await request('files',['course-1','40'],[html,data({result:'success',object:rows})]);
  assert.deepEqual(value,{items:[{id:'40',title:'讲义',size:'12 KB'},{id:'41',title:'讲义',size:'12 KB'}],next:null});
});


test('学堂首页兼容 CSRF 元标签，并读取 HTML 学期选项',async()=>{
  const {value,requests}=await request('terms','',[
    {status:200,body:'<meta content="fixture-token" name="_csrf">'},
    {status:200,body:'<option value="">请选择</option><option value="2026-2027-1">学期</option>'}
  ]);
  assert.deepEqual(value,{items:['2026-2027-1'],next:null});
  assert.equal(new URL(requests[1].url).searchParams.get('_csrf'),'fixture-token');
});

test('学堂默认主页没有会话字段时可从兼容首页读取 JSONP 学期',async()=>{
  const {value,requests}=await request('terms','',[
    {status:200,body:'<html>学堂入口</html>'},html,
    {status:200,body:'semesterCallback(["2026-2027-1",null,"2025-2026-3"]);'}
  ]);
  assert.deepEqual(value,{items:['2026-2027-1','2025-2026-3'],next:null});
  assert.ok(requests[1].url.endsWith('/student/index'));
});


test('WebVPN 引导页单独提示建立学堂会话',async()=>{
  const result=await request('terms','',[{
    status:200,body:'<script>const __vpn_hostname_data = true;</script><div>WebVPN</div>'
  },{status:302}]);
  assert.deepEqual(result.value,{error:'learn-session'});
});

test('学堂首页可从脚本中的会话标记读取学期',async()=>{
  const result=await request('terms','',[
    {status:200,body:'<script>var _csrf = "fixture-token";</script>'},data(['2026-2027-1'])
  ]);
  assert.deepEqual(result.value,{items:['2026-2027-1'],next:null});
});


test('复用清华统一认证跳转后的正式学堂会话',async()=>{
  const {value,requests}=await request('assignments',['course-1','open','0'],[
    {status:200,body:'<script>const __vpn_hostname_data = true;</script><div>WebVPN</div>'},
    html,data({result:'success',object:{aaData:[{xszyid:'a1',bt:'练习'}]}})
  ]);
  assert.equal(value.access,'official');
  assert.equal(value.items.length,1);
  assert.equal(new URL(requests[1].url).origin,'https://learn.tsinghua.edu.cn');
  assert.equal(new URL(requests[2].url).origin,'https://learn.tsinghua.edu.cn');
  assert.equal(new URL(requests[2].url).searchParams.get('_csrf'),'fixture-token');
});

test('作业参数被拒绝时返回接口阶段和 HTTP 状态',async()=>{
  const {value}=await request('assignments',['course-1','open','0'],[html,{
    status:400,body:'<html>学校接口内部错误细节</html>'
  }]);
  assert.deepEqual(value,{error:'request',stage:'assignments',status:400});
});

test('课程列表保留服务器明确返回的待交数量',async()=>{
  const {value}=await request('courses',['2026-2027-1','0'],[
    html,data({resultList:[
      {wlkcid:'course-1',kcm:'平面设计',wjzys:'2'},
      {wlkcid:'course-2',kcm:'数据库',wjzys:0},
      {wlkcid:'course-3',kcm:'日文',wjzys:null}
    ]})]);
  assert.deepEqual(value.items.map(course=>course.pending),[2,0,undefined]);
});

test('作业详情保留说明分段，只返回当前作业附件',async()=>{
  const detailPage={status:200,contentType:'text/html',body:`
    <div class="list calendar clearfix"><div class="fl right"><div class="c55">
      <p>请阅读 &amp; 完成</p><p>第二题<br>写出过程</p>
      <script>alert('injected')</script><iframe src="https://other.example"></iframe>
    </div></div></div>
    <div class="list fujian clearfix"><div><a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/file-a?_csrf=not-for-view&amp;returnUrl=https://other.example">例题.pdf</a></div>
      <a href="https://other.example/b/wlxt/kczy/zy/student/downloadFile/course-1/file-a?fileId=file-a">外站</a>
      <a href="/b/wlxt/kczy/zy/student/downloadFile/another-course/file-a">他课附件</a>
      <a href="/f/wlxt/kc/wj_wjb/student/beforePlay?wlkcid=another-course&amp;fileId=file-c">他课预览</a>
      <a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/file-d?xszyid=another-assignment">其他作业附件</a>
      <a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/file-a">重复</a>
    </div>
    <a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/file-b">导航区中的链接</a>
  `};
  const {value,requests}=await request('assignmentDetail',['course-1','assignment-1','base-1'],[html,detailPage]);
  assert.deepEqual(value,{description:'请阅读 & 完成\n\n第二题\n写出过程',attachments:[
    {title:'例题.pdf',url:prefix+'/b/wlxt/kczy/zy/student/downloadFile/course-1/file-a'}
  ]});
  assert.match(requests[1].url,/\/viewCj\?/);
  assert.equal(new URL(requests[1].url).searchParams.get('xszyid'),'assignment-1');
});

test('详情网页拒绝读取时单独尝试获取说明，并保留附件错误',async()=>{
  const {value,requests}=await request('assignmentDetail',['course-1','assignment-1','base-1'],[
    html,{status:403},data({msg:'<p>备用说明</p>'})
  ]);
  assert.deepEqual(value,{description:'备用说明',attachments:[],attachmentsError:{error:'denied'}});
  assert.equal(requests[2].method,'POST');
  assert.equal(new URLSearchParams(requests[2].body).get('id'),'base-1');
});

test('作业详情保留 WebVPN 转写的已编码附件路径，并丢弃凭据参数',async()=>{
  const direct={status:200,contentType:'text/html',body:`
    <div class="list fujian clearfix"><a title="作业说明.pdf"
      href="/f/wlxt/kc/wj_wjb/student/beforePlay?fileId=attach-7&amp;downloadUrl=%2Fb%2Fwlxt%2Fkc%2Fwj_wjb%2Fstudent%2FdownloadFile%3Fwjid%3Dattach-7%26ticket%3Dsecret">下载</a></div>
  `};
  const {value}=await request('assignmentDetail',['course-1','assignment-1',''],[{status:302},html,direct]);
  assert.deepEqual(value,{description:null,attachments:[
    {title:'作业说明.pdf',url:'https://learn.tsinghua.edu.cn/b/wlxt/kc/wj_wjb/student/downloadFile?wjid=attach-7'}
  ],access:'official'});
});


test('含媒体的说明保留原页提示，附件按学堂区块区分',async()=>{
  const body=`
    <div class="list calendar clearfix"><div class="fl right"><div class="c55"><img src="/question.png"></div></div></div>
    <div class="list fujian clearfix"></div>
    <div class="list fujian clearfix"><a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/answer?fileName=answer.pdf">下载</a></div>
    <div class="list fujian clearfix"><a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/submit">作业.doc</a></div>
  `;
  const {value}=await request('assignmentDetail',['course-1','assignment-1',''],[html,{status:200,body}]);
  assert.equal(value.hasMedia,true);
  assert.equal(value.description,'');
  assert.deepEqual(value.attachments.map(({title,group})=>({title,group})),[
    {title:'answer.pdf',group:'答案附件'},{title:'作业.doc',group:'已提交附件'}
  ]);
});

test('课件分类保留学校分类 id、名称与真实空列表，并拒绝不认识的结构',async()=>{
  const {value,requests}=await request('fileCategories',['course-1','0'],[
    html,data({result:'success',object:{rows:[{kjflid:'abc-1',bt:'电子教案'},{kjflid:'abc-2',bt:'课程录屏'}]}})
  ]);
  assert.deepEqual(value,{items:[{id:'abc-1',title:'电子教案'},{id:'abc-2',title:'课程录屏'}],next:null});
  assert.match(requests[1].url,/wlkc_kjflb\/student\/pageList\?/);
  assert.equal(new URL(requests[1].url).searchParams.get('wlkcid'),'course-1');
  assert.deepEqual((await request('fileCategories',['course-2','0'],[html,data({result:'success',object:{rows:[]}})])).value,
    {items:[],next:null});
  assert.deepEqual((await request('fileCategories',['course-2','0'],[html,data({result:'success',object:{}})])).value,
    {error:'format',stage:'fileCategories'});
});

test('课件全量和教学分类分别解析对象与实际的 15 列数组',async()=>{
  const {value}=await request('files',['course-1','0'],[html,data({result:'success',object:[
    {wjid:'f1',kjxxid:'r1',bt:'第三讲录屏',kjflid:'录屏废值',fileSize:'80 MB',wjlx:'MP4',scsj:'2026-11-20 08:45:00',
      ms:'<p>讲义配套录屏</p><script>bad()</script>',isNew:1,sfqd:0},
    {wjid:'f2',bt:'课前阅读',kjflid:null},
    {wjid:'f3',bt:'缺少分类字段'}
  ]})]);
  assert.deepEqual(value.items[0],{
    id:'f1',recordId:'r1',title:'第三讲录屏',size:'80 MB',format:'MP4',date:'2026-11-20 08:45',
    description:'讲义配套录屏',unread:true,important:false
  });
  assert.equal(value.items[1].categoryId,null);
  assert.equal(value.items[2].categoryId,undefined);
  const categorized=await request('categoryFiles',['course-1','cat-video','0'],[
    html,data({result:'success',object:[['r1','第三讲录屏',1,null,null,'<p>复习</p>','2026-11-20', 'f1',0,1048576,null,'否',null,'mp4',null]]})
  ]);
  assert.deepEqual(categorized.value.items,[{id:'f1',recordId:'r1',categoryId:'cat-video',title:'第三讲录屏',
    size:'1 MB',format:'MP4',date:'2026-11-20',description:'复习',unread:false,important:true}]);
  assert.match(categorized.requests[1].url,/kjxxb\/course-1\/cat-video\?/);
});

test('通知列表按学校 offset 分页，提取安全正文、已读和附件名，不读取通知原页',async()=>{
  const {value,requests}=await request('notifications',['course-1','0'],[
    html,data({result:'success',object:{aaData:[
      {ggid:'n1',bt:'作业调整',fbrxm:'李老师',fbsj:'2026-11-20 21:00:00',sfyd:'否',sfqd:1,fjmc:'安排.pdf',
        ggnr:Buffer.from('<p>课程更新 &amp; 提示</p><img src="/img"><script>bad()</script>').toString('base64')}
    ],iTotalRecords:1}})
  ]);
  assert.deepEqual(value.items,[{id:'n1',title:'作业调整',author:'李老师',date:'2026-11-20 21:00',
    description:'课程更新 & 提示',hasMedia:true,unread:true,important:true,attachmentTitle:'安排.pdf',
    url:prefix+'/f/wlxt/kcgg/wlkc_ggb/student/beforeViewXs?wlkcid=course-1&id=n1'}]);
  assert.equal(requests[1].method,'POST');
  assert.match(requests[1].url,/pageListXsbyWgq\?/);
  const form=Object.fromEntries(JSON.parse(new URLSearchParams(requests[1].body).get('aoData')).map(p=>[p.name,p.value]));
  assert.equal(form.wlkcid,'course-1');
  assert.equal(form.iDisplayStart,0);
  assert.ok(form.iDisplayLength>0);
  const archive=await request('notifications',['course-1',String(value.next)],[
    html,data({result:'success',object:{aaData:[],iTotalRecords:0}})
  ]);
  assert.match(archive.requests[1].url,/pageListXsbyYgq\?/);
  assert.deepEqual(archive.value,{items:[],next:null});
});

test('通知附件读取只返回链接区的已授权文件并移除页面凭据',async()=>{
  const {value,requests}=await request('notificationAttachment',['course-1','n1'],[html,{status:200,body:`
    <a href="/b/wlxt/kc/wj_wjb/student/downloadFile?wjid=ignore">导航</a>
    <a class="ml-10" href="https://outside.example/attachment.pdf">外站</a>
    <a class="ml-10" href="/f/wlxt/kc/wj_wjb/student/beforePlay?wjid=f1&amp;downloadUrl=%2Fb%2Fwlxt%2Fkc%2Fwj_wjb%2Fstudent%2FdownloadFile%3Fwjid%3Df1%26ticket%3Dsecret">课程安排.pdf</a>
  `}]);
  assert.match(requests[1].url,/beforeViewXs\?/);
  assert.deepEqual(value,{attachments:[{title:'课程安排.pdf',url:prefix+'/b/wlxt/kc/wj_wjb/student/downloadFile?wjid=f1'}]});
});

test('课程和已批改作业区分通知未读数、课件未读数和学校成绩',async()=>{
  assert.deepEqual((await request('courses',['2026-2027-1','0'],[
    html,data({resultList:[{wlkcid:'course-1',kcm:'课程',jsm:'王老师',sjddb:'星期六第1节(9,11周)，六教6A414',xggs:'0',xkjs:3}]})
  ])).value.items,[{id:'course-1',title:'课程',teacher:'王老师',schedule:'星期六第1节(9,11周)，六教6A414',unreadNotifications:0,unreadFiles:3}]);
  const {value}=await request('assignments',['course-1','graded','0'],[
    html,data({result:'success',object:{aaData:[
      {xszyid:'a1',bt:'报告',scsj:'2026-11-20 09:00:00',pysj:'2026-11-23 09:00:00',cj:-100,pynr:'<p>记录已阅</p>'},
      {xszyid:'a2',bt:'简答',cj:87.5},{xszyid:'a3',bt:'综合',cj:'A-'}
    ]}})
  ]);
  assert.deepEqual(value.items[0],{id:'a1',title:'报告',due:'',status:'graded',submittedAt:'2026-11-20 09:00',
    gradedAt:'2026-11-23 09:00',grade:'已阅',feedback:'记录已阅'});
  assert.deepEqual(value.items.map(item=>item.grade),['已阅','87.5','A-']);
});

test('已交作业详情保持学校正文和附件在各自区块',async()=>{
  const body=`
    <div class="list calendar clearfix"><div class="fl right"><div class="c55">作业内容</div></div></div>
    <div class="list calendar clearfix"><div class="fl right"><div class="c55"><p>参考解答</p><img src="/answer.png"></div></div></div>
    <div class="boxbox"><div class="left">作业要求</div></div>
    <div class="boxbox"><div class="left">上交作业内容：</div><div class="right"><span>学生提交</span></div>
    <div class="left">批改评语</div><div class="right"><span>评语</span></div></div>
    <div class="list fujian clearfix"></div>
    <div class="list fujian clearfix"><a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/file">解答.pdf</a></div>
    <div class="list fujian clearfix"><a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/file">提交.pdf</a></div>
    <div class="list fujian clearfix"><a href="/b/wlxt/kczy/zy/student/downloadFile/course-1/grade">批改.pdf</a></div>
  `;
  const {value}=await request('assignmentDetail',['course-1','assignment-1',''],[html,{status:200,body}]);
  assert.equal(value.description,'作业内容');
  assert.equal(value.answer.description,'参考解答');
  assert.equal(value.answer.hasMedia,true);
  assert.equal(value.submission.description,'学生提交');
  assert.equal(value.feedback.description,'评语');
  assert.deepEqual([value.answer,value.submission,value.feedback].map(item=>item.attachments[0].title),[
    '解答.pdf','提交.pdf','批改.pdf'
  ]);
});

test('通知下一页使用服务器 offset，坏正文不丢失该条通知',async()=>{
  const first=Array.from({length:12},(_,index)=>({ggid:'n'+index,bt:'通知 '+index}));
  const start=await request('notifications',['course-1','0'],[
    html,data({result:'success',object:{aaData:first,iTotalDisplayRecords:'13'}})
  ]);
  assert.equal(start.value.next,12);
  const next=await request('notifications',['course-1',String(start.value.next)],[html,
    data({result:'success',object:{aaData:[{ggid:'n12',bt:'通知 12',ggnr:'--invalid--',sfyd:'是'}],iTotalDisplayRecords:'13'}})
  ]);
  assert.equal(next.value.items[0].descriptionError,true);
  assert.equal(next.value.items[0].unread,false);
  assert.equal(next.value.next,10000);
  const form=Object.fromEntries(JSON.parse(new URLSearchParams(next.requests[1].body).get('aoData')).map(p=>[p.name,p.value]));
  assert.equal(form.iDisplayStart,12);
});
