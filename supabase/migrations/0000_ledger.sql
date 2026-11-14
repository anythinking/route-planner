-- 0000 원장 — 어떤 마이그레이션이 이 서버에 돌았는지 적는 표.
-- SQL Editor 에 통째로 붙여 Run. 다시 돌려도 안전하다(있으면 건너뛴다).
-- RLS 를 켜고 anon·authenticated 에 권한을 주지 않는다 → 사이트(anon 키)에서는 안 보이고, SQL Editor(postgres)에서만 본다.

begin;

create table if not exists public._migrations (
  id text primary key,
  applied_at timestamptz not null default now()
);
alter table public._migrations enable row level security;
revoke all on table public._migrations from public, anon, authenticated;

insert into public._migrations (id) values ('0000_ledger') on conflict (id) do nothing;

-- 이미 돌린 것 — 이 원장이 생기기 전에 서버에 적용된 두 묶음(2026-11-14 anon 키 조회로 확인:
-- projects.packing·shopping·visibility·edits·last_edited_by·is_public, photos, project_members, project_invites, comments 존재).
-- 0003(탈퇴 함수)은 아직 없어서 여기 적지 않는다.
-- 표가 실제로 있을 때만 적는다 — 빈 DB 에서 0000 부터 돌리면 아무것도 안 적혀 0001·0002 가 정상적으로 돈다.
insert into public._migrations (id)                                  -- 이미 돌린 것: 0001_base
  select '0001_base' where to_regclass('public.projects') is not null and to_regclass('public.photos') is not null
  on conflict (id) do nothing;
insert into public._migrations (id)                                  -- 이미 돌린 것: 0002_sharing
  select '0002_sharing' where to_regclass('public.project_members') is not null and to_regclass('public.project_invites') is not null
  on conflict (id) do nothing;

commit;

select id, applied_at from public._migrations order by id;
