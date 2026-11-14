// 저장소 계약 — 화면은 store.js 머리의 메서드만 쓰니, 두 구현이 같은 시나리오에서 같은 결과를 내야 한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalStore } from '../src/store.js';
import { SupabaseStore } from '../src/store-supabase.js';
import { memorySupabase } from './memory-supabase.js';

const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
globalThis.fetch = async () => ({ blob: async () => new Blob(['x']) });   // SupabaseStore.addPhoto 가 dataUrl 을 Blob 으로 바꿀 때

const IMPLS = {
  local: async () => { const s = new LocalStore(mem()); await s.signIn({ name: '영철' }); return s; },
  supabase: async () => new SupabaseStore(memorySupabase(), { back: 'https://x/' }),
};
// 결과에서 구현마다 다를 수밖에 없는 것(id·시각·주인 id·version·사진 주소)을 뺀 모양
const shape = p => p && ({ name: p.name, city: p.city, hash: p.hash, shopping: p.shopping, packing: p.packing, visibility: p.visibility, edits: p.edits,
  photos: p.photos.map(x => ({ lat: x.lat, lng: x.lng, placeId: x.placeId, note: x.note })) });

async function scenario(s) {
  const log = [];
  const a = await s.createProject({ name: '런던 3일', city: 'london', hash: 'c=london&d=3' });
  const b = await s.createProject({ name: '', city: 'paris', hash: '' });
  log.push(['만들기', shape(a), shape(b)]);
  log.push(['목록', (await s.listProjects()).map(p => p.name).sort()]);
  await s.updateProject(a.id, { shopping: [{ text: '홍차', done: false }], packing: { pass: true }, name: '런던 4일' });
  log.push(['갱신', shape(await s.getProject(a.id))]);
  const ph = await s.addPhoto(a.id, { dataUrl: 'data:image/jpeg;base64,eA==', lat: 51.5, lng: -0.12, placeId: 'bm', note: '정문' });
  assert.ok(ph.id);
  await s.updatePhoto(a.id, ph.id, { note: '정문 앞', placeId: 'traf' });
  log.push(['사진', shape(await s.getProject(a.id))]);
  await s.deletePhoto(a.id, ph.id);
  log.push(['사진 지우기', (await s.getProject(a.id)).photos.length]);
  await s.deleteProject(b.id);
  log.push(['삭제', (await s.listProjects()).map(p => p.name), await s.getProject(b.id)]);
  return log;
}

test('계약 — LocalStore 와 SupabaseStore 가 만들기→목록→갱신→사진→삭제에서 같은 결과', async () => {
  const [l, s] = [await scenario(await IMPLS.local()), await scenario(await IMPLS.supabase())];
  for (let i = 0; i < l.length; i++) assert.deepEqual(s[i], l[i], `${l[i][0]} 단계가 다르다`);
  assert.deepEqual(l.at(-1), ['삭제', ['런던 4일'], null]);
});

test('계약 — 여행을 지우면 사진 파일도 저장소에서 사라진다 (Supabase)', async () => {
  const sb = memorySupabase(); const s = new SupabaseStore(sb);
  const p = await s.createProject({ name: 'x', city: 'london' });
  await s.addPhoto(p.id, { dataUrl: 'data:,', lat: 1, lng: 2 });
  assert.equal(sb.files.size, 1);
  await s.deleteProject(p.id);
  assert.equal(sb.files.size, 0);
});

import { moveTrips } from '../src/store.js';
test('moveTrips — 브라우저 저장의 여행 2개가 계정 목록에 생기고(살 것·준비물·사진까지) 브라우저에서는 빠진다', async () => {
  const local = await IMPLS.local(), sb = memorySupabase(), acct = new SupabaseStore(sb);
  const a = await local.createProject({ name: '런던', city: 'london', hash: 'c=london&d=3' });
  await local.updateProject(a.id, { shopping: [{ text: '홍차', done: true }], packing: { pass: true } });
  await local.addPhoto(a.id, { dataUrl: 'data:image/jpeg;base64,eA==', lat: 51.5, lng: -0.1, placeId: 'bm', note: '정문' });
  await local.createProject({ name: '파리', city: 'paris', hash: 'c=paris' });
  assert.equal(await moveTrips(local, acct), 2);
  const list = await acct.listProjects();
  assert.deepEqual(list.map(p => p.name).sort(), ['런던', '파리']);
  const ld = await acct.getProject(list.find(p => p.name === '런던').id);
  assert.deepEqual([ld.hash, ld.shopping, ld.packing, ld.photos.length, ld.photos[0].note], ['c=london&d=3', [{ text: '홍차', done: true }], { pass: true }, 1, '정문']);
  assert.equal(sb.files.size, 1);
  assert.deepEqual(await local.listProjects(), []);
});
test('moveTrips — 중간에 실패하면 옮긴 것까지만 브라우저에서 빠지고 나머지는 남는다', async () => {
  const local = await IMPLS.local();
  await local.createProject({ name: '첫째', city: 'london' }); await new Promise(r => setTimeout(r, 2)); await local.createProject({ name: '둘째', city: 'paris' });
  let made = 0; const to = { createProject: async x => { if (made++) throw new Error('끊김'); return { id: 'n1', ...x }; }, updateProject: async () => {}, addPhoto: async () => {} };
  await assert.rejects(moveTrips(local, to));
  assert.deepEqual((await local.listProjects()).map(p => p.name), ['둘째']);
});
