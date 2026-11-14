// 상태를 기억하는 supabase-js 흉내 — 표와 저장소가 메모리에 있다. 계약 테스트용(답을 미리 넣는 fake-supabase.js 와 다르다).
// SupabaseStore 가 쓰는 만큼만 흉내 낸다: select(열·photos(id) 끼우기)·insert·update·delete, eq·in·order·limit·single·maybeSingle.
//   const sb = memorySupabase({ user: { id: 'u1' } });  sb.tables.projects → 행 배열 · sb.files → Set(경로)
//   두 사람이 같은 서버를 쓰게 하려면 db 를 나눠 준다: const b = memorySupabase({ user: { id: 'u2' }, db: a.db })
export function memorySupabase({ user = { id: 'u1', email: 'a@b.c', user_metadata: {} }, db = { tables: { projects: [], photos: [], project_members: [], project_invites: [] }, files: new Set() } } = {}) {
  const { tables, files } = db;
  let clock = Date.parse('2026-11-14T00:00:00Z');
  const now = () => new Date(clock += 1000).toISOString();
  const DEFAULTS = { projects: () => ({ id: crypto.randomUUID(), shopping: [], packing: {}, edits: {}, visibility: 'private', last_edited_by: null, version: 1, created_at: now(), updated_at: now() }), photos: () => ({ created_at: now() }) };
  const from = table => {
    let op = 'select', row = null, cols = '*', single = false, ret = false; const filters = [];
    const match = r => filters.every(([k, f, v]) => k === 'eq' ? r[f] === v : v.includes(r[f]));
    const shape = r => { const out = { ...r }; if (/photos\(id\)/.test(cols)) out.photos = tables.photos.filter(p => p.project_id === r.id).map(p => ({ id: p.id })); return out; };
    const run = () => {
      const T = tables[table];
      if (op === 'insert') { const r = { ...(DEFAULTS[table]?.() || {}), ...row }; T.push(r); return [r]; }
      if (op === 'update') { const hit = T.filter(match); for (const r of hit) { Object.assign(r, row); if (table === 'projects') r.version += 1; } return hit; }
      if (op === 'delete') { const hit = T.filter(match); tables[table] = T.filter(r => !match(r)); if (table === 'projects') tables.photos = tables.photos.filter(p => !hit.some(h => h.id === p.project_id)); return hit; }
      return T.filter(match).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    };
    const b = {
      select(c) { if (op === 'select') cols = c ?? '*'; else ret = true; return b; },
      insert(r) { op = 'insert'; row = r; return b; }, update(r) { op = 'update'; row = r; return b; }, delete() { op = 'delete'; return b; },
      eq(k, v) { filters.push(['eq', k, v]); return b; }, in(k, v) { filters.push(['in', k, v]); return b; },
      order() { return b; }, limit() { return b; }, single() { single = true; return b; }, maybeSingle() { single = true; return b; },
      then(ok, bad) {
        const rows = run().map(r => structuredClone(shape(r)));
        const data = op !== 'select' && !ret ? null : single ? rows[0] ?? null : rows;
        return Promise.resolve({ data, error: null }).then(ok, bad);
      },
    };
    return b;
  };
  const storage = { from: () => ({
    upload: async path => { files.add(path); return { data: { path }, error: null }; },
    remove: async paths => { for (const p of paths) files.delete(p); return { data: null, error: null }; },
    list: async (prefix, { limit = 100, offset = 0 } = {}) => {   // 한 단계를 한 쪽씩 — 폴더는 id 가 null (supabase-js 와 같다)
      const seen = new Map(); for (const p of files) if (p.startsWith(prefix + '/')) { const [name, ...rest] = p.slice(prefix.length + 1).split('/'); seen.set(name, rest.length ? null : name); }
      return { data: [...seen].map(([name, id]) => ({ name, id })).slice(offset, offset + limit), error: null };
    },
    createSignedUrls: async paths => ({ data: paths.map(p => ({ path: p, signedUrl: 'https://signed/' + p })), error: null }),
  }) };
  const auth = {
    onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
    getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: user ? { user, access_token: 't' } : null } }),
    updateUser: async () => ({ error: null }), signOut: async () => ({ error: null }),
  };
  // 탈퇴 함수 — 내 여행·멤버 자리·사진 행을 지운다(표는 연쇄 삭제). 저장소 파일은 지우지 않는다(실제 서버도 그렇다)
  const rpc = async (name, args) => {
    if (name === 'delete_my_account' && !args?.dry) { const mine = tables.projects.filter(p => p.user_id === user.id).map(p => p.id); tables.projects = tables.projects.filter(p => p.user_id !== user.id); tables.photos = tables.photos.filter(p => p.user_id !== user.id && !mine.includes(p.project_id)); tables.project_members = tables.project_members.filter(m => m.user_id !== user.id && !mine.includes(m.project_id)); }
    return { data: null, error: null };
  };
  return { from, storage, auth, rpc, tables, files, db };
}
