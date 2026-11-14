-- 0004 보강 — 열 단위 쓰기 권한, 여행 수정 감시 트리거, 함수 search_path 고정, 초대 만료 기본값,
--            댓글 쓰기 닫기, 길이·모양 제약, 인덱스, 사진 버킷 제한,
--            사진 파일 읽기 정책 고침(0002 의 정책은 멤버·공개 여행의 사진 파일을 실제로는 못 읽게 돼 있다 — b 참고).
-- 사전 조건: 0000~0003. 한 트랜잭션 — 중간에 하나라도 실패하면 아무것도 안 바뀐다.
-- 다시 돌려도 안전하다: 원장에 0004_hardening 이 있으면 첫 블록에서 멈추고, 없을 때도 모든 문장이 있으면 건너뛰거나 덮어쓴다.
--
-- 클라이언트 순서와 묶이지 않는다: 지금 배포된 화면이 보내는 열(projects 는 updated_at 포함, photos 는 place_id·note·lat·lng)은
-- 전부 열 grant 안에 있다. updated_at 값은 트리거가 늘 now() 로 덮어쓰고, 사진을 올리면 photos_touch_project 가 여행의
-- updated_at 을 올리므로 화면의 updated_at 쓰기는 나중에 빼도 된다.
-- ⚠️ 제약은 not valid 로 넣는다 — 기존 행은 검사하지 않지만, 기존 행을 고치는 순간 그 행 전체가 검사된다.
--    먼저 docs/서버-상태-조회.sql 의 크기 통계로 기존 행이 한도 안인지 본다.

begin;

do $$
begin
  if to_regclass('public._migrations') is not null then
    if exists (select 1 from public._migrations where id = '0004_hardening') then
      raise exception '0004_hardening 은 이미 적용됨 — 아무것도 바꾸지 않았다';
    end if;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────
-- 0. 쓸 일 없는 표 권한 걷기
--    anon 은 읽기만 한다(공개 플랜). truncate 는 RLS 를 건너뛰므로 사이트 역할에 있으면 안 된다.
-- ─────────────────────────────────────────────────────────────
revoke insert, update, delete, truncate, references, trigger
  on public.projects, public.photos, public.comments, public.project_members, public.project_invites from anon;
revoke select on public.project_members, public.project_invites from anon;   -- 공개 플랜 읽기에 필요 없다(is_member 는 definer 라 표 권한 없이 돈다)
revoke truncate, references, trigger
  on public.projects, public.photos, public.comments, public.project_members, public.project_invites from authenticated;

-- ─────────────────────────────────────────────────────────────
-- a. projects — 열 단위 수정 권한 + 수정 감시 트리거
-- ─────────────────────────────────────────────────────────────
alter table public.projects add column if not exists version bigint not null default 0;   -- 플랜 내용(hash·shopping·packing·name·city)이 바뀔 때마다 +1

-- 표 단위 update 를 걷으면 열 단위 update 도 같이 걷힌다 → 다시 돌려도 아래 목록과 정확히 같아진다
revoke update on public.projects from authenticated;
grant update (name, city, hash, shopping, packing, edits, last_edited_by, visibility, updated_at) on public.projects to authenticated;
-- updated_at 은 받아 두되 값은 projects_guard 가 늘 now() 로 덮어쓴다 — 지금 클라이언트가 updated_at 을 같이 보내도 권한 오류가 안 나게.
-- 빠진 열: id·user_id·created_at·version·is_public — 사이트가 직접 못 쓴다.

create or replace function public.projects_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception '여행 주인은 바꿀 수 없어요' using errcode = '42501';
  end if;
  -- auth.uid() 가 null 이면 SQL Editor·service_role 같은 서버 쪽 작업이라 막지 않는다
  if new.visibility is distinct from old.visibility
     and auth.uid() is not null and auth.uid() is distinct from old.user_id then
    raise exception '공유 범위는 여행 주인만 바꿀 수 있어요' using errcode = '42501';
  end if;
  new.updated_at := now();
  -- 화면이 자르지 않고 보내는 값(이름 바꾸기 prompt, 구글 계정 이름)은 여기서 잘라 f 의 길이 제약에 걸리지 않게 한다
  new.name := left(new.name, 60);
  new.last_edited_by := left(new.last_edited_by, 40);
  if (new.hash, new.shopping, new.packing, new.name, new.city)
     is distinct from (old.hash, old.shopping, old.packing, old.name, old.city) then
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  return new;
end $$;
revoke all on function public.projects_guard() from public, anon, authenticated;

drop trigger if exists projects_guard on public.projects;
create trigger projects_guard before update on public.projects
  for each row execute function public.projects_guard();

-- 사진을 올리면 여행의 updated_at 을 올린다(목록 정렬용). 사이트에는 updated_at 쓰기 권한이 없으므로 definer.
-- 이 update 도 projects_guard 를 거친다 — 내용 열이 안 바뀌니 version 은 그대로, updated_at 만 now().
create or replace function public.photos_touch_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.projects set updated_at = now() where id = new.project_id;
  return null;
end $$;
revoke all on function public.photos_touch_project() from public, anon, authenticated;

drop trigger if exists photos_touch_project on public.photos;
create trigger photos_touch_project after insert on public.photos
  for each row execute function public.photos_touch_project();

-- delete_my_account(0003, definer) 와의 관계: 그 함수는 project_invites 와 auth.users 를 delete 할 뿐이고,
-- 연쇄(on delete cascade)도 projects·photos·project_members·comments 를 delete 한다. projects 를 update 하는
-- 경로가 없어서 projects_guard(before update)는 불리지 않는다. 열 grant 도 delete 와 무관하다.
-- 남의 여행의 last_edited_by 는 FK 없는 text 라 탈퇴해도 그대로 남는다(update 없음).

-- ─────────────────────────────────────────────────────────────
-- b. photos — 열 단위 수정, 경로 모양, 저장소 정책
-- ─────────────────────────────────────────────────────────────
revoke update on public.photos from authenticated;
grant update (place_id, note, lat, lng) on public.photos to authenticated;

-- 경로 = <user_id>/<project_id>/<uuid>.jpg (src/store-supabase.js addPhoto). 첫 칸은 올린 사람, 둘째 칸은 여행.
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.photos'::regclass and conname = 'photos_path_shape') then
    alter table public.photos add constraint photos_path_shape check (
      path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
      and split_part(path, '/', 1) = user_id::text
      and split_part(path, '/', 2) = project_id::text
    ) not valid;
  end if;
end $$;
-- 기존 행 확인 후: alter table public.photos validate constraint photos_path_shape;

-- 저장소 정책 안의 projects 하위 쿼리에서는 파일 이름을 반드시 objects.name 으로 적는다.
-- 그냥 name 이라 쓰면 안쪽 표 projects 의 name(여행 이름)으로 읽혀 조건이 늘 거짓이 된다.
-- 0002 의 "photo files read" 가 바로 그 꼴이라, 공개·공유 여행의 사진 파일을 올린 사람 말고는 못 읽는다 → 여기서 고쳐 다시 만든다.

-- 읽기: 내 폴더이거나, 둘째 칸이 공개 여행·내 여행·내가 멤버인 여행 (0002 와 같은 뜻, 이름 참조만 고침)
drop policy if exists "photo files read" on storage.objects;
create policy "photo files read" on storage.objects for select using (
  bucket_id = 'photos'
  and ((storage.foldername(objects.name))[1] = auth.uid()::text
       or exists (select 1 from public.projects p
                  where p.id::text = (storage.foldername(objects.name))[2]
                    and (p.visibility = 'public' or p.user_id = auth.uid() or public.is_member(p.id)))));

-- 올리기: 내 폴더(첫 칸) + 둘째 칸이 내가 주인이거나 편집자인 여행
drop policy if exists "photo files insert" on storage.objects;
create policy "photo files insert" on storage.objects for insert with check (
  bucket_id = 'photos'
  and (storage.foldername(objects.name))[1] = auth.uid()::text
  and exists (select 1 from public.projects p
              where p.id::text = (storage.foldername(objects.name))[2]
                and (p.user_id = auth.uid() or public.is_editor(p.id))));

-- 지우기: 내 폴더이거나, 둘째 칸이 내가 주인인 여행(편집자가 올린 사진을 주인이 지울 수 있게)
drop policy if exists "photo files delete" on storage.objects;
create policy "photo files delete" on storage.objects for delete using (
  bucket_id = 'photos'
  and ((storage.foldername(objects.name))[1] = auth.uid()::text
       or exists (select 1 from public.projects p
                  where p.id::text = (storage.foldername(objects.name))[2] and p.user_id = auth.uid())));

-- ─────────────────────────────────────────────────────────────
-- c. 공유 함수 — search_path 고정, 실행 권한 좁히기
-- ─────────────────────────────────────────────────────────────
create or replace function public.is_member(p uuid) returns boolean
language sql security definer stable set search_path = '' as
  $$ select exists(select 1 from public.project_members m where m.project_id = p and m.user_id = auth.uid()) $$;
create or replace function public.is_editor(p uuid) returns boolean
language sql security definer stable set search_path = '' as
  $$ select exists(select 1 from public.project_members m where m.project_id = p and m.user_id = auth.uid() and m.role = 'editor') $$;

-- 실행 권한 근거:
--  · is_member 는 select 정책 "projects read"·"photos read"·"comments read"·"photo files read" 안에 있다.
--    anon 이 공개 여행을 읽을 때도 이 정책이 평가되고, Postgres 는 함수 실행 권한을 식을 준비할 때 검사한다
--    (or 앞쪽이 참이어도 건너뛰지 않는다). anon 에서 걷으면 공개 플랜 읽기가 「permission denied for function」으로 깨진다 → anon 유지.
--    anon 이 /rpc/is_member 로 직접 불러도 auth.uid() 가 null 이라 늘 false — 새어 나갈 것이 없다.
--  · is_editor 는 쓰기 정책("projects update"·"photos insert"·"photo files insert")에만 있다. anon 은 표 쓰기 권한이 없고
--    저장소 올리기도 첫 칸 = auth.uid() 에서 막히므로, 걷어도 거절이 RLS 위반 대신 권한 오류로 바뀔 뿐이다 → anon 회수.
--  Supabase 는 새 함수에 anon·authenticated 실행 권한을 직접 주므로 public 만 걷으면 안 되고 역할별로 걷는다.
revoke all on function public.is_member(uuid) from public, anon, authenticated;
grant execute on function public.is_member(uuid) to anon, authenticated;
revoke all on function public.is_editor(uuid) from public, anon, authenticated;
grant execute on function public.is_editor(uuid) to authenticated;

-- 초대 수락: 초대 행을 잠그고, 역할은 올리기만 한다(편집자가 보기 링크를 열어도 편집자), 이름은 40자까지,
-- 주인이 자기 초대 링크를 열면 멤버로 넣지 않고 여행 id 만 돌려준다.
create or replace function public.accept_invite(t text, display_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  inv public.project_invites%rowtype;
  me uuid := auth.uid();
begin
  if me is null then raise exception '로그인이 필요해요'; end if;
  select * into inv from public.project_invites
    where token = t and (expires_at is null or expires_at > now())
    for update;
  if not found then raise exception '초대가 없거나 만료됐다'; end if;
  if exists (select 1 from public.projects p where p.id = inv.project_id and p.user_id = me) then
    return inv.project_id;
  end if;
  insert into public.project_members as m (project_id, user_id, role, name)
    values (inv.project_id, me, inv.role, left(display_name, 40))
    on conflict (project_id, user_id) do update
      set role = case when m.role = 'editor' or excluded.role = 'editor' then 'editor' else 'viewer' end,
          name = excluded.name;
  return inv.project_id;
end $$;
revoke all on function public.accept_invite(text, text) from public, anon, authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- d. 초대 만료 기본값 — 사이트는 expires_at 을 안 보내므로 새 초대는 7일 뒤 만료
-- ─────────────────────────────────────────────────────────────
alter table public.project_invites alter column expires_at set default now() + interval '7 days';
-- 기존 null(무기한) 초대는 건드리지 않는다. 정리하려면 둘 중 하나:
--   update public.project_invites set expires_at = created_at + interval '7 days' where expires_at is null;   -- 만든 날부터 7일
--   delete from public.project_invites where expires_at is null;                                             -- 통째로 폐기

-- ─────────────────────────────────────────────────────────────
-- e. 댓글 — 화면이 없으니 쓰기·공개 읽기를 닫는다(로그인 사용자 읽기는 남김)
-- ─────────────────────────────────────────────────────────────
revoke insert, update, delete on public.comments from authenticated;
revoke select on public.comments from anon;

-- ─────────────────────────────────────────────────────────────
-- f. 길이·모양 제약 (not valid — 새로 쓰는 행만 검사)
--    jsonb 크기는 text 로 풀었을 때 바이트 수로 잰다(pg_column_size 는 압축 여부에 따라 달라진다).
-- ─────────────────────────────────────────────────────────────
do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('public.projects',        'projects_name_len',           $c$char_length(name) between 1 and 60$c$),
      ('public.projects',        'projects_city_len',           $c$char_length(city) <= 80$c$),
      ('public.projects',        'projects_hash_size',          $c$octet_length(hash) <= 16384$c$),
      ('public.projects',        'projects_shopping_shape',     $c$jsonb_typeof(shopping) = 'array' and octet_length(shopping::text) <= 32768$c$),
      ('public.projects',        'projects_packing_shape',      $c$jsonb_typeof(packing) = 'object' and octet_length(packing::text) <= 32768$c$),
      ('public.projects',        'projects_edits_shape',        $c$jsonb_typeof(edits) = 'object' and octet_length(edits::text) <= 65536$c$),
      ('public.projects',        'projects_last_edited_by_len', $c$char_length(last_edited_by) <= 40$c$),
      ('public.photos',          'photos_note_len',             $c$char_length(note) <= 1000$c$),
      ('public.project_members', 'project_members_name_len',    $c$char_length(name) <= 40$c$)
    ) as v(tbl, name, expr)
  loop
    if not exists (select 1 from pg_constraint where conrelid = c.tbl::regclass and conname = c.name) then
      execute format('alter table %s add constraint %I check (%s) not valid', c.tbl, c.name, c.expr);
    end if;
  end loop;
end $$;
-- 기존 행 확인 후 하나씩: alter table public.projects validate constraint projects_name_len;  (나머지도 같은 꼴)

-- ─────────────────────────────────────────────────────────────
-- g. 인덱스 — 정책의 exists·목록 정렬·연쇄 삭제가 쓰는 열
-- ─────────────────────────────────────────────────────────────
create index if not exists projects_user_updated_idx     on public.projects (user_id, updated_at desc);
create index if not exists projects_public_updated_idx   on public.projects (updated_at desc) where visibility = 'public';
create index if not exists photos_project_created_idx    on public.photos (project_id, created_at);
create index if not exists photos_user_idx               on public.photos (user_id);
create index if not exists project_members_user_idx      on public.project_members (user_id);
create index if not exists project_invites_project_idx   on public.project_invites (project_id);
create index if not exists project_invites_created_by_idx on public.project_invites (created_by);
create index if not exists comments_project_idx          on public.comments (project_id);
create index if not exists comments_user_idx             on public.comments (user_id);

-- ─────────────────────────────────────────────────────────────
-- h. 사진 버킷 — 1 MB, JPEG 만
--    화면(src/mine.js shrink)은 긴 변 1200px·품질 0.75 JPEG 로 줄여 image/jpeg 로만 올린다.
-- ─────────────────────────────────────────────────────────────
update storage.buckets
   set file_size_limit = 1048576, allowed_mime_types = '{image/jpeg}'
 where id = 'photos';

insert into public._migrations (id) values ('0004_hardening') on conflict (id) do nothing;

commit;


-- ═════════════════════════════════════════════════════════════
-- 여기부터는 실행하지 않는다 — 주인이 정할 것. 고르면 새 번호 마이그레이션으로 옮긴다.
-- ═════════════════════════════════════════════════════════════

-- ① 비공개로 바꾸면 멤버·초대를 지운다 (지금은 비공개로 바꿔도 멤버는 남아서 계속 읽고 고친다)
-- create or replace function public.projects_private_cleanup() returns trigger
-- language plpgsql security definer set search_path = '' as $$
-- begin
--   if new.visibility = 'private' and old.visibility <> 'private' then
--     delete from public.project_members where project_id = new.id;
--     delete from public.project_invites where project_id = new.id;
--   end if;
--   return null;
-- end $$;
-- revoke all on function public.projects_private_cleanup() from public, anon, authenticated;
-- drop trigger if exists projects_private_cleanup on public.projects;
-- create trigger projects_private_cleanup after update of visibility on public.projects
--   for each row execute function public.projects_private_cleanup();

-- ② is_public 열 삭제 (화면은 visibility 만 쓴다. 이 열을 참조하는 정책이 남아 있으면 실패한다 — 먼저 서버-상태-조회로 확인)
-- alter table public.projects drop column if exists is_public;

-- ③ 공개 플랜에서 사진 빼기 (공개 여행이어도 사진은 주인·멤버만)
-- drop policy if exists "photos read" on public.photos;
-- create policy "photos read" on public.photos for select using (exists (select 1 from public.projects p
--   where p.id = project_id and (p.user_id = auth.uid() or public.is_member(p.id))));
-- drop policy if exists "photo files read" on storage.objects;
-- create policy "photo files read" on storage.objects for select using (bucket_id = 'photos' and (
--   (storage.foldername(objects.name))[1] = auth.uid()::text
--   or exists (select 1 from public.projects p where p.id::text = (storage.foldername(objects.name))[2]
--              and (p.user_id = auth.uid() or public.is_member(p.id)))));
