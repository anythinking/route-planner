// AlgoTrip — 플랜 대화 (Supabase Edge Function, Deno)
// 브라우저가 로그인 토큰과 함께 { city: {id, name}, state, messages } 를 보내면 Claude에게 넘겨
// { reply, apply } 를 돌려준다. apply 는 화면이 그대로 적용할 수 있는 상태 조각이다.
// 장소 목록은 클라이언트가 보낸 것을 믿지 않고, 사이트의 data/<city>.json 을 직접 읽어 id 로 대조한다(places 필드는 무시한다).
// 비밀: ANTHROPIC_API_KEY (Supabase → Edge Functions → Secrets). 브라우저엔 절대 안 간다.
// 상한 검사에 0005_ai_usage.sql 의 public.ai_usage_hit 을 쓴다(service_role 로 부른다 — SUPABASE_SERVICE_ROLE_KEY 는 함수 환경에 기본으로 있다).
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = "claude-sonnet-5-5";
const DAILY_LIMIT = 30;                 // 사용자 한 명이 하루(UTC)에 부를 수 있는 횟수
const MAX_BODY_BYTES = 64 * 1024;       // 요청 본문 상한
const SITE = "https://anythinking.github.io/route-planner";
const ORIGIN_OK = /^(https:\/\/anythinking\.github\.io|http:\/\/localhost(:\d+)?|http:\/\/127\.0\.0\.1(:\d+)?)$/;
const CITY_ID = /^[a-z]+$/;

const corsFor = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin ?? "",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

type Place = { id: string; name: string; weight: number; cat?: string; opts: { label: string; min: number }[] };
const cityCache = new Map<string, { at: number; city: { name: string; places: Place[] } }>();
async function loadCity(id: string) {
  const hit = cityCache.get(id);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.city;
  const r = await fetch(`${SITE}/data/${id}.json`);
  if (!r.ok) return null;
  const j = await r.json();
  if (!Array.isArray(j.places)) return null;
  const city = { name: String(j.name ?? ""), places: j.places as Place[] };
  cityCache.set(id, { at: Date.now(), city });
  return city;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (origin !== null && !ORIGIN_OK.test(origin)) return new Response("forbidden", { status: 403 });
  const CORS = corsFor(origin);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "허용하지 않는 방식이다" }, 405);

  try {
    // 1. 로그인한 사람만 — 토큰을 Supabase에 확인한다 (익명 남용 방지)
    const auth = req.headers.get("Authorization") ?? "";
    const url = Deno.env.get("SUPABASE_URL")!;
    const sb = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user }, error: uerr } = await sb.auth.getUser();
    if (uerr || !user) return json({ error: "로그인이 필요하다" }, 401);

    // 2. 본문 크기 — 선언된 길이와 실제 길이 둘 다 본다
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MAX_BODY_BYTES) return json({ error: "요청이 너무 크다" }, 413);
    const raw = await req.arrayBuffer();
    if (raw.byteLength > MAX_BODY_BYTES) return json({ error: "요청이 너무 크다" }, 413);
    let body: any;
    try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return json({ error: "요청 형식이 틀렸다" }, 400); }

    const { city: cityIn, state, messages } = body ?? {};
    if (!Array.isArray(messages) || !messages.length) return json({ error: "요청이 비었다" }, 400);
    const cityId = String(cityIn?.id ?? "");
    if (!CITY_ID.test(cityId)) return json({ error: "도시를 알 수 없다" }, 400);
    const city = await loadCity(cityId);
    if (!city) return json({ error: "도시를 알 수 없다" }, 400);

    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) { console.error("ANTHROPIC_API_KEY 없음"); return json({ error: "서버 설정이 끝나지 않았다" }, 500); }

    // 3. 하루 상한 — 모델을 부르기 전에 센다(모델이 실패해도 한 번으로 친다)
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: ok, error: qerr } = await admin.rpc("ai_usage_hit", { p_user: user.id, p_limit: DAILY_LIMIT });
    if (qerr) { console.error("ai_usage_hit", qerr.message); return json({ error: "처리하지 못했다" }, 500); }
    if (!ok) return json({ error: `오늘 쓸 수 있는 횟수(${DAILY_LIMIT}회)를 다 썼다 — 내일 다시 해 보자` }, 429);

    // 4. 프롬프트 — 장소는 서버가 읽은 도시 데이터에서, 상태는 모양을 확인한 값만
    const places = city.places.slice(0, 60);
    const ids = new Set(places.map((p) => p.id));
    const int = (v: unknown, lo: number, hi: number, d: number) => (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? (v as number) : d);
    const sp: Record<string, number> = {};
    if (state?.p && typeof state.p === "object") for (const [id, v] of Object.entries(state.p)) if (ids.has(id) && Number.isInteger(v) && (v as number) >= 0 && (v as number) < 20) sp[id] = v as number;
    const sm = Array.isArray(state?.m) ? state.m.filter((id: unknown) => typeof id === "string" && ids.has(id)) : [];
    const sv = state?.v === "taxi" ? "taxi" : "transit";
    const catalog = places.map((p) => `${p.id} | ${p.name} | ${p.weight}순위 | ${p.cat ?? ""} | ${(p.opts ?? []).map((o, i) => `${i}:${o.label} ${o.min}분`).join(", ")}`).join("\n");
    const system = `너는 AlgoTrip의 여행 플래너다. 도시: ${city.name}. 사용자가 어떤 여행을 원하는지 듣고, 아래 장소 카탈로그에서 골라 플랜 상태를 제안한다.
카탈로그 (id | 이름 | 순위 | 종류 | 체류 선택지 index:라벨 분):
${catalog}

지금 상태: 일수 ${int(state?.d, 1, 10, 3)}, 하루 ${int(state?.t, 0, 1440, 570)}분~${int(state?.e, 0, 1440, 1140)}분(자정 기준 분), 이동 ${sv}, 고른 곳 ${JSON.stringify(sp)}, 꼭 ${JSON.stringify(sm)}.

답은 반드시 JSON 하나로만: {"reply": "<한국어 2~5문장, 왜 이렇게 골랐나>", "apply": {"d": <일수|생략>, "p": {"<id>": <opt index>, ...}, "m": ["<id>", ...], "v": "transit"|"taxi"|생략, "t": <분|생략>, "e": <분|생략>, "o": [["<id>",...],...]|생략}}
규칙: p의 id는 카탈로그에 있는 것만. 하루에 4~6곳을 넘기지 마라. 사용자가 일수·시간을 말하면 d/t/e에 반영. 날짜별로 나눠 달라고 하면 o를 채워라(각 id는 한 번만). 카탈로그에 없는 곳은 reply에서 "검색 탭에서 직접 넣어라"고 안내. 사용자 말이 플랜과 무관하면 apply를 {}로.`;

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 1200, system, messages: messages.slice(-10).map((m: any) => ({ role: m?.role === "assistant" ? "assistant" : "user", content: String(m?.content ?? "").slice(0, 2000) })) }),
    });
    if (!r.ok) { console.error("모델 호출 실패", r.status, (await r.text()).slice(0, 300)); return json({ error: "AI 응답을 받지 못했다 — 잠시 뒤 다시 해 보자" }, 502); }
    const data = await r.json();
    const text = (data.content ?? []).map((c: any) => c.text ?? "").join("");
    const m = text.match(/\{[\s\S]*\}/);
    let out: any = { reply: text, apply: {} };
    if (m) { try { out = JSON.parse(m[0]); } catch { /* 본문 그대로 */ } }

    // 5. apply 소독 — 카탈로그 밖 id·이상한 값은 버린다
    const a = out.apply ?? {}; const clean: any = {};
    if (Number.isInteger(a.d) && a.d >= 1 && a.d <= 10) clean.d = a.d;
    if (a.p && typeof a.p === "object") { clean.p = {}; for (const [id, v] of Object.entries(a.p)) if (ids.has(id) && Number.isInteger(v) && (v as number) >= 0) clean.p[id] = v; }
    if (Array.isArray(a.m)) clean.m = a.m.filter((id: string) => ids.has(id));
    if (a.v === "transit" || a.v === "taxi") clean.v = a.v;
    for (const k of ["t", "e"]) if (Number.isInteger(a[k]) && a[k] >= 0 && a[k] <= 1440) clean[k] = a[k];
    if (Array.isArray(a.o)) { const seen = new Set<string>(); clean.o = a.o.map((day: any) => (Array.isArray(day) ? day : []).filter((id: string) => ids.has(id) && !seen.has(id) && seen.add(id))); }
    return json({ reply: String(out.reply ?? "").slice(0, 2000), apply: clean });
  } catch (e) { console.error("plan-chat", e); return json({ error: "처리하지 못했다" }, 500); }
});
