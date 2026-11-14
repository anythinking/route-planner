-- 0003 회원 탈퇴 — 본인 계정만 지운다. 내용: docs/account.sql 그대로.
-- 여행·사진 기록·멤버·댓글은 auth.users 를 따라 연쇄로 지워진다(on delete cascade).
-- 사진 파일(저장소)은 화면이 먼저 지운다. 남이 만든 초대 링크는 그대로 둔다.
-- 사전 조건: 0000·0001·0002 (project_invites 를 지운다).
-- 다시 돌려도 안전하다: create or replace + 권한 다시 쓰기뿐이고, 원장에 있으면 첫 블록에서 멈춘다.

begin;

do $$
begin
  if to_regclass('public._migrations') is not null then
    if exists (select 1 from public._migrations where id = '0003_account') then
      raise exception '0003_account 는 이미 적용됨 — 아무것도 바꾸지 않았다';
    end if;
  end if;
end $$;

create or replace function public.delete_my_account(dry boolean default false) returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  if dry then return; end if;                                   -- 화면이 사진을 지우기 전에 함수가 있는지만 본다
  delete from project_invites where created_by = auth.uid();   -- 이 칸만 연쇄 삭제가 안 걸려 있다
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account(boolean) from public, anon;
grant execute on function public.delete_my_account(boolean) to authenticated;

insert into public._migrations (id) values ('0003_account') on conflict (id) do nothing;

commit;
