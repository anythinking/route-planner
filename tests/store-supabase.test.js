import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SupabaseStore } from '../src/store-supabase.js';
import { fakeSupabase } from './fake-supabase.js';

const ROW = { id: 'a', name: '런던', city: 'london', hash: 'c=london', user_id: 'u1', version: 3, created_at: '2026-10-15T00:00:00Z', updated_at: '2026-10-15T01:00:00Z' };
const make = () => { const sb = fakeSupabase(); return { sb, store: new SupabaseStore(sb, { back: 'https://x/' }) }; };
const last = (sb, table, op) => sb.calls.filter(c => c.table === table && c.op === op).at(-1);

test('updateProject — expect를 주면 그 version 일 때만 고친다', async () => {
  const { sb, store } = make();
  sb.answer('projects', 'update', { data: [{ id: 'a' }], error: null }); sb.answer('projects', 'select', { data: [{ ...ROW, version: 4 }], error: null });
  const p = await store.updateProject('a', { hash: 'c=paris' }, { expect: 3 });
  assert.deepEqual(last(sb, 'projects', 'update').filters, [['eq', 'id', 'a'], ['eq', 'version', 3]]);
  assert.equal(p.version, 4);
});
test('updateProject — 그 사이 다른 사람이 고쳤으면(0행) 덮어쓰지 않고 conflict 오류', async () => {
  const { sb, store } = make();
  sb.answer('projects', 'update', { data: [], error: null });
  await assert.rejects(store.updateProject('a', { hash: 'c=paris' }, { expect: 3 }), e => e.code === 'conflict');
});
test('updateProject — expect가 없으면(서버에 version 열이 없을 때) version 조건 없이 고친다', async () => {
  const { sb, store } = make();
  sb.answer('projects', 'select', { data: [ROW], error: null });
  await store.updateProject('a', { name: '새 이름' });
  assert.deepEqual(last(sb, 'projects', 'update').filters, [['eq', 'id', 'a']]);
});
test('updateProject — 정해 둔 열만 보낸다 (photos·user_id 같은 것은 버린다)', async () => {
  const { sb, store } = make();
  sb.answer('projects', 'select', { data: [ROW], error: null });
  await store.updateProject('a', { name: 'n', photos: [1], user_id: 'evil', ownerId: 'evil', lastEditedBy: '영' });
  const row = last(sb, 'projects', 'update').row;
  assert.deepEqual(Object.keys(row).sort(), ['last_edited_by', 'name', 'updated_at']);
});
test('addPhoto — 행 넣기가 실패하면 올린 파일을 되돌려 지운다', async () => {
  const { sb, store } = make();
  sb.answer('storage', 'upload', { data: {}, error: null }); sb.answer('photos', 'insert', { data: null, error: new Error('rls') });
  globalThis.fetch = async () => ({ blob: async () => new Blob(['x']) });
  await assert.rejects(store.addPhoto('a', { dataUrl: 'data:image/jpeg;base64,eA==', lat: 1, lng: 2 }));
  const [up, rm] = sb.storageCalls; assert.equal(up[0], 'upload'); assert.equal(rm[0], 'remove'); assert.deepEqual(rm[2], [up[2]]);
  assert.match(up[2], /^u1\/a\/[0-9a-f-]+\.jpg$/);
});
test('deleteAccount — 서버에 탈퇴 함수가 없으면 아무것도 지우지 않는다', async () => {
  const { sb, store } = make();
  sb.answer('rpc', 'delete_my_account', { data: null, error: { message: 'PGRST202' } });
  const warn = console.warn; console.warn = () => {};
  try { await assert.rejects(store.deleteAccount()); } finally { console.warn = warn; }
  assert.equal(sb.storageCalls.filter(c => c[0] === 'remove').length, 0);
  assert.equal(sb.rpcCalls.length, 1); assert.deepEqual(sb.rpcCalls[0][1], { dry: true });
});
test('listPublic — 살 것·준비물·누가 고쳤나는 받지 않는다', async () => {
  const { sb, store } = make();
  sb.answer('projects', 'select', { data: [ROW], error: null });
  await store.listPublic();
  const cols = last(sb, 'projects', 'select').cols;
  for (const k of ['shopping', 'packing', 'edits', '*']) assert.ok(!cols.includes(k), k);
});
test('deleteProject — 같이 쓰던 사람이 올린 사진 파일도 지운다', async () => {
  const { sb, store } = make();
  sb.answer('storage', 'list', { data: [{ name: 'p1.jpg' }], error: null });
  sb.answer('photos', 'select', { data: [{ path: 'u1/a/p1.jpg' }, { path: 'u2/a/p9.jpg' }], error: null });
  await store.deleteProject('a');
  assert.deepEqual(sb.storageCalls.find(c => c[0] === 'remove')[2].sort(), ['u1/a/p1.jpg', 'u2/a/p9.jpg']);
});
test('토큰 갱신 이벤트에는 화면을 다시 그리지 않는다', () => {
  const { sb, store } = make(); let n = 0; store.onChange = () => n++;
  sb.auth._fn('TOKEN_REFRESHED'); assert.equal(n, 0);
  sb.auth._fn('SIGNED_IN'); assert.equal(n, 1);
});

// 탈퇴 — 주인·편집자 둘이 같은 서버(memory-supabase)를 쓰는 시나리오
import { memorySupabase } from './memory-supabase.js';
const pair = () => { const a = memorySupabase({ user: { id: 'u1', email: 'a@x', user_metadata: {} } }); const b = memorySupabase({ user: { id: 'u2', email: 'b@x', user_metadata: {} }, db: a.db }); return { a, b, owner: new SupabaseStore(a), editor: new SupabaseStore(b) }; };
test('deleteAccount — 내 폴더 파일 전부와 내 여행에 남이 올린 사진 파일까지 지우고, 남의 여행 파일은 남긴다', async () => {
  globalThis.fetch = async () => ({ blob: async () => new Blob(['x']) });
  const { a, owner, editor } = pair();
  const trip = await owner.createProject({ name: '같이', city: 'london' });
  a.tables.project_members.push({ project_id: trip.id, user_id: 'u2', role: 'editor' });
  await owner.addPhoto(trip.id, { dataUrl: 'd', lat: 1, lng: 2 });
  await editor.addPhoto(trip.id, { dataUrl: 'd', lat: 1, lng: 2 });                 // u2/<trip>/… — 편집자 폴더에 있다
  a.files.add(`u1/${trip.id}/orphan.jpg`); a.files.add('u1/old/left.jpg');          // 표에 없는 파일(옛 실패의 찌꺼기)
  const theirs = await editor.createProject({ name: '편집자 것', city: 'paris' });
  await editor.addPhoto(theirs.id, { dataUrl: 'd', lat: 1, lng: 2 });
  await owner.deleteAccount();
  assert.deepEqual([...a.files].filter(p => p.includes(trip.id) || p.startsWith('u1/')), []);
  assert.equal([...a.files].filter(p => p.startsWith(`u2/${theirs.id}/`)).length, 1);
  assert.equal(a.tables.projects.length, 1);
});
test('deleteAccount — 파일이 많으면 쪽을 넘겨 다 찾고, 100개씩 나눠서 지운다', async () => {
  const sb = memorySupabase(); const s = new SupabaseStore(sb);
  for (let i = 0; i < 250; i++) sb.files.add(`u1/p/${i}.jpg`);
  let calls = 0; const rm = sb.storage.from; sb.storage.from = b => { const o = rm(b); const r = o.remove; o.remove = ps => { calls++; assert.ok(ps.length <= 100); return r(ps); }; return o; };
  const list = s._filesUnder.bind(s); s._filesUnder = p => list(p, 40);   // 쪽 넘기기도 같이 본다 (250개 = 40개씩 7쪽)
  await s.deleteAccount();
  assert.equal(sb.files.size, 0); assert.equal(calls, 3);
});
test('accountImpact — 다른 사람이 멤버로 있는 내 여행 수', async () => {
  const { a, owner } = pair();
  const t1 = await owner.createProject({ name: '같이', city: 'london' }); await owner.createProject({ name: '혼자', city: 'paris' });
  a.tables.project_members.push({ project_id: t1.id, user_id: 'u2', role: 'editor' }, { project_id: t1.id, user_id: 'u3', role: 'viewer' });
  assert.deepEqual(await owner.accountImpact(), { sharedTrips: 1 });
});
