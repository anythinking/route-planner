import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../src/state.js';
import { perDay, assignment, makeManual, togglePlace, moveTo, dropToDay, removeDay, setDay, hull } from '../src/plan-ops.js';

const P = (id, lat, lng, min = 60, def = 0) => ({ id, name: id, lat, lng, weight: 1, opts: [{ label: '보기', min }, { label: '길게', min: min * 2 }], default: def });
const CITY = { center: [51.507, -0.128], places: [
  P('stpaul', 51.5138, -0.0984), P('borough', 51.5055, -0.0910), P('tower', 51.5081, -0.0759),
  P('buck', 51.5014, -0.1419), P('soho', 51.5130, -0.1388, 60, 1), P('bm', 51.5194, -0.1270),
] };
const st = patch => ({ ...structuredClone(DEFAULTS), ...patch });

test('perDay — 날짜별 설정을 엔진 꼴로', () => {
  assert.deepEqual(perDay(st({ ds: { 1: { t: 600, v: 'taxi' } } })), { 1: { dayStart: 600, dayEnd: undefined, pref: 'taxi', start: undefined } });
  assert.deepEqual(perDay(st({ ds: null })), {});
});

test('assignment — 고른 곳이 없으면 빈 날만 일수만큼', () => {
  assert.deepEqual(assignment(st({ d: 2 }), CITY), { days: [[], []], auto: true, dropped: [] });
});

test('assignment — 자동이면 고른 곳이 전부 어느 날엔가 들어간다', () => {
  const a = assignment(st({ d: 2, p: { stpaul: 0, borough: 0, buck: 0, soho: 0 } }), CITY);
  assert.equal(a.auto, true); assert.equal(a.days.length, 2);
  assert.deepEqual([...a.days.flat(), ...a.dropped].sort(), ['borough', 'buck', 'soho', 'stpaul']);
});

test('assignment — 직접 배정(o)이면 그대로, 모르는 id는 버리고 새로 고른 곳은 활성 날에 붙인다', () => {
  const a = assignment(st({ d: 3, p: { stpaul: 0, borough: 0, buck: 0 }, o: [['borough', 'gone'], ['stpaul']] }), CITY, { activeDay: 0 });
  assert.deepEqual(a, { days: [['borough', 'buck'], ['stpaul'], []], auto: false, dropped: [] });
});

test('makeManual — 자동 배정을 굳히고, 빠진 곳은 마지막 날에 붙인다', () => {
  const s = st({ d: 1, t: 600, e: 700, p: { stpaul: 0, borough: 0, buck: 0, tower: 0 } });   // 100분이라 다 못 들어간다
  const a = assignment(s, CITY); assert.ok(a.dropped.length > 0);
  const o = makeManual(s, CITY);
  assert.deepEqual(o.flat().sort(), ['borough', 'buck', 'stpaul', 'tower']);
  assert.deepEqual(o.at(-1).slice(-a.dropped.length), a.dropped);
  const fixed = [['a'], ['b']]; assert.equal(makeManual(st({ o: fixed }), CITY), fixed);
});

test('togglePlace — 고르면 기본 선택지로, 직접 배정이면 활성 날에 붙인다', () => {
  assert.deepEqual(togglePlace(st({}), CITY, 'soho'), { p: { soho: 1 }, m: [], o: null, at: {} });
  const p = togglePlace(st({ p: { stpaul: 0 }, o: [['stpaul']] }), CITY, 'bm', { activeDay: 2 });
  assert.deepEqual(p.o, [['stpaul'], [], ['bm']]);
});

test('togglePlace — 빼면 꼭·고정 시각·배정에서도 같이 빠진다', () => {
  const p = togglePlace(st({ p: { stpaul: 0, bm: 0 }, m: ['bm', 'stpaul'], at: { bm: 1200 }, o: [['stpaul', 'bm']] }), CITY, 'bm');
  assert.deepEqual(p, { p: { stpaul: 0 }, m: ['stpaul'], o: [['stpaul']], at: {} });
});

test('moveTo — 기준 역 앞·뒤에 끼우고, 안 고른 곳이면 고르면서', () => {
  const s = st({ d: 2, p: { stpaul: 0, borough: 0, buck: 0 }, o: [['stpaul', 'borough'], ['buck']] });
  assert.deepEqual(moveTo(s, CITY, 'buck', 0, 'borough', true).o, [['stpaul', 'buck', 'borough'], []]);
  assert.deepEqual(moveTo(s, CITY, 'buck', 0, 'borough', false).o, [['stpaul', 'borough', 'buck'], []]);
  assert.deepEqual(moveTo(s, CITY, 'stpaul', 1, 'nope', true).o, [['borough'], ['buck', 'stpaul']]);   // 기준이 없으면 맨 뒤
  const n = moveTo(s, CITY, 'soho', 1, 'buck', true);
  assert.deepEqual(n, { p: { stpaul: 0, borough: 0, buck: 0, soho: 1 }, o: [['stpaul', 'borough'], ['soho', 'buck']] });
  assert.equal(moveTo(s, CITY, 'ghost', 0, 'stpaul', true), null);   // 도시에 없는 곳
});

test('dropToDay — 그날 맨 뒤로, 날이 모자라면 늘린다. 내 장소(u)는 p에 안 넣는다', () => {
  const s = st({ d: 1, p: { stpaul: 0 }, u: [{ name: 'x', lat: 51.5, lng: -0.1, min: 30 }], o: [['stpaul', 'u0']] });
  assert.deepEqual(dropToDay(s, CITY, 'stpaul', 2), { p: { stpaul: 0 }, o: [['u0'], [], ['stpaul']] });
  assert.deepEqual(dropToDay(s, CITY, 'u0', 1).p, { stpaul: 0 });
  assert.equal(dropToDay(s, CITY, 'ghost', 0), null);
});

test('removeDay — 장소는 앞날로, 첫날을 빼면 다음 날 앞에 붙는다', () => {
  const s = st({ d: 3, p: { stpaul: 0, borough: 0, buck: 0 }, o: [['stpaul'], ['borough'], ['buck']] });
  assert.deepEqual(removeDay(s, CITY, 1), { d: 2, o: [['stpaul', 'borough'], ['buck']] });
  assert.deepEqual(removeDay(s, CITY, 0), { d: 2, o: [['stpaul', 'borough'], ['buck']] });
  assert.deepEqual(removeDay(s, CITY, 2), { d: 2, o: [['stpaul'], ['borough', 'buck']] });
  assert.deepEqual(removeDay(st({ d: 2, o: [['stpaul']] }), CITY, 1, 2), { d: 1, o: [['stpaul']] });   // o가 일수보다 짧아도
});

test('setDay — 덮어쓰기를 합치고, null은 지우고, 다 비면 ds는 null', () => {
  assert.deepEqual(setDay(st({}), 1, { t: 600 }), { ds: { 1: { t: 600 } } });
  assert.deepEqual(setDay(st({ ds: { 1: { t: 600, v: 'taxi' } } }), 1, { t: null }), { ds: { 1: { v: 'taxi' } } });
  assert.deepEqual(setDay(st({ ds: { 1: { t: 600 } } }), 1, { t: null }), { ds: null });
  assert.deepEqual(setDay(st({ ds: { 0: { e: 900 } } }), 2, { v: 'taxi' }).ds, { 0: { e: 900 }, 2: { v: 'taxi' } });
});

test('hull — 볼록 껍질, 안쪽 점은 빠진다. 둘 이하는 그대로', () => {
  const h = hull([[0, 0], [0, 2], [2, 2], [2, 0], [1, 1]]);
  assert.equal(h.length, 4); assert.ok(!h.some(([a, b]) => a === 1 && b === 1));
  assert.deepEqual(hull([[1, 1], [0, 0]]), [[0, 0], [1, 1]]);
});
