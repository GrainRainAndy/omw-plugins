export const service='personal.connect-to-thu.data';
export const version='1.1.0';
export const vpn='https://webvpn.tsinghua.edu.cn';
export const learn='https://learn.tsinghua.edu.cn';
export const gateway='/https/77726476706e69737468656265737421fcf2408e297e7c4377068ea48d546d30ca8cc97bcc';
export const learnLogin='/f/login';
export const student='/f/wlxt/index/course/student/';
export const terms='/b/wlxt/kc/v_wlkc_xs_xktjb_coassb/queryxnxq';
export const courses='/b/wlxt/kc/v_wlkc_xs_xkb_kcb_extend/student/loadCourseBySemesterId/';
export const files='/b/wlxt/kj/wlkc_kjxxb/student/kjxxbByWlkcidAndSizeForStudent';
export const fileCategories='/b/wlxt/kj/wlkc_kjflb/student/pageList';
export const categoryFiles='/b/wlxt/kj/wlkc_kjxxb/student/kjxxb/';
export const meetings='/b/kc/v_wlkc_xk_sjddb/detail';
export const notificationLists={
  active:'/b/wlxt/kcgg/wlkc_ggb/student/pageListXsbyWgq',
  expired:'/b/wlxt/kcgg/wlkc_ggb/student/pageListXsbyYgq'
};
export const notificationPage='/f/wlxt/kcgg/wlkc_ggb/student/beforeViewXs';
export const homeworkPage='/f/wlxt/kczy/zy/student/viewCj';
export const homeworkDetail='/b/wlxt/kczy/zy/student/detail';
export const homeworkFile='/b/wlxt/kczy/zy/student/downloadFile';
export const homework={
  open:'/b/wlxt/kczy/zy/student/zyListWj',
  submitted:'/b/wlxt/kczy/zy/student/zyListYjwg',
  graded:'/b/wlxt/kczy/zy/student/zyListYpg'
};
export function learningUrl(path,query,access='webvpn'){
  const url=access==='official'?new URL(path,learn):new URL(gateway+path,vpn);
  for(const [key,value] of Object.entries(query??{}))url.searchParams.set(key,value);
  return url.href;
}
export const wrapped=(path,query)=>learningUrl(path,query);
export const assignmentPage=(course,id,access)=>learningUrl(homeworkPage,{wlkcid:course,xszyid:id},access);
export const noticePage=(course,id,access)=>learningUrl(notificationPage,{wlkcid:course,id},access);
export const submissionPage=(course,id,access)=>learningUrl('/f/wlxt/kczy/zy/student/tijiao',{wlkcid:course,xszyid:id},access);
export const coursePage=(course,access)=>learningUrl(student+'course',{wlkcid:course},access);
export const filePage=(id,access)=>learningUrl('/f/wlxt/kc/wj_wjb/student/beforePlay',{
  wjid:id,mk:'mk_kcwj',browser:'-1',sfgk:'0',pageType:'all'
},access);
export const fileDownload=(id,access)=>learningUrl('/b/wlxt/kj/wlkc_kjxxb/student/downloadFile',{sfgk:'0',wjid:id},access);
