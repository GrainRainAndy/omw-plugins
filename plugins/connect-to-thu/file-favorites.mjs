import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const identifier=/^[A-Za-z0-9_-]{1,100}$/;
const pageSize=40;

export function openFavorites(dataDirectory){
  const db=new DatabaseSync(join(dataDirectory,'campus.sqlite'));
  try{
    const {user_version:version}=db.prepare('PRAGMA user_version').get();
    if(version>1)throw Error('插件数据版本不兼容');
    db.exec(`CREATE TABLE IF NOT EXISTS file_favorite (
      course TEXT NOT NULL,
      file TEXT NOT NULL,
      PRIMARY KEY (course, file)
    )`);
    if(version===0)db.exec('PRAGMA user_version=1');
    return db;
  }catch(error){
    db.close();
    throw error;
  }
}

export function callFavorites(method,input,{dataDirectory}={}){
  const invalid=JSON.stringify({error:'input'});
  if(!Array.isArray(input)||input.some(value=>typeof value!=='string')||!dataDirectory)return invalid;
  const [first,...rest]=input;
  if(method==='fileFavorites'){
    if(!/^\d{1,5}$/.test(first)||rest.length>255||rest.some(id=>!identifier.test(id)))return invalid;
    if(!rest.length)return '{"items":[],"next":null}';
  }else if(method!=='setFileFavorite'||rest.length!==2||!identifier.test(first)||
    !identifier.test(rest[0])||!['true','false'].includes(rest[1]))return invalid;

  try{
    const db=openFavorites(dataDirectory);
    try{
      if(method==='setFileFavorite'){
        const [file,value]=rest;
        const saved=value==='true';
        const statement=saved?'INSERT OR IGNORE INTO file_favorite(course,file) VALUES (?,?)':
          'DELETE FROM file_favorite WHERE course=? AND file=?';
        db.prepare(statement).run(first,file);
        return JSON.stringify({saved});
      }
      const offset=Number(first);
      const placeholders=rest.map(()=>'?').join(',');
      const rows=db.prepare(`SELECT course,file FROM file_favorite WHERE course IN (${placeholders})
        ORDER BY course,file LIMIT ? OFFSET ?`).all(...rest,pageSize+1,offset);
      const items=rows.slice(0,pageSize).map(({course,file})=>course+'/'+file);
      return JSON.stringify({items,next:rows.length>pageSize?offset+pageSize:null});
    }finally{db.close();}
  }catch{
    return '{"error":"storage"}';
  }
}
