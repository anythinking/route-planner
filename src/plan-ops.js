// 플랜 고치기 — (상태, 도시, …) → setState 에 넘길 patch. 화면(DOM)·전역을 만지지 않아 node 에서 테스트한다.
// 미정(pool) = 고르긴 했는데 아직 어느 날에도 안 넣은 곳. 해시에 새 칸을 두지 않고 「p 에 있는데 o 에 없는 것」으로 센다.
import { plan } from './engine.js';
import { resolvePlaces } from './state.js';

// 날짜별 설정(ds) → 엔진의 perDay 꼴
export function perDay(st) { const out = {}; for (const [k, d] of Object.entries(st.ds || {})) out[k] = { dayStart: d.t, dayEnd: d.e, pref: d.v, start: d.s }; return out; }

// 지금 배정: 직접 정한 o가 있으면 그것, 없으면 자동 계획의 결과.
// pool = 날을 안 정하고 담은 곳(미정) — 직접 모드에서만 생긴다. 예전엔 활성 날에 밀어 넣었는데, 담을 때마다 멋대로 날이 정해져 나중에 다시 찾아 옮겨야 했다(11-15 영철)
export function assignment(st, city) {
  const places = resolvePlaces(st, city); const ids = places.map(p => p.id);
  if (st.o) {
    const days = st.o.map(d => d.filter(id => ids.includes(id)));
    while (days.length < st.d) days.push([]);
    const seen = new Set(days.flat());
    return { days, auto: false, dropped: [], pool: ids.filter(id => !seen.has(id)) };
  }
  if (!places.length) return { days: Array.from({ length: st.d }, () => []), auto: true, dropped: [], pool: [] };
  const start = st.s || { lat: city.center[0], lng: city.center[1] };
  const res = plan(places, { days: st.d, start, dayStart: st.t, dayEnd: st.e, pref: st.v, legs: st.l, perDay: perDay(st), algo: st.a });
  const days = res.days.map(d => d.stops.map(s => s.place.id)); while (days.length < st.d) days.push([]);
  return { days, auto: true, dropped: res.dropped.map(x => x.place.id), pool: [] };
}

// 직접 모드로 — 지금 자동 배정을 o로 굳힌다. 시간이 모자라 빠진 곳은 마지막 날에 붙인다
export function makeManual(st, city) {
  if (st.o) return st.o;
  const a = assignment(st, city); const days = a.days.map(d => [...d]);
  if (a.dropped.length) days[days.length - 1].push(...a.dropped);
  return days;
}

// 고르기·빼기 — 빼면 꼭 가기·고정 시각·배정에서도 빠진다.
// 담을 때 day 가 숫자면 그날로, 없으면 미정으로 둔다(미정이 생기려면 직접 모드여야 해서 지금 배정을 굳힌다)
export function togglePlace(st, city, id, { day = null } = {}) {
  const p = { ...st.p }, m = st.m.filter(x => x !== id), k = (st.k || []).filter(x => x !== id);
  const at = { ...st.at }; delete at[id];
  if (id in p) { delete p[id]; return { p, m, k, o: st.o ? st.o.map(d => d.filter(x => x !== id)) : null, at }; }
  const pl = city.places.find(x => x.id === id); if (!pl) return { p: st.p, m: st.m, o: st.o, at: st.at };
  p[id] = pl.default;
  const o = makeManual(st, city).map(d => d.filter(x => x !== id));
  while (o.length < st.d) o.push([]);
  if (day != null) o[Math.min(day, o.length - 1)].push(id);   // 날이 줄어든 뒤에도 없는 날이 생기지 않게
  return { p, m, o, at };
}

// 날에서 빼 미정으로 — 고른 적 없는 곳이면 고르면서. 도시에 없는 곳이면 null
export function toPool(st, city, id) {
  const o = makeManual(st, city).map(d => d.filter(x => x !== id));
  const p = { ...st.p };
  if (!id.startsWith('u') && !(id in p)) { const pl = city.places.find(x => x.id === id); if (!pl) return null; p[id] = pl.default; }
  return { p, o };
}

// id를 i일차로 꺼내 오기 — 고른 적 없는 장소면 고르면서. 도시에 없는 곳이면 null
function lift(st, city, id, i) {
  const o = makeManual(st, city).map(d => d.filter(x => x !== id)); while (o.length <= i) o.push([]);
  const p = { ...st.p };
  if (!id.startsWith('u') && !(id in p)) { const pl = city.places.find(x => x.id === id); if (!pl) return null; p[id] = pl.default; }
  return { p, o };
}
// id 를 i일차의 역 refId 앞(before=true)이나 뒤에 끼운다 — 끌어 놓기와 「옮기기」가 같이 쓴다. 기준 역이 없으면 맨 뒤
export function moveTo(st, city, id, i, refId, before) {
  const r = lift(st, city, id, i); if (!r) return null;
  const at = r.o[i].indexOf(refId); r.o[i].splice(at < 0 ? r.o[i].length : at + (before ? 0 : 1), 0, id);
  return r;
}
// id 를 i일차 맨 뒤로
export function dropToDay(st, city, id, i) {
  const r = lift(st, city, id, i); if (!r) return null;
  r.o[i].push(id); return r;
}

// 미정을 날짜별로 나눠 담기 — 이미 날에 들어간 곳은 그대로 두고 미정만 나눈다(나누는 방법은 st.a).
// 시간이 모자라 못 들어간 곳은 미정에 남는다. 미정이 없으면 null
export function spreadPool(st, city) {
  const a = assignment(st, city); if (!a.pool.length) return null;
  const byId = new Map(resolvePlaces(st, city).map(p => [p.id, p]));
  const pool = a.pool.map(id => byId.get(id)).filter(Boolean); if (!pool.length) return null;
  const start = st.s || { lat: city.center[0], lng: city.center[1] };
  const res = plan(pool, { days: st.d, start, dayStart: st.t, dayEnd: st.e, pref: st.v, legs: st.l, perDay: perDay(st), algo: st.a });
  const days = a.days.map(d => [...d]);
  res.days.forEach((d, i) => { while (days.length <= i) days.push([]); days[i].push(...d.stops.map(s => s.place.id)); });
  return { o: days, left: res.dropped.map(x => x.place.id) };
}

// i일차 빼기 — 그날 장소는 앞날로(첫날이면 다음 날 앞에). n = 지금 보이는 날 수(배정이 일수보다 길 수 있다)
export function removeDay(st, city, i, n = st.d) {
  const o = makeManual(st, city).map(d => [...d]); while (o.length < n) o.push([]);
  if (i === 0) o[1] = [...o[0], ...(o[1] || [])]; else o[i - 1].push(...o[i]);
  o.splice(i, 1);
  return { d: Math.max(1, st.d - 1), o };
}

// i일차만 다르게 — patch의 null은 그 덮어쓰기를 지운다
export function setDay(st, i, patch) {
  const ds = { ...(st.ds || {}) }; const cur = { ...(ds[i] || {}), ...patch };
  for (const k of Object.keys(cur)) if (cur[k] == null) delete cur[k];
  if (Object.keys(cur).length) ds[i] = cur; else delete ds[i];
  return { ds: Object.keys(ds).length ? ds : null };
}

// 볼록 껍질 — 구역 테두리용. [lat,lng] 점들, 둘 이하면 그대로
export function hull(pts) {
  const P = [...pts].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  if (P.length < 3) return P;
  const cross = (o, a, b) => (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);
  const lower = []; for (const p of P) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p); }
  const upper = []; for (const p of [...P].reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
