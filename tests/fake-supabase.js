// supabase-js 흉내 — 호출을 적어 두고, 미리 넣어 둔 답을 돌려준다. SupabaseStore 단위 테스트용.
//   const sb = fakeSupabase({ user: { id: 'u1' } });
//   sb.answer('projects', 'update', { data: [], error: null });   // 다음 projects update 의 답
//   sb.calls → [{ table, op, row, filters: [['eq','id','a'], …], cols }]
export function fakeSupabase({ user = { id: 'u1', email: 'a@b.c', user_metadata: {} } } = {}) {
  const calls = [], queue = {};
  const answer = (table, op, res) => { (queue[`${table}.${op}`] ||= []).push(res); };
  const next = (table, op) => queue[`${table}.${op}`]?.shift() ?? { data: op === 'select' ? [] : null, error: null };
  const from = table => {
    const c = { table, op: 'select', row: null, filters: [], cols: null }; calls.push(c);
    const b = {
      select(cols) { if (c.op === 'select') c.cols = cols ?? '*'; else c.returning = cols ?? '*'; return b; },
      insert(row) { c.op = 'insert'; c.row = row; return b; },
      update(row) { c.op = 'update'; c.row = row; return b; },
      delete() { c.op = 'delete'; return b; },
      upsert(row) { c.op = 'upsert'; c.row = row; return b; },
      eq(k, v) { c.filters.push(['eq', k, v]); return b; }, in(k, v) { c.filters.push(['in', k, v]); return b; },
      order() { return b; }, limit() { return b; },
      single() { c.single = true; return b; }, maybeSingle() { c.single = true; return b; },
      then(ok, bad) { const r = next(table, c.op); const out = c.single && Array.isArray(r.data) ? { ...r, data: r.data[0] ?? null } : r; return Promise.resolve(out).then(ok, bad); },
    };
    return b;
  };
  const storageCalls = [];
  const storage = { from: bucket => ({
    upload: async (path) => { storageCalls.push(['upload', bucket, path]); return next('storage', 'upload'); },
    remove: async (paths) => { storageCalls.push(['remove', bucket, paths]); return { data: null, error: null }; },
    list: async (prefix) => { storageCalls.push(['list', bucket, prefix]); return next('storage', 'list'); },
    createSignedUrls: async (paths) => ({ data: paths.map(p => ({ path: p, signedUrl: 'https://signed/' + p })), error: null }),
    createSignedUrl: async (p) => ({ data: { signedUrl: 'https://signed/' + p }, error: null }),
  }) };
  const rpcCalls = [];
  const auth = {
    onAuthStateChange(fn) { auth._fn = fn; return { data: { subscription: { unsubscribe() {} } } }; },
    getUser: async () => ({ data: { user } }), getSession: async () => ({ data: { session: user ? { user, access_token: 't' } : null } }),
    updateUser: async () => ({ error: null }), signOut: async () => ({ error: null }),
  };
  return { from, storage, auth, rpc: async (name, args) => { rpcCalls.push([name, args]); return next('rpc', name); }, answer, calls, storageCalls, rpcCalls };
}
