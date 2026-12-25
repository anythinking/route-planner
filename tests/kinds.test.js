import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, kindOf, kindTag } from '../src/kinds.js';

test('kindOf — cat을 큰 묶음으로 접고, 내 장소는 kind를 그대로, 모르면 명소', () => {
  assert.equal(kindOf({ cat: 'food' }), 'food');
  assert.equal(kindOf({ cat: 'market' }), 'market');
  assert.equal(kindOf({ cat: 'temple' }), 'sight');
  assert.equal(kindOf({ cat: 'airport' }), 'airport');
  assert.equal(kindOf({ kind: 'clinic', cat: 'food' }), 'clinic');
  assert.equal(kindOf({ kind: 'nope' }), 'sight');
  assert.equal(kindOf(null), 'sight');
});

test('kindTag — 명소는 빈 문자열, 나머지는 라벨이 든 표', () => {
  assert.equal(kindTag({ cat: 'park' }), '');
  assert.match(kindTag({ cat: 'food' }), /k-food/);
  assert.match(kindTag({ kind: 'stay' }), new RegExp(KINDS.stay.label));
});
