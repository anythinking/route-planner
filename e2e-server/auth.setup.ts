// 로그인은 사람마다 한 번만 — 실제 로그인 화면(이메일·비밀번호)으로 들어가 브라우저 상태를 파일로 남긴다.
// 다른 시험은 이 파일(storageState)로 「이미 로그인한 브라우저」를 연다.
import { test as setup, expect } from '@playwright/test';
import { USERS, authFile, useLocalServer, type Who } from './server';

for (const who of Object.keys(USERS) as Who[]) {
  setup(`${who} 로그인`, async ({ page }) => {
    const u = USERS[who];
    await useLocalServer(page);
    await page.goto('/#tab=mine');
    await page.getByLabel('이메일').fill(u.email);
    await page.getByLabel('비밀번호', { exact: true }).fill(u.password);
    await page.getByRole('button', { name: '로그인', exact: true }).last().click();
    await expect(page.getByRole('button', { name: '지금 플랜으로 새 여행' })).toBeVisible();
    await page.context().storageState({ path: authFile(who) });
  });
}
