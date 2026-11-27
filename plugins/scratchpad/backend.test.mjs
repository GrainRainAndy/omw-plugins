import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {activate,call} from './backend.mjs';
test('stores and exports a note',async()=>{
  const dataDirectory=await mkdtemp(join(tmpdir(),'scratchpad-'));
  const dispose=activate({dataDirectory});
  try{
    assert.equal(await call('personal.scratch','append','hello',{}),'hello');
    assert.equal(await call('personal.scratch','export',[],{reportProgress(){},signal:new AbortController().signal}),'hello');
  }finally{dispose();await rm(dataDirectory,{recursive:true,force:true});}
});
