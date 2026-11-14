// 저장소 — 계정·여행(프로젝트)·살 것·사진·공유. 화면은 이 메서드만 쓴다(구현의 속 — Supabase 클라이언트 등 — 을 만지지 않는다).
//   kind ('local' | 'supabase') · onChange (계정 상태가 바뀌면 부른다 — 화면이 넣는다)
//   계정  user() · signIn(opts) · signUp(opts) · resetPassword(email) · signOut({wipe}) · deleteAccount() · accountImpact() · updateUser({name, prefs, password}) · accessToken() · myId()
//   여행  listProjects() · listPublic(limit) · getProject(id) · createProject({name, city, hash}) · updateProject(id, patch, {expect}) · deleteProject(id)
//   공유  listMembers(pid) · createInvite(pid, role) · acceptInvite(token, name) · removeMember(pid, uid)
//   사진  addPhoto(pid, {dataUrl, lat, lng, placeId, note, takenAt}) · updatePhoto(pid, phid, patch) · deletePhoto(pid, phid)
// LocalStore는 브라우저 안에만 남는다(이 기기, 이 브라우저). SupabaseStore(store-supabase.js)가 같은 메서드로 계정 서버에 둔다.
// moveTrips(from, to) — 한 저장소의 여행을 다른 저장소로 옮긴다(브라우저 저장 → 계정).

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export class LocalStore {
  constructor(storage = globalThis.localStorage) { this.s = storage; this.kind = 'local'; }
  _get(k, def) { try { const v = this.s.getItem(k); return v == null ? def : JSON.parse(v); } catch { return def; } }
  _set(k, v) { this.s.setItem(k, JSON.stringify(v)); }
  _key() { return 'rp.projects.local'; }

  async user() { return this._get('rp.user', null); }
  async signIn({ name }) { const u = { id: 'local', name: String(name || '').trim().slice(0, 40) || '나' }; this._set('rp.user', u); return u; }
  // wipe = 이 브라우저에 남은 여행·준비물 체크(rp. 로 시작하는 저장)까지 전부 지운다
  async signOut({ wipe = false } = {}) {
    this.s.removeItem('rp.user'); if (!wipe) return;
    for (let i = (this.s.length ?? 0) - 1; i >= 0; i--) { const k = this.s.key(i); if (k?.startsWith('rp.')) this.s.removeItem(k); }
  }
  async accessToken() { return null; }
  async signUp({ name }) { return this.signIn({ name }); }
  async resetPassword() { throw new Error('브라우저 저장에는 비밀번호가 없어요'); }
  async deleteAccount() { this.s.removeItem(this._key()); this.s.removeItem('rp.user'); }
  // { name?, prefs?, password? } — 로컬은 비밀번호가 없다
  async updateUser(patch) {
    const u = await this.user(); if (!u) return null;
    const next = { ...u }; if (patch.name != null) next.name = String(patch.name).trim().slice(0, 40) || u.name; if (patch.prefs) next.prefs = { ...(u.prefs || {}), ...patch.prefs };
    this._set('rp.user', next); return next;
  }

  async listProjects() { return this._get(this._key(), []).sort((a, b) => b.updatedAt - a.updatedAt); }
  async getProject(id) { return this._get(this._key(), []).find(p => p.id === id) || null; }
  async createProject({ name, city, hash }) {
    const now = Date.now();
    const p = { id: uid(), name: String(name || '').slice(0, 60) || '이름 없는 여행', city, hash: hash || '', shopping: [], packing: {}, photos: [], ownerId: 'local', visibility: 'private', edits: {}, createdAt: now, updatedAt: now };
    this._set(this._key(), [...this._get(this._key(), []), p]); return p;
  }
  async updateProject(id, patch) {
    const all = this._get(this._key(), []); const i = all.findIndex(p => p.id === id); if (i < 0) return null;
    all[i] = { ...all[i], ...patch, id, updatedAt: Date.now() }; this._set(this._key(), all); return all[i];
  }
  // 공유 — 브라우저 저장엔 다른 사람이 없다
  async myId() { return 'local'; }
  async listMembers() { return []; }
  async accountImpact() { return { sharedTrips: 0 }; }
  async createInvite() { return null; }
  async acceptInvite() { throw new Error('브라우저 저장에선 초대를 받을 수 없어요'); }
  async removeMember() {}
  async listPublic() { return []; }
  async deleteProject(id) { this._set(this._key(), this._get(this._key(), []).filter(p => p.id !== id)); }

  async addPhoto(pid, ph) {
    const p = await this.getProject(pid); if (!p) return null;
    const rec = { id: uid(), takenAt: null, ...ph, createdAt: Date.now() };
    await this.updateProject(pid, { photos: [...p.photos, rec] }); return rec;
  }
  async updatePhoto(pid, phid, patch) {
    const p = await this.getProject(pid); if (!p) return null;
    await this.updateProject(pid, { photos: p.photos.map(x => x.id === phid ? { ...x, ...patch, id: phid } : x) });
  }
  async deletePhoto(pid, phid) {
    const p = await this.getProject(pid); if (!p) return;
    await this.updateProject(pid, { photos: p.photos.filter(x => x.id !== phid) });
  }
}

// 이 브라우저에만 있던 여행을 계정으로 옮긴다 — 하나씩 만들고(살 것·준비물·사진까지) 다 옮겨진 것만 브라우저에서 지운다. 옮긴 수를 돌려준다
export async function moveTrips(from, to) {
  let n = 0;
  for (const p of [...await from.listProjects()].reverse()) {   // 오래된 것부터 — 계정 목록의 순서가 브라우저와 같게
    const q = await to.createProject({ name: p.name, city: p.city, hash: p.hash });
    if (p.shopping?.length || Object.keys(p.packing || {}).length) await to.updateProject(q.id, { shopping: p.shopping || [], packing: p.packing || {} });
    for (const ph of p.photos || []) if (ph.dataUrl) await to.addPhoto(q.id, { dataUrl: ph.dataUrl, lat: ph.lat, lng: ph.lng, placeId: ph.placeId, note: ph.note, takenAt: ph.takenAt });
    await from.deleteProject(p.id); n++;
  }
  return n;
}
