-- 0001 기본 표 — 여행(projects)·사진(photos)·댓글(comments)과 「내 것만」 권한.
-- 내용: docs/supabase.sql 전부 + docs/supabase.md 의 준비물 체크(packing)·공개 스위치(is_public)·댓글 표.
--       0002 가 is_public·comments 를 참조하므로 빈 DB 에서 번호순으로 돌리려면 셋이 여기 있어야 한다.
-- 사전 조건: 0000_ledger 를 먼저 돌린다. Storage 에 photos 버킷(Private)이 있어야 사진 파일 정책이 의미가 있다.
-- 다시 돌려도 안전하다: 원장에 0001_base 가 있으면 첫 블록에서 멈추고 아무것도 바꾸지 않는다.
-- 원장 없이 돌려도 표·열은 if not exists, 정책은 지우고 다시 만든다. 단 0002 가 이미 넓혀 둔 정책이 있으면
-- 「내 것만」 옛 정책을 되살리지 않는다(되살리면 is_public 으로 다시 읽기가 열린다).

begin;

do $$
begin
  if to_regclass('public._migrations') is not null then
    if exists (select 1 from public._migrations where id = '0001_base') then
      raise exception '0001_base 는 이미 적용됨 — 아무것도 바꾸지 않았다';
    end if;
  end if;
end $$;

-- 여행(프로젝트)
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  city text not null,
  hash text not null default '',          -- 플랜 상태 (URL 해시 그대로)
  shopping jsonb not null default '[]',   -- [{text, done}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.projects add column if not exists packing jsonb not null default '{}';           -- 준비물 체크
alter table public.projects add column if not exists is_public boolean not null default false;      -- 공개 스위치 (0002 의 visibility 로 옮겨 간다)

-- 사진
create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  path text not null,                     -- storage 경로 <user_id>/<project_id>/<id>.jpg (photos 버킷 안)
  lat double precision, lng double precision,
  place_id text, note text default '',
  taken_at timestamptz,
  created_at timestamptz not null default now()
);

-- 플랜 댓글
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) <= 1000),
  created_at timestamptz not null default now()
);

-- 「Automatically expose new tables」를 껐으므로 로그인 사용자 역할에 표 권한을 직접 준다
grant select, insert, update, delete on public.projects, public.photos to authenticated;
grant select, insert, delete on public.comments to authenticated;

-- 행 단위 권한: 내 것만 보고 고친다
alter table public.projects enable row level security;
alter table public.photos   enable row level security;
alter table public.comments enable row level security;

do $$
begin
  -- 0002 의 "projects read" 가 있으면 이 묶음은 이미 대체됐다
  if not exists (select 1 from pg_policy where polrelid = 'public.projects'::regclass and polname = 'projects read') then
    drop policy if exists "own projects" on public.projects;
    create policy "own projects" on public.projects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
    drop policy if exists "public projects readable" on public.projects;
    create policy "public projects readable" on public.projects for select using (is_public);
  end if;

  if not exists (select 1 from pg_policy where polrelid = 'public.photos'::regclass and polname = 'photos read') then
    drop policy if exists "own photos" on public.photos;
    create policy "own photos" on public.photos for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;

  if not exists (select 1 from pg_policy where polrelid = 'public.comments'::regclass and polname = 'comments read') then
    drop policy if exists "comments on public projects readable" on public.comments;
    create policy "comments on public projects readable" on public.comments for select
      using (exists (select 1 from public.projects p where p.id = project_id and (p.is_public or p.user_id = auth.uid())));
  end if;

  -- 사진 파일도 내 폴더만
  if not exists (select 1 from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'photo files read') then
    drop policy if exists "own photo files" on storage.objects;
    create policy "own photo files" on storage.objects for all
      using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text)
      with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;

drop policy if exists "own comments" on public.comments;
create policy "own comments" on public.comments for insert with check (auth.uid() = user_id);
drop policy if exists "delete own comments" on public.comments;
create policy "delete own comments" on public.comments for delete using (auth.uid() = user_id);

insert into public._migrations (id) values ('0001_base') on conflict (id) do nothing;

commit;
