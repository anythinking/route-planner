// 시험 전에 한 번 — 로컬 서버를 비우고 시험 계정(주인·편집자)을 새로 만든다
import { env, sql, admin, USERS } from './server';

export default async function () {
  try { env(); } catch { throw new Error('로컬 Supabase 가 꺼져 있다 — 저장소 폴더에서 `supabase start` 를 먼저 돌린다'); }
  await admin('/storage/v1/bucket/photos/empty', { method: 'POST' });   // 저장소 파일은 SQL 로 못 지운다(보호 장치) — 저장소 API 로
  sql(`truncate public.projects cascade; delete from auth.users where email like '%@test.local';`);
  for (const u of Object.values(USERS))
    await admin('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.name } }) });
}
