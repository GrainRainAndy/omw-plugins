import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {callFavorites} from './file-favorites.mjs';

test('favorite records persist by course and file, and repeated actions are idempotent',t=>{
  const dataDirectory=mkdtempSync(join(tmpdir(),'thu-favorites-'));
  t.after(()=>rmSync(dataDirectory,{recursive:true,force:true}));
  const call=(method,input)=>JSON.parse(callFavorites(method,input,{dataDirectory}));
  for(const course of ['course-a','course-b','course-a']){
    assert.deepEqual(call('setFileFavorite',[course,'same-file-id','true']),{saved:true});
  }
  assert.deepEqual(call('fileFavorites',['0','course-a']),{items:['course-a/same-file-id'],next:null});
  assert.deepEqual(call('setFileFavorite',['course-a','same-file-id','false']),{saved:false});
  assert.deepEqual(call('fileFavorites',['0','course-a','course-b']),{items:['course-b/same-file-id'],next:null});
  assert.deepEqual(call('setFileFavorite',['course/other','file','true']),{error:'input'});
  assert.deepEqual(call('fileFavorites',['0']),{items:[],next:null});
});
