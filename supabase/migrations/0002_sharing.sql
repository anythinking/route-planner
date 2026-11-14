-- 0002 공유 — 한 체계: 비공개(private) · 링크 초대(link) · 공개(public).
-- 내용: docs/sharing.sql 그대로(재실행 안전하게만 고쳤다). 멤버·초대 표, 멤버도 읽고 편집자는 고치는 RLS,
--       초대 수락 함수, 공개 플랜은 로그인 없이 읽기.
-- 사전 조건: 0000·0001.
-- 다시 돌려도 안전하다: 원장에 0002_sharing 이 있으면 첫 블록에서 멈춘다. 원장 없이 돌려도
-- is_public → visibility 옮기기는 visibility 열을 처음 만들 때 한 번만 한다(다시 돌려 비공개로 바꾼 여행이 공개로 돌아가지 않게).

begin;

do $$
begin
  if to_regclass('public._migrations') is not null then
    if exists (select 1 from public._migrations where id = '0002_sharing') then
      raise exception '0002_sharing 은 이미 적용됨 — 아무것도 바꾸지 않았다';
    end if;
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_attribute
                 where attrelid = 'public.projects'::regclass and attname = 'visibility' and not attisdropped) then
    alter table public.projects add column visibility text not null default 'private'
      check (visibility in ('private','link','public'));
    update public.projects set visibility = 'public' where is_public;
  end if;
end $$;
alter table public.projects add column if not exists edits jsonb not null default '{}';          -- {placeId: {by, at}} 마지막으로 만진 사람
alter table public.projects add column if not exists last_edited_by text;

create table if not exists public.project_members (
  project_id uuid references public.projects(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  role text not null default 'editor' check (role in ('editor','viewer')),
  name text, added_at timestamptz default now(),
  primary key (project_id, user_id));
create table if not exists public.project_invites (
  token text primary key,
  project_id uuid references public.projects(id) on delete cascade,
  role text not null default 'editor' check (role in ('editor','viewer')),
  created_by uuid references auth.users(id), created_at timestamptz default now(), expires_at timestamptz);
grant select, insert, update, delete on public.project_members, public.project_invites to authenticated;
grant select on public.projects, public.photos, public.comments to anon;     -- 공개 플랜은 로그인 없이도 읽는다 (RLS가 public만 통과)
alter table public.project_members enable row level security;
alter table public.project_invites enable row level security;

create or replace function public.is_member(p uuid) returns boolean language sql security definer stable as
  $$ select exists(select 1 from project_members m where m.project_id = p and m.user_id = auth.uid()) $$;
create or replace function public.is_editor(p uuid) returns boolean language sql security definer stable as
  $$ select exists(select 1 from project_members m where m.project_id = p and m.user_id = auth.uid() and m.role = 'editor') $$;

drop policy if exists "own projects" on public.projects;
drop policy if exists "public projects readable" on public.projects;
drop policy if exists "projects read"   on public.projects;
drop policy if exists "projects insert" on public.projects;
drop policy if exists "projects update" on public.projects;
drop policy if exists "projects delete" on public.projects;
create policy "projects read"   on public.projects for select using (auth.uid() = user_id or visibility = 'public' or is_member(id));
create policy "projects insert" on public.projects for insert with check (auth.uid() = user_id);
create policy "projects update" on public.projects for update using (auth.uid() = user_id or is_editor(id)) with check (auth.uid() = user_id or is_editor(id));
create policy "projects delete" on public.projects for delete using (auth.uid() = user_id);

drop policy if exists "own photos" on public.photos;
drop policy if exists "photos read"   on public.photos;
drop policy if exists "photos insert" on public.photos;
drop policy if exists "photos update" on public.photos;
drop policy if exists "photos delete" on public.photos;
create policy "photos read"   on public.photos for select using (exists (select 1 from public.projects p where p.id = project_id and (p.visibility = 'public' or p.user_id = auth.uid() or is_member(p.id))));
create policy "photos insert" on public.photos for insert with check (auth.uid() = user_id and exists (select 1 from public.projects p where p.id = project_id and (p.user_id = auth.uid() or is_editor(p.id))));
create policy "photos update" on public.photos for update using (auth.uid() = user_id or exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()));
create policy "photos delete" on public.photos for delete using (auth.uid() = user_id or exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()));

drop policy if exists "own photo files" on storage.objects;
drop policy if exists "photo files read"   on storage.objects;
drop policy if exists "photo files insert" on storage.objects;
drop policy if exists "photo files delete" on storage.objects;
create policy "photo files read" on storage.objects for select
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text
         or exists (select 1 from public.projects p where p.id::text = (storage.foldername(name))[2] and (p.visibility = 'public' or p.user_id = auth.uid() or is_member(p.id)))));
create policy "photo files insert" on storage.objects for insert with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photo files delete" on storage.objects for delete using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "members read"   on public.project_members;
drop policy if exists "members manage" on public.project_members;
drop policy if exists "members leave"  on public.project_members;
drop policy if exists "invites owner"  on public.project_invites;
create policy "members read"   on public.project_members for select using (user_id = auth.uid() or is_member(project_id) or exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()));
create policy "members manage" on public.project_members for all using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())) with check (exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()));
create policy "members leave"  on public.project_members for delete using (user_id = auth.uid());
create policy "invites owner"  on public.project_invites for all using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid())) with check (exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()));

-- 초대 수락: 토큰을 아는 로그인 사용자가 자기를 멤버로 넣는다 (초대 표는 못 읽어도 되게 definer)
create or replace function public.accept_invite(t text, display_name text) returns uuid language plpgsql security definer as $$
declare inv project_invites%rowtype;
begin
  select * into inv from project_invites where token = t and (expires_at is null or expires_at > now());
  if not found then raise exception '초대가 없거나 만료됐다'; end if;
  insert into project_members (project_id, user_id, role, name) values (inv.project_id, auth.uid(), inv.role, display_name)
    on conflict (project_id, user_id) do update set role = excluded.role, name = excluded.name;
  return inv.project_id;
end $$;
grant execute on function public.accept_invite(text, text) to authenticated;

drop policy if exists "comments on public projects readable" on public.comments;
drop policy if exists "comments read" on public.comments;
create policy "comments read" on public.comments for select using (exists (select 1 from public.projects p where p.id = project_id and (p.visibility = 'public' or p.user_id = auth.uid() or is_member(p.id))));

insert into public._migrations (id) values ('0002_sharing') on conflict (id) do nothing;

commit;
