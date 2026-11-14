-- 0005 AI 대화 하루 사용량 — 사용자별 하루 호출 횟수를 세는 표와, 상한을 원자적으로 검사·증가하는 함수.
-- 사전 조건: 0000(원장). 한 트랜잭션 — 중간에 하나라도 실패하면 아무것도 안 바뀐다.
-- 다시 돌려도 안전하다: 원장에 0005_ai_usage 가 있으면 첫 블록에서 멈춘다.
--
-- 쓰는 곳: Edge Function plan-chat 이 service_role 로 public.ai_usage_hit(user_id, 상한) 을 부른다.
--   · 표는 RLS 를 켜고 anon·authenticated 에 권한을 주지 않는다 → 사이트(브라우저)에서는 읽지도 쓰지도 못한다.
--   · 함수는 service_role 에만 execute 가 있다.
--   · 날짜는 UTC 기준이다(한국 시각 오전 9시에 바뀐다).
--   · 탈퇴하면 auth.users 를 따라 행이 같이 지워진다.

begin;

do $$
begin
  if to_regclass('public._migrations') is not null then
    if exists (select 1 from public._migrations where id = '0005_ai_usage') then
      raise exception '0005_ai_usage 는 이미 적용됨 — 아무것도 바꾸지 않았다';
    end if;
  end if;
end $$;

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  n integer not null default 0 check (n >= 0),
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on table public.ai_usage from public, anon, authenticated;

-- 오늘 호출 한 번을 센다. 상한 안이면 true(횟수 +1), 이미 상한이면 false(횟수 그대로).
-- 한 문장의 insert … on conflict do update … where 라서 동시에 여러 번 불러도 상한을 넘지 않는다.
create or replace function public.ai_usage_hit(p_user uuid, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_n integer;
begin
  if p_user is null or p_limit is null or p_limit < 1 then
    return false;
  end if;

  delete from public.ai_usage where user_id = p_user and day < v_day - 7;   -- 지난 기록은 일주일만 둔다

  insert into public.ai_usage as u (user_id, day, n)
  values (p_user, v_day, 1)
  on conflict (user_id, day) do update set n = u.n + 1
    where u.n < p_limit
  returning u.n into v_n;

  return v_n is not null;
end;
$$;

revoke all on function public.ai_usage_hit(uuid, integer) from public, anon, authenticated;
grant execute on function public.ai_usage_hit(uuid, integer) to service_role;

insert into public._migrations (id) values ('0005_ai_usage') on conflict (id) do nothing;

commit;
