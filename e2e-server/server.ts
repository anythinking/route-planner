// 로컬 Supabase(supabase start) 시험 도우미 — 운영 서버는 건드리지 않는다.
// 서버 주소·키는 `supabase status -o json` 에서 읽고, 화면은 config.js 를 이 주소로 바꿔 내려보내 로컬 서버에 붙인다.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

export const ROOT = new URL('..', import.meta.url).pathname;
export const USERS = {
  owner: { email: 'owner@test.local', password: 'test-owner-1234', name: '주인' },
  editor: { email: 'editor@test.local', password: 'test-editor-1234', name: '편집자' },
} as const;
export type Who = keyof typeof USERS;
export type Cred = { email: string; password: string; name: string };
const cred = (w: Who | Cred): Cred => typeof w === 'string' ? USERS[w] : w;   // 고정 계정 이름, 또는 시험 하나만 쓰는 계정
export const authFile = (who: Who) => `${ROOT}e2e-server/.auth/${who}.json`;

let cached: { url: string; anon: string; service: string } | null = null;
export function env() {
  if (cached) return cached;
  const s = JSON.parse(execSync('supabase status -o json', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  cached = { url: s.API_URL, anon: s.ANON_KEY, service: s.SERVICE_ROLE_KEY };
  return cached;
}

// 화면이 로컬 서버를 보게 — config.js 의 주소·anon 키만 바꿔 내려보낸다
export async function useLocalServer(page: Page) {
  const { url, anon } = env();
  const src = readFileSync(`${ROOT}src/config.js`, 'utf8').replace(/url: '[^']*'/, `url: '${url}'`).replace(/anonKey: '[^']*'/, `anonKey: '${anon}'`);
  await page.route(/\/src\/config\.js(\?|$)/, r => r.fulfill({ body: src, contentType: 'text/javascript' }));
}

// DB 에 바로 SQL — 시험 준비·확인용 (로컬 DB 컨테이너 안의 psql)
export function sql(q: string): string {
  return execSync(`docker exec -i supabase_db_route-planner psql -U postgres -d postgres -qAt -v ON_ERROR_STOP=1`, { input: 'set client_min_messages = warning;\n' + q }).toString().trim();
}

// 관리자 API — 시험 계정 만들기
export async function admin(path: string, init: RequestInit = {}) {
  const { url, service } = env();
  const r = await fetch(`${url}${path}`, { ...init, headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(body)}`);
  return body;
}

// 그 사람 이름으로 부르는 API (RLS 가 그대로 걸린다) — 토큰을 받아 표·저장소를 직접 만질 때
export async function tokenOf(who: Who | Cred) {
  const { url, anon } = env(); const u = cred(who);
  const r = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password: u.password }) });
  const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j));
  return { token: j.access_token as string, id: j.user.id as string };
}
export async function asUser(who: Who | Cred, path: string, init: RequestInit = {}) {
  const { url, anon } = env(); const { token } = await tokenOf(who);
  const r = await fetch(`${url}${path}`, { ...init, headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers || {}) } });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${path} ${r.status} ${JSON.stringify(body)}`);
  return body;
}

// ── 시험 데이터 — 그 사람 권한(RLS)으로 만든다. 화면이 하는 것과 같은 길 ──
export async function makeTrip(who: Who | Cred, name: string, hash = 'c=london&d=2&p=stpaul:0,borough:0') {
  const { id } = await tokenOf(who);
  const [p] = await asUser(who, '/rest/v1/projects', { method: 'POST', body: JSON.stringify({ user_id: id, name, city: 'london', hash }) });
  return p.id as string;
}
// 초대 링크를 만들고 받는다 — 앱의 createInvite·acceptInvite 와 같은 길
export async function share(owner: Who | Cred, guest: Who | Cred, pid: string, role = 'editor') {
  const { id } = await tokenOf(owner); const token = 'inv' + Math.random().toString(36).slice(2, 12);
  await asUser(owner, '/rest/v1/project_invites', { method: 'POST', body: JSON.stringify({ token, project_id: pid, role, created_by: id }) });
  await asUser(guest, '/rest/v1/rpc/accept_invite', { method: 'POST', body: JSON.stringify({ t: token, display_name: cred(guest).name }) });
}
// 사진 한 장 — 올린 사람 폴더(<uid>/<여행>/<id>.jpg)에 파일, photos 표에 행
export async function addPhoto(who: Who | Cred, pid: string) {
  const { url, anon } = env(); const { token, id: uid } = await tokenOf(who); const id = crypto.randomUUID(), path = `${uid}/${pid}/${id}.jpg`;
  const r = await fetch(`${url}/storage/v1/object/photos/${path}`, { method: 'POST', headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' }, body: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) });
  if (!r.ok) throw new Error(`upload ${r.status} ${await r.text()}`);
  await asUser(who, '/rest/v1/photos', { method: 'POST', body: JSON.stringify({ id, project_id: pid, user_id: uid, path, lat: 51.5, lng: -0.1 }) });
  return path;
}
export const filesIn = (pid: string) => sql(`select name from storage.objects where bucket_id = 'photos' and name like '%/${pid}/%' order by name`).split('\n').filter(Boolean);

// 화면에서 이메일·비밀번호로 로그인 (로그인 화면이 떠 있을 때)
export async function loginForm(page: Page, email: string, password: string) {
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByRole('button', { name: '로그인', exact: true }).last().click();
}
