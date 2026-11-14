import { test, expect, Page } from '@playwright/test';

// 저장 흐름 — 브라우저 저장(?local=1)으로 시험한다. 계정 서버 쪽은 같은 store 인터페이스를 쓴다
const PLAN = 'c=london&d=2&p=stpaul:0,borough:0,tower:0';
// 이름 칸은 exact 로 잡는다 — 그냥 '이름'은 홈의 「도시 이름」 검색칸에도 걸려, 내 여행이 뜨기 전에 거기 적는 일이 있었다
let n = 0; const go = (page: Page, hash: string) => page.goto(`/?local=1&n=${++n}#${hash}`);
async function fresh(page: Page) { await go(page, 'tab=home'); await page.evaluate(() => localStorage.clear()); }
async function signIn(page: Page, name = '테스터') { await go(page, 'tab=mine'); await page.getByPlaceholder('이름', { exact: true }).fill(name); await page.getByRole('button', { name: '시작' }).click(); await expect(page.getByRole('button', { name: '지금 플랜으로 새 여행' })).toBeVisible(); }
const rpKeys = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('rp.')));

test('브라우저 저장에서 「남은 여행도 지우기」를 고르고 로그아웃하면 rp. 저장이 0개', async ({ page }) => {
  await fresh(page); await signIn(page);
  page.once('dialog', d => d.accept('런던'));
  await page.getByRole('button', { name: '지금 플랜으로 새 여행' }).click();
  await expect(page.locator('.crumb')).toBeVisible();
  expect((await rpKeys(page)).length).toBeGreaterThan(0);
  await go(page, 'tab=account');
  await page.getByLabel('이 브라우저에 남은 여행도 지우기').check();
  page.once('dialog', d => d.accept());
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page.getByPlaceholder('이름', { exact: true })).toBeVisible();
  expect(await rpKeys(page)).toEqual([]);
});
