-- 서버 상태 조회 — 읽기 전용. Supabase 대시보드 → SQL Editor 에 통째로 붙여 Run.
-- 아무것도 바꾸지 않는다(select 하나). SQL Editor 는 마지막 문장의 결과만 보여 주므로 전부 한 문장으로 묶었다.
-- 결과 열: 순서 · 구역 · 대상 · 내용. 「순서」로 정렬돼 나온다. 결과 표를 통째로 복사해 넘기면 된다.
--
-- 구역 목록
--   01 원장          supabase/migrations 중 어떤 번호가 적용됐나 (_migrations 표가 없으면 그렇다고 나온다)
--   02 RLS           표마다 행 단위 권한이 켜져 있나
--   03 정책          projects·photos·project_members·project_invites·comments·storage.objects 의 정책 — 이름·명령·역할·using·with check
--   04 함수          is_member·is_editor·accept_invite·delete_my_account(+0004 트리거 함수) — definer 여부·search_path·실행 권한
--   05 표 권한       anon·authenticated·PUBLIC 이 표 단위로 가진 권한
--   06 열 권한       열 단위로만 준 권한(표 단위 권한으로 생긴 것은 뺐다)
--   07 열            표마다 열·타입·null 허용·기본값
--   08 제약          check·FK·PK 와 검증(validated) 여부
--   09 트리거        사용자 트리거
--   10 인덱스        표별 인덱스 정의
--   11 버킷          storage.buckets 의 photos 설정
--   12 크기          projects 의 hash·edits·shopping 최대 크기와 행 수
--   13 고아 파일     저장소엔 있는데 photos.path 에 없는 파일 수
--   14 초대          만료(expires_at)가 비어 있는 초대 수
--   15 제약 위반     0004 의 길이·모양 제약을 지금 어기는 기존 행 수 (0 이어야 validate 해도 된다)

with
tbls(t) as (values ('projects'), ('photos'), ('project_members'), ('project_invites'), ('comments'), ('_migrations')),
rel as (
  select c.oid, c.relname, c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in (select t from tbls)
)
-- 01 원장 ─ 적용된 마이그레이션 id
select 1 as 순서, '01 원장' as 구역, '_migrations' as 대상,
       case when to_regclass('public._migrations') is null then '(원장 표 없음 — 0000 미적용)'
            else coalesce((xpath('/row/v/text()', query_to_xml(
                   $q$select string_agg(id || ' @ ' || to_char(applied_at, 'YYYY-MM-DD HH24:MI'), ', ' order by id) as v from public._migrations$q$,
                   false, true, '')))[1]::text, '(비어 있음)')
       end as 내용

-- 02 RLS ─ relrowsecurity = true 여야 한다
union all
select 2, '02 RLS', t, coalesce((select case when r.relrowsecurity then '켜짐' else '꺼짐 ⚠️' end from rel r where r.relname = t), '(표 없음)')
from tbls

-- 03 정책 ─ 명령: r=select a=insert w=update d=delete *=all
--           storage.objects / photo files read 의 using 에 foldername(p.name) 이 보이면 0004 전 상태다
--           (파일 이름 대신 여행 이름을 읽어 멤버·공개 여행의 사진 파일이 안 열린다). 0004 후엔 foldername(objects.name).
union all
select 3, '03 정책', c.relnamespace::regnamespace::text || '.' || c.relname || ' / ' || p.polname,
       'cmd=' || p.polcmd::text
       || ' · ' || case when p.polpermissive then 'permissive' else 'restrictive' end
       || ' · roles=' || array_to_string(array(select case when r = 0 then 'public' else r::regrole::text end from unnest(p.polroles) r), ',')
       || ' · using=' || coalesce(pg_get_expr(p.polqual, p.polrelid), '-')
       || ' · check=' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-')
from pg_policy p join pg_class c on c.oid = p.polrelid
where (c.relnamespace = 'public'::regnamespace and c.relname in (select t from tbls))
   or (c.relnamespace = 'storage'::regnamespace and c.relname = 'objects')

-- 04 함수 ─ prosecdef=definer 여부, proconfig 에 search_path 가 있어야 안전, proacl 은 실행 권한(X)
union all
select 4, '04 함수', 'public.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       'definer=' || p.prosecdef
       || ' · config=' || coalesce(array_to_string(p.proconfig, ','), '-')
       || ' · acl=' || coalesce(p.proacl::text, '(기본 — PUBLIC 실행 가능)')
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.proname in ('is_member', 'is_editor', 'accept_invite', 'delete_my_account', 'projects_guard', 'photos_touch_project')
union all
select 4, '04 함수', 'public.' || f, '(없음)'
from unnest(array['is_member', 'is_editor', 'accept_invite', 'delete_my_account']) f
where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f)

-- 05 표 권한 ─ 사이트 역할이 표 단위로 가진 권한 (TRUNCATE 가 있으면 RLS 를 건너뛸 수 있다)
union all
select 5, '05 표 권한', g.table_name || ' / ' || g.grantee,
       string_agg(g.privilege_type, ', ' order by g.privilege_type)
from information_schema.role_table_grants g
where g.table_schema = 'public' and g.table_name in (select t from tbls)
  and g.grantee in ('anon', 'authenticated', 'PUBLIC')
group by g.table_name, g.grantee

-- 06 열 권한 ─ column_privileges 는 표 단위 권한도 열마다 펼쳐 보여 주므로, 표 단위로 이미 가진 권한은 뺀다
union all
select 6, '06 열 권한', cp.table_name || ' / ' || cp.grantee || ' / ' || cp.privilege_type,
       string_agg(cp.column_name, ', ' order by cp.column_name)
from information_schema.column_privileges cp
where cp.table_schema = 'public' and cp.table_name in (select t from tbls)
  and cp.grantee in ('anon', 'authenticated', 'PUBLIC')
  and not exists (select 1 from information_schema.role_table_grants g
                  where g.table_schema = cp.table_schema and g.table_name = cp.table_name
                    and g.grantee = cp.grantee and g.privilege_type = cp.privilege_type)
group by cp.table_name, cp.grantee, cp.privilege_type

-- 07 열 ─ 표·열·타입·null·기본값
union all
select 7, '07 열', c.table_name || '.' || c.column_name,
       c.data_type || case when c.is_nullable = 'NO' then ' not null' else '' end
       || coalesce(' default ' || c.column_default, '')
from information_schema.columns c
where c.table_schema = 'public' and c.table_name in (select t from tbls)

-- 08 제약 ─ contype: c=check f=FK p=PK u=unique · validated=false 면 not valid 로 들어간 것
union all
select 8, '08 제약', r.relname || ' / ' || k.conname,
       'type=' || k.contype::text ||' · validated=' || k.convalidated || ' · ' || pg_get_constraintdef(k.oid)
from pg_constraint k join rel r on r.oid = k.conrelid
where k.contype in ('c', 'f', 'p', 'u')

-- 09 트리거
union all
select 9, '09 트리거', r.relname || ' / ' || tg.tgname,
       pg_get_triggerdef(tg.oid) || case when tg.tgenabled = 'D' then ' (꺼짐)' else '' end
from pg_trigger tg join rel r on r.oid = tg.tgrelid
where not tg.tgisinternal

-- 10 인덱스
union all
select 10, '10 인덱스', i.tablename || ' / ' || i.indexname, i.indexdef
from pg_indexes i
where i.schemaname = 'public' and i.tablename in (select t from tbls)

-- 11 버킷 ─ photos 버킷: 비공개(public=false)여야 하고, 크기·MIME 제한이 0004 로 들어간다
union all
select 11, '11 버킷', b.id,
       'public=' || b.public
       || ' · file_size_limit=' || coalesce(b.file_size_limit::text, '(없음)')
       || ' · allowed_mime_types=' || coalesce(b.allowed_mime_types::text, '(없음)')
from storage.buckets b
where b.id = 'photos'
union all
select 11, '11 버킷', 'photos', '(버킷 없음 ⚠️)'
where not exists (select 1 from storage.buckets where id = 'photos')

-- 12 크기 ─ 0004 한도: hash ≤ 16384 B · edits ≤ 64 KB · shopping ≤ 32 KB (pg_column_size 는 저장 크기라 압축되면 더 작게 나온다)
union all
select 12, '12 크기', 'projects',
       'max(octet_length(hash))=' || coalesce(max(octet_length(hash))::text, '-')
       || ' · max(pg_column_size(edits))=' || coalesce(max(pg_column_size(edits))::text, '-')
       || ' · max(pg_column_size(shopping))=' || coalesce(max(pg_column_size(shopping))::text, '-')
       || ' · count=' || count(*)
from public.projects

-- 13 고아 파일 ─ 저장소(photos 버킷)엔 있는데 photos 표에 행이 없는 파일
union all
select 13, '13 고아 파일', 'storage.objects(photos)',
       count(*)::text || '개'
from storage.objects o
where o.bucket_id = 'photos'
  and not exists (select 1 from public.photos p where p.path = o.name)

-- 14 초대 ─ 만료 없는(무기한) 초대
union all
select 14, '14 초대', 'project_invites',
       'expires_at null=' || count(*) filter (where expires_at is null)
       || ' · 만료됨=' || count(*) filter (where expires_at <= now())
       || ' · 전체=' || count(*)
from public.project_invites

-- 15 제약 위반 ─ 0004 제약을 지금 어기는 행 수. packing·edits·last_edited_by 열이 있어야 돈다(0001·0002 적용 후).
union all
select 15, '15 제약 위반', v.name,
       coalesce((xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %s where not (%s)', v.tbl, v.expr), false, true, '')))[1]::text, '?')
       || '행'
from (values
  ('public.projects',        'projects_name_len',           $c$coalesce(char_length(name) between 1 and 60, true)$c$),
  ('public.projects',        'projects_city_len',           $c$coalesce(char_length(city) <= 80, true)$c$),
  ('public.projects',        'projects_hash_size',          $c$coalesce(octet_length(hash) <= 16384, true)$c$),
  ('public.projects',        'projects_shopping_shape',     $c$coalesce(jsonb_typeof(shopping) = 'array' and octet_length(shopping::text) <= 32768, true)$c$),
  ('public.projects',        'projects_packing_shape',      $c$coalesce(jsonb_typeof(packing) = 'object' and octet_length(packing::text) <= 32768, true)$c$),
  ('public.projects',        'projects_edits_shape',        $c$coalesce(jsonb_typeof(edits) = 'object' and octet_length(edits::text) <= 65536, true)$c$),
  ('public.projects',        'projects_last_edited_by_len', $c$coalesce(char_length(last_edited_by) <= 40, true)$c$),
  ('public.photos',          'photos_note_len',             $c$coalesce(char_length(note) <= 1000, true)$c$),
  ('public.photos',          'photos_path_shape',           $c$path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' and split_part(path, '/', 1) = user_id::text and split_part(path, '/', 2) = project_id::text$c$),
  ('public.project_members', 'project_members_name_len',    $c$coalesce(char_length(name) <= 40, true)$c$)
) as v(tbl, name, expr)

order by 1, 3;
