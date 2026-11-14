// Supabase 저장소 — store.js 인터페이스를 그대로 구현한다. 표·버킷은 docs/supabase.md.
import { SUPABASE } from './config.js';

import { rowToProject, rowToPhoto } from './store-map.js';
const dataUrlToBlob = async d => (await fetch(d)).blob();

export class SupabaseStore {
  // client = supabase-js 클라이언트(테스트는 가짜를 넣는다) · back = 메일 링크가 돌아올 주소. #을 붙이면 Supabase가 #토큰을 하나 더 붙여 둘 다 깨진다. 돌아오면 ui.js가 내 여행으로 보낸다
  constructor(client, { back = '' } = {}) {
    this.kind = 'supabase';
    this.sb = client; this.back = back;
    this.sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') this.recovering = true; if (ev !== 'TOKEN_REFRESHED') this.onChange?.(); });   // 토큰 갱신(약 1시간마다)에는 화면을 다시 그리지 않는다 — 입력 중인 글자가 날아간다   // 재설정 메일로 들어오면 새 비밀번호부터
  }
  async _uid() { const { data } = await this.sb.auth.getUser(); return data.user?.id || null; }

  // 화면용 사용자 — 서버에 묻지 않고 브라우저에 남은 세션에서 읽는다 (getUser는 네트워크·탭 잠금에 걸려 멈출 수 있다)
  async user() {
    const { data } = await this.sb.auth.getSession(); const u = data.session?.user; if (!u) return null;
    return { id: u.id, name: u.user_metadata?.full_name || u.email?.split('@')[0] || '나', email: u.email, prefs: u.user_metadata?.prefs || {}, canPassword: true };
  }
  async updateUser({ name, prefs, password }) {
    const { data } = await this.sb.auth.getUser(); const meta = { ...(data.user?.user_metadata || {}) };
    if (name != null) meta.full_name = String(name).trim().slice(0, 40);
    if (prefs) meta.prefs = { ...(meta.prefs || {}), ...prefs };
    const body = { data: meta }; if (password) body.password = password;
    const { error } = await this.sb.auth.updateUser(body); if (error) throw error;
    return this.user();
  }
  // { email, password } → 비밀번호, { email } → 매직 링크 메일, { provider: 'google' } → OAuth
  async signIn({ email, password, provider }) {
    const redirect = this.back;
    if (provider) { const { error } = await this.sb.auth.signInWithOAuth({ provider, options: { redirectTo: redirect } }); if (error) throw error; return null; }
    if (password) { const { error } = await this.sb.auth.signInWithPassword({ email, password }); if (error) throw error; return { ok: true }; }
    const { error } = await this.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } }); if (error) throw error;
    return { sent: true };
  }
  async signOut() { await this.sb.auth.signOut(); }
  // 서버 함수(AI 등)에 보낼 로그인 토큰 — 브라우저에 남은 세션에서
  async accessToken() { const { data } = await this.sb.auth.getSession(); return data.session?.access_token || null; }
  // 가입 — 메일 확인을 켜 두면 세션 없이 돌아오고 확인 메일이 간다
  async signUp({ name, email, password }) {
    const { data, error } = await this.sb.auth.signUp({ email, password, options: { data: { full_name: String(name || '').trim().slice(0, 40) }, emailRedirectTo: this.back } });
    if (error) throw error;
    return { session: !!data.session };
  }
  async resetPassword(email) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: this.back }); if (error) throw error;
  }
  // 탈퇴 — 사진 파일을 먼저 지우고(저장소는 표와 따로라 같이 안 지워진다), 서버 함수가 계정을 지우면 표는 연쇄로 지워진다.
  // 지우는 파일: 내 폴더(<uid>/) 아래 전부(표에 없는 찌꺼기 포함) + 내 여행에 같이 쓰던 사람이 올린 사진(그 사람 폴더에 있다)
  async deleteAccount() {
    const uid = await this._uid(); if (!uid) throw new Error('로그인 필요');
    const need = '탈퇴 처리가 아직 준비되지 않았어요. GitHub 이슈로 요청해 주시면 바로 지워 드려요.';   // 운영자용: 서버에 docs/account.sql 을 돌리면 열린다
    { const { error } = await this.sb.rpc('delete_my_account', { dry: true }); if (error) { console.warn('delete_my_account 없음 — docs/account.sql', error.message); throw new Error(need); } }   // 함수가 없으면 아무것도 안 지운다
    const { data: mine, error: e0 } = await this.sb.from('projects').select('id').eq('user_id', uid); if (e0) throw e0;
    const ids = (mine || []).map(r => r.id);
    const { data: rows, error: e1 } = await this.sb.from('photos').select('path').eq('user_id', uid); if (e1) throw e1;
    let others = []; if (ids.length) { const r = await this.sb.from('photos').select('path').in('project_id', ids); if (r.error) throw r.error; others = r.data || []; }
    const paths = [...new Set([...await this._filesUnder(uid), ...(rows || []).map(r => r.path), ...others.map(r => r.path)])];
    for (let i = 0; i < paths.length; i += 100) { const { error } = await this.sb.storage.from('photos').remove(paths.slice(i, i + 100)); if (error) throw error; }
    const { error } = await this.sb.rpc('delete_my_account'); if (error) throw new Error(`${error.message} — ${need}`);
    await this.sb.auth.signOut();
  }
  // 저장소 폴더 아래 파일 경로 전부 — list 는 한 단계를 한 쪽(최대 limit 개)씩만 보여 주니 쪽을 넘기고, 폴더(id 가 null)는 들어가서 다시 본다
  async _filesUnder(prefix, limit = 1000) {
    const out = [];
    for (let offset = 0; ; offset += limit) {
      const { data, error } = await this.sb.storage.from('photos').list(prefix, { limit, offset }); if (error) throw error;
      for (const f of data || []) { if (f.id == null) out.push(...await this._filesUnder(`${prefix}/${f.name}`, limit)); else out.push(`${prefix}/${f.name}`); }
      if (!data || data.length < limit) return out;
    }
  }
  // 탈퇴하면 같이 쓰던 사람에게서도 사라지는 것 — 다른 사람이 멤버로 있는 내 여행 수
  async accountImpact() {
    const uid = await this._uid(); if (!uid) return { sharedTrips: 0 };
    const { data: mine, error } = await this.sb.from('projects').select('id').eq('user_id', uid); if (error) throw error;
    const ids = (mine || []).map(r => r.id); if (!ids.length) return { sharedTrips: 0 };
    const m = await this.sb.from('project_members').select('project_id, user_id').in('project_id', ids); if (m.error) throw m.error;
    return { sharedTrips: new Set((m.data || []).filter(x => x.user_id !== uid).map(x => x.project_id)).size };
  }

  async myId() { return this._uid(); }
  // 내 것 + 초대받은 것 (공개 플랜은 여기 안 섞는다 — listPublic)
  async listProjects() {
    const me = await this._uid(); if (!me) return [];
    const mine = await this.sb.from('projects').select('*, photos(id)').eq('user_id', me).order('updated_at', { ascending: false }); if (mine.error) throw mine.error;
    let shared = [];
    const mem = await this.sb.from('project_members').select('project_id, role').eq('user_id', me);
    if (!mem.error && mem.data?.length) {
      const ids = mem.data.map(m => m.project_id);
      const r = await this.sb.from('projects').select('*, photos(id)').in('id', ids).order('updated_at', { ascending: false });
      if (!r.error) shared = r.data.map(x => ({ ...rowToProject(x, (x.photos || []).map(y => ({ id: y.id }))), shared: true, role: mem.data.find(m => m.project_id === x.id)?.role }));
    }
    return [...mine.data.map(r => rowToProject(r, (r.photos || []).map(x => ({ id: x.id })))), ...shared];
  }
  async listPublic(limit = 12) {
    const { data, error } = await this.sb.from('projects').select('id, name, city, hash, user_id, visibility, last_edited_by, created_at, updated_at, photos(id)').eq('visibility', 'public').order('updated_at', { ascending: false }).limit(limit);
    if (error) return [];
    return data.map(r => rowToProject(r, (r.photos || []).map(x => ({ id: x.id }))));
  }
  async listMembers(pid) { const { data, error } = await this.sb.from('project_members').select('user_id, role, name, added_at').eq('project_id', pid); if (error) throw error; return data.map(m => ({ userId: m.user_id, role: m.role, name: m.name || '이름 없음', addedAt: Date.parse(m.added_at) })); }
  async createInvite(pid, role = 'editor') {
    const token = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    const { error } = await this.sb.from('project_invites').insert({ token, project_id: pid, role, created_by: await this._uid() }); if (error) throw error;
    return token;
  }
  async acceptInvite(token, name) { const { data, error } = await this.sb.rpc('accept_invite', { t: token, display_name: name }); if (error) throw error; return data; }
  async removeMember(pid, uid) { const { error } = await this.sb.from('project_members').delete().eq('project_id', pid).eq('user_id', uid); if (error) throw error; }
  async getProject(id) {
    const { data: r, error } = await this.sb.from('projects').select('*').eq('id', id).maybeSingle(); if (error) throw error; if (!r) return null;
    const { data: ph } = await this.sb.from('photos').select('*').eq('project_id', id).order('created_at');
    const paths = (ph || []).map(x => x.path);
    const urls = paths.length ? (await this.sb.storage.from('photos').createSignedUrls(paths, 3600)).data || [] : [];
    return rowToProject(r, (ph || []).map((x, i) => rowToPhoto(x, urls[i]?.signedUrl || null)));
  }
  async createProject({ name, city, hash }) {
    const user_id = await this._uid(); if (!user_id) throw new Error('로그인 필요');
    const { data, error } = await this.sb.from('projects').insert({ user_id, name: String(name || '').slice(0, 60) || '이름 없는 여행', city, hash: hash || '' }).select().single(); if (error) throw error;
    return rowToProject(data);
  }
  // expect = 내가 읽은 version. 그 사이 다른 사람이 고쳤으면(version이 달라졌으면) 덮어쓰지 않고 conflict 오류를 낸다
  async updateProject(id, patch, { expect = null } = {}) {
    const row = { updated_at: new Date().toISOString() };
    for (const k of ['name', 'city', 'hash', 'shopping', 'packing', 'visibility', 'edits']) if (k in patch) row[k] = patch[k];
    if ('lastEditedBy' in patch) row.last_edited_by = patch.lastEditedBy;
    if (expect == null) { const { error } = await this.sb.from('projects').update(row).eq('id', id); if (error) throw error; }
    else {
      const { data, error } = await this.sb.from('projects').update(row).eq('id', id).eq('version', expect).select('id'); if (error) throw error;
      if (!data?.length) { const e = new Error('다른 사람이 먼저 고쳤어요 — 새로 불러온 내용을 확인한 뒤 다시 해 주세요'); e.code = 'conflict'; throw e; }
    }
    return this.getProject(id);
  }
  async deleteProject(id) {
    const uid = await this._uid();
    const { data: files } = await this.sb.storage.from('photos').list(`${uid}/${id}`);
    const { data: rows } = await this.sb.from('photos').select('path').eq('project_id', id);   // 같이 쓰던 사람이 올린 파일은 그 사람 폴더에 있다
    const paths = [...new Set([...(files || []).map(f => `${uid}/${id}/${f.name}`), ...(rows || []).map(r => r.path)])];
    if (paths.length) await this.sb.storage.from('photos').remove(paths);
    const { error } = await this.sb.from('projects').delete().eq('id', id); if (error) throw error;
  }

  async addPhoto(pid, { dataUrl, lat, lng, placeId, note, takenAt }) {
    const user_id = await this._uid(); if (!user_id) throw new Error('로그인 필요');
    const id = crypto.randomUUID(), path = `${user_id}/${pid}/${id}.jpg`;
    const up = await this.sb.storage.from('photos').upload(path, await dataUrlToBlob(dataUrl), { contentType: 'image/jpeg' }); if (up.error) throw up.error;
    const { data, error } = await this.sb.from('photos').insert({ id, project_id: pid, user_id, path, lat, lng, place_id: placeId, note: note || '', taken_at: takenAt ? new Date(takenAt).toISOString() : null }).select().single();
    if (error) { await this.sb.storage.from('photos').remove([path]); throw error; }
    await this.sb.from('projects').update({ updated_at: new Date().toISOString() }).eq('id', pid);
    return rowToPhoto(data);
  }
  async updatePhoto(pid, phid, patch) {
    const row = {}; if ('placeId' in patch) row.place_id = patch.placeId; if ('note' in patch) row.note = patch.note; if ('lat' in patch) { row.lat = patch.lat; row.lng = patch.lng; }
    const { error } = await this.sb.from('photos').update(row).eq('id', phid); if (error) throw error;
  }
  async deletePhoto(pid, phid) {
    const { data: r } = await this.sb.from('photos').select('path').eq('id', phid).maybeSingle();
    if (r?.path) await this.sb.storage.from('photos').remove([r.path]);
    const { error } = await this.sb.from('photos').delete().eq('id', phid); if (error) throw error;
  }
}

// 운영 경로 — 같은 출처의 supabase-js(vendor/, 한 파일 UMD)를 붙여 진짜 클라이언트로 연다
const loadScript = src => new Promise((ok, fail) => { const s = Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => fail(new Error(`불러오지 못했어요: ${src}`)) }); document.head.append(s); });
export async function connectSupabase() {
  if (!window.supabase?.createClient) await loadScript(new URL('../vendor/supabase-js-2.49.1.umd.js', import.meta.url).href);
  const { createClient } = window.supabase;
  return new SupabaseStore(createClient(SUPABASE.url, SUPABASE.anonKey), { back: location.origin + location.pathname });
}
