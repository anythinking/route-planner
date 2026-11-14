import { test, expect } from '@playwright/test';
import { useLocalServer, admin, makeTrip, share, addPhoto, filesIn, sql, loginForm, type Cred } from './server';

// c-9 회원 탈퇴 — 실제 서버(RLS·저장소 정책·탈퇴 함수)에서. 지워질 사람은 시험마다 새로 만든다(주인·편집자 계정은 다른 시험이 쓴다)
test('같이 쓰는 여행을 가진 사람이 탈퇴하면: 개수를 먼저 묻고, 그 여행의 파일(남이 올린 것 포함)이 0개가 되고, 남의 여행 파일은 남는다', async ({ page }) => {
  const leaver: Cred = { email: `leaver${Date.now()}@test.local`, password: 'test-leaver-1234', name: '떠날 사람' };
  await admin('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: leaver.email, password: leaver.password, email_confirm: true, user_metadata: { full_name: leaver.name } }) });
  // 떠날 사람의 여행 하나를 편집자와 같이 쓰고, 둘이 사진을 한 장씩 올린다. 편집자 자기 여행에도 사진 한 장
  const trip = await makeTrip(leaver, '같이 쓰는 런던');
  await share(leaver, 'editor', trip);
  await addPhoto(leaver, trip); await addPhoto('editor', trip);
  const theirs = await makeTrip('editor', '편집자 자기 여행'); await addPhoto('editor', theirs);
  expect(filesIn(trip)).toHaveLength(2);

  await useLocalServer(page);
  await page.goto('/#tab=mine'); await loginForm(page, leaver.email, leaver.password);
  await expect(page.getByRole('button', { name: '지금 플랜으로 새 여행' })).toBeVisible();
  await page.goto('/#tab=account');
  await expect(page.locator('.shared-loss')).toContainText('같이 쓰는 내 여행 1개');
  await page.getByPlaceholder('탈퇴 라고 적어 주세요').fill('탈퇴');
  let msg = ''; page.once('dialog', d => { msg = d.message(); d.accept(); });
  await page.getByRole('button', { name: '탈퇴하기' }).click();
  await expect(page.locator('.hero h2')).toHaveText('어디로 가세요?');   // 홈으로
  expect(msg).toContain('같이 쓰는 내 여행 1개');

  expect(filesIn(trip)).toEqual([]);                                    // 남이 올린 사진까지
  expect(filesIn(theirs)).toHaveLength(1);                              // 편집자 자기 여행은 그대로
  expect(sql(`select count(*) from auth.users where email = '${leaver.email}'`)).toBe('0');
  expect(sql(`select count(*) from public.projects where id = '${trip}'`)).toBe('0');
});
