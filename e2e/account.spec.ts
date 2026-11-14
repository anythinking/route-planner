import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// 탈퇴 화면 — 같이 쓰는 여행이 있으면 몇 개가 사라지는지 먼저 보여 준다.
// 계정 서버 없이 보려고 브라우저 저장의 accountImpact 만 「같이 쓰는 여행 2개」로 바꿔 내려보낸다
let n = 0; const go = (page: Page, hash: string) => page.goto(`/?local=1&n=${++n}#${hash}`);
async function signIn(page: Page) {
  await go(page, 'tab=home'); await page.evaluate(() => localStorage.clear());
  await go(page, 'tab=mine'); await page.getByPlaceholder('이름', { exact: true }).fill('테스터'); await page.getByRole('button', { name: '시작' }).click();
  await expect(page.getByRole('button', { name: '지금 플랜으로 새 여행' })).toBeVisible();
}
test('같이 쓰는 여행이 있으면 탈퇴 칸과 확인 창에 개수가 뜬다', async ({ page }) => {
  const src = readFileSync('src/store.js', 'utf8').replace('async accountImpact() { return { sharedTrips: 0 }; }', 'async accountImpact() { return { sharedTrips: 2 }; }');
  expect(src).toContain('sharedTrips: 2');
  await page.route(/\/src\/store\.js(\?|$)/, r => r.fulfill({ body: src, contentType: 'text/javascript' }));
  await signIn(page); await go(page, 'tab=account');
  await expect(page.locator('.shared-loss')).toContainText('같이 쓰는 내 여행 2개');
  await page.getByPlaceholder('탈퇴 라고 적어 주세요').fill('탈퇴');
  let msg = ''; page.once('dialog', d => { msg = d.message(); d.dismiss(); });
  await page.getByRole('button', { name: '탈퇴하기' }).click();
  await expect.poll(() => msg).toContain('같이 쓰는 내 여행 2개');
});

test('같이 쓰는 여행이 없으면 개수 줄은 숨는다', async ({ page }) => {
  await signIn(page); await go(page, 'tab=account');
  await expect(page.getByRole('heading', { name: '회원 탈퇴' })).toBeVisible();
  await expect(page.locator('.shared-loss')).toBeHidden();
});
