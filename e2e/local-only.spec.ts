import { test, expect } from '@playwright/test';

// 계정 서버 스크립트를 못 받으면 브라우저 저장으로 넘어가고, 그 사실을 화면에 알린다
test('계정 서버를 못 불러오면 「이 브라우저에만 남고」 띠가 보인다', async ({ page }) => {
  await page.route('**/vendor/supabase-js-*', r => r.abort());
  await page.goto('/#tab=home');
  await expect(page.locator('#local-only')).toContainText('이 브라우저에만 남고');
});

test('?local=1 로 일부러 브라우저 저장을 고르면 알림이 없다', async ({ page }) => {
  await page.goto('/?local=1#tab=home');
  await expect(page.locator('.card').first()).toBeVisible();
  await expect(page.locator('#local-only')).toHaveCount(0);
});
