# vendor — 같은 출처에서 내주는 외부 라이브러리

CDN 이 오염돼도 이 사이트의 스크립트가 바뀌지 않게, 쓰는 라이브러리를 받은 그대로 여기에 둔다. 파일 이름에 버전이 들어 있어 버전을 올리면 이름이 바뀐다(캐시에 옛 파일이 남아도 섞이지 않는다). 내용을 고치지 않는다 — 올릴 때는 새 버전을 받아 sha256 을 다시 적는다.

| 파일 | 버전 | 받은 곳 | sha256 | 바이트 | 라이선스 |
|---|---|---|---|---|---|
| `maplibre-gl-4.7.1.js` | maplibre-gl 4.7.1 | https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js | `be9633c4d870e26fb37f1cfe5c5a77181667114003ea16207ac7850d8da8add1` | 803086 | BSD-3-Clause |
| `maplibre-gl-4.7.1.css` | maplibre-gl 4.7.1 | https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css | `576b085fdd9487a65a19215328c1e086c07ce5bf6da09b666b3806d3d008dae9` | 65534 | BSD-3-Clause |
| `suncalc-1.9.0.min.js` | suncalc 1.9.0 | https://cdnjs.cloudflare.com/ajax/libs/suncalc/1.9.0/suncalc.min.js | `e2fb13a92012f51a55bcdede7a774dd40afec7929c7ac062c3276159b7ab7d63` | 3088 | BSD-2-Clause |
| `exifr-7.1.3-lite.umd.js` | exifr 7.1.3 (lite) | https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/lite.umd.js | `530dbaef11cd9d4d65f108abc159b113580eb3dbd7bc69cd1364e25dd40413f9` | 45779 | MIT |
| `supabase-js-2.49.1.umd.js` | @supabase/supabase-js 2.49.1 | npm 패키지 `@supabase/supabase-js@2.49.1` 의 `dist/umd/supabase.js` | `fcbf015d9a51eb5f481bcbf4248fdf9d61401d6317d08a9fb09af7d71896a395` | 112614 | MIT |

## supabase-js 는 왜 UMD 인가

jsDelivr 의 `+esm` 은 한 파일이 아니다 — `@supabase/functions-js`·`postgrest-js`·`realtime-js`·`storage-js`·`auth-js`·`node-fetch` 의 `+esm` 을 jsDelivr 에서 다시 불러오고, jsDelivr 가 그때그때 만드는 파일이라 SRI 도 걸 수 없다. npm 패키지의 `dist/umd/supabase.js` 는 이 전부가 들어간 한 파일이라 그것을 쓴다. `src/store-supabase.js` 의 `connectSupabase()` 가 `<script>` 로 붙여 `window.supabase.createClient` 를 쓴다.

같은 패키지의 `dist/umd/591.supabase.js` 는 넣지 않았다 — 브라우저에 `WebSocket` 이 없을 때만 불러오는 Node 용 `ws` 자리(부르면 오류를 던지는 것뿐)이고, 이 앱은 realtime 을 쓰지 않는다.

## 여기 없는 것

- 글꼴 Wanted Sans(`cdn.jsdelivr.net/gh/wanteddev/wanted-sans@v1.0.3/…/WantedSansVariable.min.css`) 는 CDN 그대로다. css 46 KB 에 woff2 조각 92개(합계 약 2.3 MB)라 저장소에 넣기엔 크고, 스크립트가 아니라 글꼴이라 오염돼도 계정을 넘길 길이 없다. CSP 에서 그 출처는 `style-src`·`font-src` 로만 연다. 오프라인이면 시스템 글꼴로 떨어진다.
