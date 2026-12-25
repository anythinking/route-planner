// URL 해시 ↔ 상태. 저장소 없음: 링크가 곧 저장.
// v: 기본 이동수단(transit|taxi) · l: 구간 덮어쓰기 {'from>to': 'walk'|'metro'|'taxi'|분} · o: 직접 정한 날짜·순서 [[id,...],...] | null
// k: 확정한 장소 id — 담긴 것은 후보, 확정은 그중 정한 것 · f: 1이면 확정만 노선·시간·지도에 넣는다(후보는 목록에만). m(꼭 가기)은 우선순위라 따로 둔다
export const DEFAULTS = { c: 'london', d: 3, t: 570, e: 1140, s: null, p: {}, m: [], u: [], v: 'transit', l: {}, o: null, tab: 'plan', pr: null, dt: null, ds: null, lg: 0, a: 'area', at: {}, k: [], f: 0 };
// a: 자동으로 나누는 방법 — area(지역별) · route(한붓그리기) · even(균등) · priority(순위 우선). 직접 배정(o)이 있으면 안 쓴다
export const ALGO_KEYS = ['area', 'route', 'even', 'priority'];
// 여행(project.hash)은 도시 구간(플랜 해시) 여러 개를 줄바꿈으로 잇는다 — 런던→파리 같은 여행
export const legsOf = h => { const l = String(h || '').split('\n').filter(Boolean); return l.length ? l : ['']; };
export const withLeg = (h, i, leg) => { const l = legsOf(h); l[i] = leg; return l.join('\n'); };
export const TABS = ['home', 'plan', 'guide', 'mine'];   // 홈 · 플랜 · 가이드(준비물·사진·기념품) · 내 여행
export const PAGES = ['privacy', 'terms', 'notfound'];   // 탭 줄엔 없는 문서 쪽 (404 포함)
const OLD_TABS = { pack: 'guide', photo: 'guide', gift: 'guide' };   // 옛 링크
const ID = /^[a-z0-9_]+$/, MODES = ['walk', 'metro', 'taxi'];

export function encode(st) {
  const q = new URLSearchParams();
  q.set('c', st.c); q.set('d', st.d); q.set('t', st.t); q.set('e', st.e);
  if (st.s) q.set('s', `${st.s.lat.toFixed(5)},${st.s.lng.toFixed(5)}`);
  const ids = Object.keys(st.p).sort();
  if (ids.length) q.set('p', ids.map(id => `${id}:${st.p[id]}`).join(','));
  if (st.m.length) q.set('m', [...st.m].sort().join(','));
  if (st.k?.length) q.set('k', [...st.k].sort().join(','));
  if (st.f) q.set('f', '1');
  const atk = Object.keys(st.at || {}).sort();
  if (atk.length) q.set('at', atk.map(id => `${id}:${st.at[id]}`).join(','));
  if (st.u.length) q.set('u', st.u.map(x => [x.name, x.lat.toFixed(5), x.lng.toFixed(5), x.min, ...(x.kind && x.kind !== 'sight' ? [x.kind] : [])].join('~')).join('|'));
  if (st.v === 'taxi') q.set('v', 'taxi');
  if (st.a && st.a !== 'area') q.set('a', st.a);
  const lk = Object.keys(st.l || {}).sort();
  if (lk.length) q.set('l', lk.map(k => `${k}:${st.l[k]}`).join(','));
  if (st.o && st.o.length) q.set('o', st.o.map(ids => ids.join(',')).join('|'));
  if (st.tab && st.tab !== 'plan') q.set('tab', st.tab);
  if (st.pr) q.set('pr', st.pr);
  if (st.lg > 0) q.set('lg', st.lg);
  if (st.dt) q.set('dt', st.dt);
  // 날짜별 설정: ds=0:t600,e1200,vtaxi,s48.85|2.34;2:t540
  const dsk = Object.keys(st.ds || {}).filter(k => st.ds[k] && Object.keys(st.ds[k]).length).sort((a, b) => a - b);
  if (dsk.length) q.set('ds', dsk.map(k => { const d = st.ds[k]; const parts = []; if (d.t != null) parts.push('t' + d.t); if (d.e != null) parts.push('e' + d.e); if (d.v) parts.push('v' + d.v); if (d.s) parts.push(`s${d.s.lat.toFixed(5)}|${d.s.lng.toFixed(5)}`); return `${k}:${parts.join(',')}`; }).join(';'));
  return q.toString();
}

export function decode(hash) {
  const st = structuredClone(DEFAULTS);
  let q;
  try { q = new URLSearchParams((hash || '').replace(/^#/, '').split('#')[0]); } catch { return st; }   // 로그인 메일이 뒤에 붙인 #토큰은 계정 쪽 몫
  const int = (k, lo, hi, def) => {
    if (!q.has(k)) return def;
    const v = Number(q.get(k));
    return Number.isInteger(v) && v >= lo && v <= hi ? v : NaN;
  };
  const d = int('d', 1, 10, st.d), t = int('t', 0, 1439, st.t), e = int('e', 1, 1440, st.e);
  if ([d, t, e].some(Number.isNaN)) return structuredClone(DEFAULTS);
  st.d = d; st.t = t; st.e = e;
  if (st.e <= st.t) { st.t = DEFAULTS.t; st.e = DEFAULTS.e; }
  if (q.get('c')) st.c = q.get('c');
  const s = (q.get('s') || '').split(',');
  if (s.length === 2 && s.every(x => x !== '' && Number.isFinite(+x))) st.s = { lat: +s[0], lng: +s[1] };
  for (const tok of (q.get('p') || '').split(',').filter(Boolean)) {
    const [id, o] = tok.split(':');
    if (/^[a-z0-9_]+$/.test(id) && !Object.hasOwn(Object.prototype, id) && !(id in Object.prototype))
      st.p[id] = Math.max(0, parseInt(o) || 0);
  }
  st.m = (q.get('m') || '').split(',').filter(id => Object.hasOwn(st.p, id));
  st.k = (q.get('k') || '').split(',').filter(id => Object.hasOwn(st.p, id));
  st.f = q.get('f') === '1' ? 1 : 0;
  for (const tok of (q.get('at') || '').split(',').filter(Boolean)) {   // 이 시각부터 — 분(0~1439)
    const [id, v] = tok.split(':'); const n = parseInt(v);
    if (ID.test(id) && !(id in Object.prototype) && Number.isInteger(n) && n >= 0 && n < 1440) st.at[id] = n;
  }
  for (const tok of (q.get('u') || '').split('|').filter(Boolean)) {
    const [name, lat, lng, min, kind] = tok.split('~');
    if (name && Number.isFinite(+lat) && Number.isFinite(+lng) && parseInt(min) > 0)
      st.u.push({ name, lat: +lat, lng: +lng, min: parseInt(min), ...(/^[a-z]+$/.test(kind || '') && kind !== 'sight' ? { kind } : {}) });   // kind: 내 장소의 종류(food·clinic·stay…) — 없으면 명소
  }
  if (q.get('v') === 'taxi') st.v = 'taxi';
  if (ALGO_KEYS.includes(q.get('a'))) st.a = q.get('a');
  for (const tok of (q.get('l') || '').split(',').filter(Boolean)) {
    const i = tok.lastIndexOf(':'); if (i < 0) continue;
    const key = tok.slice(0, i), val = tok.slice(i + 1);
    const [from, to] = key.split('>');
    if (!ID.test(from) || !ID.test(to)) continue;
    if (MODES.includes(val)) st.l[key] = val;
    else if (/^\d+$/.test(val) && parseInt(val) > 0) st.l[key] = parseInt(val);
  }
  if (q.get('o')) {
    const days = q.get('o').split('|').map(d => d.split(',').filter(id => ID.test(id)));   // 빈 날도 자리로 남긴다
    st.o = days.some(d => d.length) ? days : null;
  }
  const tab = OLD_TABS[q.get('tab')] || q.get('tab');
  if (TABS.includes(tab) || PAGES.includes(tab) || tab === 'account') st.tab = tab;   // account = 내 계정 (탭 줄엔 없다)
  else if (tab) st.tab = 'notfound';
  if (/^[A-Za-z0-9_-]{1,40}$/.test(q.get('pr') || '')) st.pr = q.get('pr');
  if (/^[1-9]$/.test(q.get('lg') || '')) st.lg = Number(q.get('lg'));
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('dt') || '') && !Number.isNaN(Date.parse(q.get('dt')))) st.dt = q.get('dt');
  if (q.get('ds')) {
    const ds = {}; let ok = true;
    for (const tok of q.get('ds').split(';').filter(Boolean)) {
      const [k, rest] = tok.split(':'); if (!/^\d$/.test(k) || rest == null) { ok = false; break; }
      const d = {};
      for (const part of rest.split(',').filter(Boolean)) {
        const key = part[0], val = part.slice(1);
        if (key === 't' || key === 'e') { const n = Number(val); if (!Number.isInteger(n) || n < 0 || n > 1440) { ok = false; break; } d[key] = n; }
        else if (key === 'v') { if (!['transit', 'taxi'].includes(val)) { ok = false; break; } d.v = val; }
        else if (key === 's') { const [la, ln] = val.split('|').map(Number); if (!Number.isFinite(la) || !Number.isFinite(ln)) { ok = false; break; } d.s = { lat: la, lng: ln }; }
        else { ok = false; break; }
      }
      if (!ok) break; if (Object.keys(d).length) ds[k] = d;
    }
    st.ds = ok && Object.keys(ds).length ? ds : null;
  }
  return st;
}

// 여행에 저장하는 플랜 해시 — 화면 상태(탭·열린 여행·구간 번호)는 뺀다. 여행에 저장하는 길은 전부 이것을 쓴다
export const planHash = st => encode({ ...st, tab: 'plan', pr: null, lg: 0 });

// 해시 상태 + 도시 데이터 → 엔진 입력. 모르는 id 버림, opt 클램프, 사용자 장소는 must.
export function resolvePlaces(st, city) {
  const out = [];
  for (const place of [...city.places].sort((a, b) => a.id < b.id ? -1 : 1)) {
    if (!Object.hasOwn(st.p, place.id)) continue;
    const opt = Math.min(st.p[place.id], place.opts.length - 1);
    out.push({ ...place, opt, must: st.m.includes(place.id), fixed: (st.k || []).includes(place.id), at: st.at?.[place.id] });
  }
  st.u.forEach((u, i) => out.push({
    id: `u${i}`, name: u.name, lat: u.lat, lng: u.lng, weight: 1,
    opts: [{ label: '머물기', min: u.min }], opt: 0, must: true, fixed: true, user: true, kind: u.kind || 'sight', at: st.at?.[`u${i}`],
  }));
  return out;
}

// 새 플랜 — 도시만 정해진 빈 상태. 계정의 기본 설정(하루 시간·이동수단)으로 시작하고, 도시가 정한 이동수단(세부 = 택시)이 있으면 그쪽이 이긴다
export function freshPlan(cityId, { prefs = {}, cityPref } = {}) {
  const p = prefs || {};
  return { c: cityId, d: DEFAULTS.d, t: p.t ?? DEFAULTS.t, e: p.e ?? DEFAULTS.e, v: cityPref || p.v || DEFAULTS.v, s: null, p: {}, m: [], u: [], l: {}, o: null, ds: null, at: {}, dt: null, lg: 0, a: DEFAULTS.a, pr: null, tab: 'plan', k: [], f: 0 };
}

// 내 장소 i번을 뺀다 — id가 순번(u0, u1…)이라 뒤 번호를 하나씩 당기고, 고정 시각(at)·구간 설정(l)·직접 배정(o)도 같이 옮긴다
export function removeUserPlace(st, i) {
  const map = id => { const m = /^u(\d+)$/.exec(id); if (!m) return id; const j = Number(m[1]); return j === i ? null : j > i ? `u${j - 1}` : id; };
  const at = {}; for (const [k, v] of Object.entries(st.at || {})) { const n = map(k); if (n) at[n] = v; }
  const l = {}; for (const [k, v] of Object.entries(st.l || {})) { const [a, b] = k.split('>').map(map); if (a && b) l[`${a}>${b}`] = v; }
  const o = st.o ? st.o.map(d => d.map(map).filter(Boolean)) : null;
  return { u: st.u.filter((_, j) => j !== i), at, l, o };
}
