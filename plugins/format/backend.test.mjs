import assert from 'node:assert/strict';
import {test} from 'node:test';
import {call} from './backend.mjs';
test('formats text as uppercase',()=>{
  assert.equal(call('personal.format','format','a note'),'A NOTE');
});
