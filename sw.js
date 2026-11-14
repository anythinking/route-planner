// 오프라인용 service worker — index.html 이 sw.js?v=<importmap 버전> 으로 등록한다.
// · 캐시 이름에 그 버전이 들어간다(algotrip-v<버전>). 새 배포면 등록 주소가 바뀌어 새 SW 가 깔리고, 켜질 때 다른 버전 캐시를 지운다.
// · 모듈은 importmap 이 붙인 ?v= 까지 주소 그대로 찾는다(ignoreSearch 안 함) — 옛 버전 모듈이 새 화면에 섞이지 않는다.
// · ?v= 붙은 것과 vendor/(파일 이름에 버전)는 캐시 먼저, 나머지 같은 출처(index.html·data/*.json·assets/)는 네트워크 먼저·끊기면 캐시.
// · 로컬 개발(localhost)에선 전부 네트워크 먼저 — 고친 파일이 바로 보인다(등록 자체도 rp.sw=1 일 때만).
// · 지도 타일(tiles.openfreemap.org)은 본 것만 따로(algotrip-tiles) 담고 TILE_MAX 개를 넘으면 오래된 것부터 버린다.
// · 계정 서버·검색 서버 요청은 건드리지 않는다.
const VERSION = new URL(self.location.href).searchParams.get('v') || '0';
const CACHE = `algotrip-v${VERSION}`;
const TILES = 'algotrip-tiles';
const TILE_MAX = 1500;
const TILE_ORIGIN = 'https://tiles.openfreemap.org';
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(self.location.hostname);
const ROOT = new URL('./', self.location.href).href;

// 이 버전의 index.html 이 가리키는 것(모듈·vendor·도시 목록) + 도시 데이터 전부
async function shell() {
  const html = await (await fetch(ROOT + 'index.html', { cache: 'no-store' })).text();
  if ((html.match(/\?v=(\d+)/) || [])[1] !== VERSION) return [];      // 그사이 새 배포가 나왔다 — 그 버전 SW 가 담는다
  const refs = new Set(['./', 'index.html', 'manifest.webmanifest', 'data/packing.json']);
  for (const m of html.matchAll(/(?:href|src)="((?:src|vendor|data)\/[^"]+)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/"\.\/(src\/[^"]+\?v=\d+)"/g)) refs.add(m[1]);
  const index = await (await fetch(ROOT + `data/cities.json?v=${VERSION}`)).json().catch(() => ({}));
  for (const id of Object.keys(index.cities || {})) refs.add(`data/${id}.json`);
  return [...refs];
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all((await shell().catch(() => [])).map(u => c.add(u).catch(() => {})));   // 하나 못 받아도 나머지는 담는다
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('algotrip-v') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function put(name, req, res) {
  if (!res.ok && res.type !== 'opaque') return res;
  if (name !== TILES && !(await caches.keys()).includes(name)) return res;   // 새 버전이 이 캐시를 지웠다 — 끝나 가는 옛 SW 가 되살리지 않게
  const c = await caches.open(name);
  await c.put(req, res.clone());
  if (name === TILES) { const keys = await c.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - TILE_MAX))) await c.delete(k); }
  return res;
}
async function cacheFirst(name, req) {
  return (await caches.match(req, { cacheName: name })) || put(name, req, await fetch(req));
}
async function networkFirst(name, req, nav) {
  try { return await put(name, req, await fetch(req)); }
  catch (err) {
    const hit = await caches.match(req, { cacheName: name }) || (nav && (await caches.match(ROOT + 'index.html', { cacheName: name }) || await caches.match(ROOT, { cacheName: name })));
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === TILE_ORIGIN) { e.respondWith(url.pathname.startsWith('/styles/') ? networkFirst(TILES, req) : cacheFirst(TILES, req)); return; }
  if (!url.href.startsWith(ROOT) || url.pathname.startsWith(new URL('api/', ROOT).pathname)) return;
  const nav = req.mode === 'navigate' && (url.pathname === new URL(ROOT).pathname || url.href.startsWith(ROOT + 'index.html'));   // 앱 화면만 — 다른 문서는 그대로
  const immutable = !LOCAL && req.mode !== 'navigate' && (url.searchParams.has('v') || url.pathname.startsWith(new URL('vendor/', ROOT).pathname));
  e.respondWith(immutable ? cacheFirst(CACHE, req) : networkFirst(CACHE, nav ? new Request(ROOT + 'index.html') : req, nav));
});
