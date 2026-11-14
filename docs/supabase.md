# 계정 서버 붙이기 — Supabase

화면(`src/mine.js`)은 `src/store.js`의 인터페이스만 쓴다. 지금은 `LocalStore`(브라우저 안 저장)이고,
아래 순서대로 Supabase를 만들면 `SupabaseStore` 하나를 추가해 `ui.js`의 `new LocalStore()` 한 줄만 바꾼다.

## Supabase가 뭔가
호스팅된 Postgres 데이터베이스 + 로그인(Auth) + 파일 저장소(Storage)를 한 프로젝트로 주고,
브라우저에서 자바스크립트 SDK로 바로 붙는다. 서버 코드가 필요 없어서 GitHub Pages 정적 사이트를 그대로 둔다.
사이트에 들어가는 **anon key는 공개용**이다 — 누가 봐도 되도록 설계된 키고, 데이터 보호는 아래 RLS(행 단위 권한)가 한다.

## 영철이 할 일 (10분)
1. https://supabase.com → 구글로 가입 → New project (이름 `route-planner`, 지역 `Northeast Asia (Seoul)`).
2. Project Settings → API 에서 **Project URL** 과 **anon public key** 복사 → 나한테 주면 `src/store-supabase.js`에 넣는다. (service_role 키는 절대 안 쓴다.)
3. (나중에) Authentication → Providers → Google 켜기 — 구글 클라우드 콘솔에서 OAuth 클라이언트를 만들어 ID/Secret 붙여넣기. 처음엔 기본으로 켜진 **이메일 매직 링크**로 로그인한다.
4. SQL Editor 에 아래를 붙여 넣고 Run.
5. Storage → New bucket `photos` (Private).
6. Authentication → URL Configuration — **Site URL** `https://anythinking.github.io/route-planner/`, **Redirect URLs**에 `https://anythinking.github.io/route-planner/**`·`http://127.0.0.1:8080/**`·`http://localhost:8080/**` 추가. (로그인 메일의 링크가 이 목록 밖 주소로는 못 돌아온다.)

## 표
```sql
-- 여행(프로젝트)
create table projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  city text not null,
  hash text not null default '',          -- 플랜 상태 (URL 해시 그대로)
  shopping jsonb not null default '[]',   -- [{text, done}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- 사진
create table photos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  path text not null,                     -- storage 경로 photos/<user_id>/<project_id>/<id>.jpg
  lat double precision, lng double precision,
  place_id text, note text default '',
  taken_at timestamptz,
  created_at timestamptz not null default now()
);

-- 「Automatically expose new tables」를 껐으므로 로그인 사용자 역할에 표 권한을 직접 준다
grant select, insert, update, delete on projects, photos to authenticated;

-- 행 단위 권한: 내 것만 보고 고친다
alter table projects enable row level security;
alter table photos enable row level security;
create policy "own projects" on projects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own photos"   on photos   for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 사진 파일도 내 폴더만
create policy "own photo files" on storage.objects for all
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
```

## 화면 ↔ Supabase 대응
| 화면이 부르는 것 | LocalStore | SupabaseStore |
|---|---|---|
| `user()` | localStorage `rp.user` | `supabase.auth.getUser()` |
| `signIn()` | 이름만 저장 | `signInWithOAuth({provider:'google'})` / 이메일 |
| `listProjects()` | localStorage 배열 | `from('projects').select().order('updated_at')` — RLS가 내 것만 돌려준다 |
| `addPhoto()` | data URL을 같이 저장 | 파일을 `storage.from('photos').upload()` → 행은 `photos`에 `path`만 |
| 사진 보기 | `dataUrl` | `createSignedUrl(path, 3600)` → `url` |

무료 구간: DB 500 MB · 파일 1 GB · 월 활성 사용자 5만. 사진은 올릴 때 긴 변 1600px로 줄이면 한 장 ≈ 300 KB, 1 GB에 3천 장.

## 할 일 — SQL Editor에서 실행 (영철)

### 마이그레이션 — `supabase/migrations/` 를 번호순으로
DB 구조는 전부 `supabase/migrations/` 의 번호 붙은 파일에 있다. 실행 순서는 이렇다.
1. 먼저 `docs/서버-상태-조회.sql` 을 SQL Editor 에 통째로 붙여 Run — 읽기만 하고 아무것도 안 바꾼다. 결과 맨 위 「01 원장」 줄이 적용된 번호 목록이다(원장 표가 없으면 그렇다고 나온다).
2. `select id from _migrations` 에 **없는 번호만**, 작은 번호부터 하나씩 새 탭에 통째로 붙여 Run. 원장 표가 아직 없으면 `0000_ledger.sql` 부터.
3. 각 파일은 한 트랜잭션이라 중간에 실패하면 아무것도 안 바뀐다. 이미 적용된 번호를 다시 돌리면 첫 줄에서 「이미 적용됨」 오류로 멈춘다 — 정상이다.

| 번호 | 들어가는 것 | 서버 (2026-11-14 anon 키 조회 기준) |
|---|---|---|
| `0000_ledger` | 원장 표 `_migrations`. 돌리면 이미 있는 0001·0002 를 원장에 적어 둔다 | **미적용** |
| `0001_base` | 여행·사진·댓글 표, 준비물(`packing`)·공개 스위치(`is_public`) 열, 「내 것만」 권한 | 적용됨 (원장엔 0000 이 적는다) |
| `0002_sharing` | 공유 범위(`visibility`)·`edits`·멤버·초대 표, 멤버·편집자 RLS, 초대 수락 함수, 공개 플랜 비로그인 읽기 | 적용됨 (원장엔 0000 이 적는다) |
| `0003_account` | 회원 탈퇴 함수 `delete_my_account` | **미적용** — 안 돌리면 「탈퇴」가 아무것도 지우지 않고 안내 문구로 멈춘다 |
| `0004_hardening` | 열 단위 수정 권한, 수정 감시 트리거(`updated_at`·`version`), 함수 `search_path` 고정, 초대 7일 만료, 댓글 쓰기 닫기, 길이 제약, 인덱스, 사진 버킷 1 MB·JPEG, 공유·공개 여행 사진 파일 읽기 정책 고침 | **미적용** — 돌리기 전에 서버-상태-조회의 「15 제약 위반」이 전부 0행인지 본다 |
| `0005_ai_usage` | AI 대화 하루 사용량 표 `ai_usage` 와 상한 검사 함수 `ai_usage_hit`(service_role 만 부른다). 브라우저는 읽지도 쓰지도 못한다 | **미적용** — ⑤의 함수 배포보다 먼저 |

`0004_hardening.sql` 맨 끝 주석 블록은 실행하지 않는다 — 비공개 전환 시 멤버·초대 지우기, `is_public` 열 삭제, 공개 플랜에서 사진 빼기. 정하면 새 번호 파일로 옮긴다.

비밀번호 재설정 메일이 돌아올 주소: Authentication → URL Configuration 의 Redirect URLs 에 `https://anythinking.github.io/route-planner/` 가 있어야 한다(로그인 링크 때 이미 넣었으면 그대로).

### ⑤ AI 플랜 대화 — Edge Function 배포 (영철 · 2026-11-14 기준 미배포, 함수 주소가 404)
화면에선 `src/config.js`의 `FEATURES.ai`가 `false`라 「✦ AI에게 말하기」가 숨어 있다. 아래를 마치면 `true`로 바꾸고 `npm run bump`.
코드는 `supabase/functions/plan-chat/index.ts`. 브라우저에서 Anthropic 키를 못 쓰니 이 함수가 대신 부른다.
함수가 하는 일: 로그인 토큰 확인 → 요청 본문 64 KB 초과면 413 → 도시 id(`^[a-z]+$`)로 사이트의 `data/<도시>.json` 을 직접 읽어 장소 목록을 만든다(브라우저가 보낸 장소 목록은 무시) → 사용자당 하루 30회(UTC 기준, 넘으면 429) → Claude → id 를 대조해 소독한 `{reply, apply}`. 허용 출처는 `https://anythinking.github.io` 와 localhost·127.0.0.1 뿐이고, 모델 오류 원문은 함수 로그에만 남고 브라우저엔 안 간다. 하루 상한은 `index.ts` 맨 위 `DAILY_LIMIT`.
순서:
1. **`0005_ai_usage.sql` 을 SQL Editor 에서 먼저 실행**(위 마이그레이션 순서 그대로). 안 돌리면 함수가 상한 검사에서 500 을 낸다.
2. https://console.anthropic.com 에서 API 키 하나 만들기 + **월 지출 한도 설정**(상한 30회 × 사용자 수가 그 한도 안에 들어가야 한다).
3. Supabase → **Edge Functions** → **Deploy a new function** → 「Via Editor」 → 이름 `plan-chat` → `index.ts` 내용 전체 붙여 넣기 → Deploy. 「Verify JWT」는 켠 채로 둔다.
4. Edge Functions → **Secrets** → `ANTHROPIC_API_KEY` = 만든 키 → Save. (키는 여기만. 코드·메일·채팅에 두지 않는다. `SUPABASE_URL`·`SUPABASE_ANON_KEY`·`SUPABASE_SERVICE_ROLE_KEY` 는 함수 환경에 기본으로 있다.)
5. `FEATURES.ai` 를 `true` 로 바꾸고 `npm run bump`. 사이트 플랜 탭 → 「✦ AI에게 말하기」 → "미술관 위주로 2일" → 제안 → 「이 제안 적용」.
미검증: 함수 코드는 타입만 확인했고(`deno check`, supabase 클라이언트는 빈 껍데기로 대체) 배포·실호출은 안 했다. 상한 31번째 호출이 429 인지, 100 KB 본문이 413 인지는 배포 뒤 확인한다.

### 백업과 복원 (영철)
무료 플랜엔 자동 백업이 없다. `.github/workflows/db-backup.yml` 이 주 1회(월요일 새벽 KST)와 수동 실행(Actions 탭 → db-backup → Run workflow)으로 DB 를 덤프해 **gpg 로 암호화한 파일**을 Actions 아티팩트(30일 보관)로 남긴다. 담는 것: `public` 스키마 전체(구조+데이터), `auth.users` 데이터. 안 담는 것: 사진 파일 자체(Storage) — `photos` 표의 행만 담긴다.
- 공개 저장소의 아티팩트를 누가 받을 수 있는지는 **미확인**이다(GitHub 에 로그인한 누구나 받을 수 있다고 가정한다). 그래서 암호화하지 않은 덤프는 절대 올리지 않는다.
- 시크릿 등록(저장소 Settings → Secrets and variables → Actions): `SUPABASE_DB_URL` = Supabase → Connect 의 **Session pooler** 연결 문자열(비밀번호 포함, 직접 연결 주소는 IPv6 전용이라 Actions 에서 안 붙는다), `BACKUP_PASSPHRASE` = 직접 정한 긴 암호(잃으면 복원 불가 — 비밀번호 관리자에도 둔다). 둘 중 하나라도 없으면 워크플로는 실패하지 않고 건너뛴다.
- 미검증: 워크플로는 한 번도 안 돌렸다. pg_dump 17 이 서버 버전과 맞는지, 풀러 연결로 덤프가 되는지는 첫 수동 실행에서 확인한다. 7일 무활동 일시정지를 이 덤프 연결이 막아 주는지도 미확인이다.

복원 연습 순서(한 번은 해 본다 — 안 해 본 백업은 백업이 아니다):
1. 새 Supabase 프로젝트(빈 것)를 만든다.
2. 새 프로젝트 SQL Editor 에서 `supabase/migrations/` 를 `0000` 부터 번호순으로 전부 실행한다.
3. Actions 에서 받은 아티팩트를 풀고 `gpg -d public-날짜.dump.gpg > public.dump` 처럼 복호화한다(`auth-users-날짜.dump.gpg` 도 같게).
4. `auth.users` 를 먼저, 그다음 `public` 데이터를 `pg_restore --data-only --disable-triggers -d "<새 프로젝트 연결 문자열>"` 로 넣는다. 충돌하는 행이 있으면 `--clean` 대신 대상 표를 비우고 다시 한다.
5. 옛 서버와 새 서버에서 `select count(*) from public.projects;` 를 비교한다(`photos`·`comments` 도). 숫자가 같으면 통과.
미검증: 4번의 `--disable-triggers` 가 Supabase 의 postgres 역할로 되는지, `auth.users` 복원이 새 프로젝트의 기본 행과 충돌하지 않는지는 실제로 해 봐야 안다. 사진 파일은 이 방법으로 복원되지 않는다.

### ⑥ 같이 가는 사람과 공유·공동 편집 (설계 메모 — 나중에)
- `project_members (project_id, user_id, role: owner|editor|viewer, invited_by, created_at)` + 초대 링크 토큰 `project_invites (token, project_id, role, expires_at)`.
- RLS: projects/photos/comments의 select·update를 "내 것 or 멤버"로 넓힌다.
- 편집 표시: `projects.hash`를 바꾸는 저장마다 `project_edits (project_id, user_id, at, summary)`에 한 줄 → 결과 화면 각 정류장·살 것 항목 옆에 「영철」「형」 태그(마지막으로 만진 사람).
- 동시 편집 충돌: 저장 시 `updated_at`이 내가 읽은 것과 다르면 "○○가 먼저 고쳤다 — 다시 불러오기".
- 실시간은 Supabase Realtime(채널 구독)으로 나중에.
