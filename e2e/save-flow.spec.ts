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

test('열어 둔 여행을 고치면 저장 단추에 점이 붙고, 창을 닫으려 하면 경고가 뜬다', async ({ page }) => {
  await fresh(page); await signIn(page);
  await go(page, PLAN);
  await page.getByRole('button', { name: '여행으로 저장' }).click();
  await page.locator('.result.ask').getByRole('button', { name: '저장' }).click();
  await expect(page).toHaveURL(/pr=/);
  const sv = page.locator('.v2head > .btn.primary');
  await expect(sv).toHaveText('저장'); await expect(sv).not.toHaveClass(/dirty/);
  await page.getByRole('button', { name: '+ 하루 추가' }).click();
  await expect(sv).toHaveClass(/dirty/);
  let kind = ''; page.once('dialog', d => { kind = d.type(); d.dismiss(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => kind).toBe('beforeunload');
});

test('저장하면 점이 사라지고 창을 닫아도 경고가 없다', async ({ page }) => {
  await fresh(page); await signIn(page);
  await go(page, PLAN);
  await page.getByRole('button', { name: '여행으로 저장' }).click();
  await page.locator('.result.ask').getByRole('button', { name: '저장' }).click();
  await expect(page).toHaveURL(/pr=/);
  await page.getByRole('button', { name: '+ 하루 추가' }).click();
  const sv = page.locator('.v2head > .btn.primary'); await expect(sv).toHaveClass(/dirty/);
  await sv.click(); await expect(sv).not.toHaveClass(/dirty/);
  expect(await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })).toBe(false);
});

test('로그아웃 상태로 플랜→저장→가입하면 아까 플랜을 저장할지 묻고, 저장하면 같은 플랜이 내 여행에 들어간다', async ({ page }) => {
  await fresh(page);
  await go(page, PLAN);
  await page.getByRole('button', { name: '여행으로 저장' }).click();
  await page.getByPlaceholder('이름', { exact: true }).fill('새사람'); await page.getByRole('button', { name: '시작' }).click();
  const box = page.locator('.carry.pending'); await expect(box).toContainText('로그인 전에 만든 플랜');
  await box.getByRole('button', { name: '여행으로 저장' }).click();
  await expect(page).toHaveURL(/pr=/);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('rp.projects.local') || '[]'));
  expect(saved.length).toBe(1);
  expect(saved[0].hash).toBe('c=london&d=2&t=570&e=1140&p=borough%3A0%2Cstpaul%3A0%2Ctower%3A0');
  expect(await page.evaluate(() => localStorage.getItem('rp.pendingPlan'))).toBeNull();
});

test('로그인 전 플랜을 「버리기」하면 다시 묻지 않는다', async ({ page }) => {
  await fresh(page);
  await go(page, PLAN);
  await page.getByRole('button', { name: '여행으로 저장' }).click();
  await page.getByPlaceholder('이름', { exact: true }).fill('새사람'); await page.getByRole('button', { name: '시작' }).click();
  await page.locator('.carry.pending').getByRole('button', { name: '버리기' }).click();
  await expect(page.locator('.carry.pending')).toHaveCount(0);
  await page.reload(); await expect(page.getByRole('button', { name: '지금 플랜으로 새 여행' })).toBeVisible();
  await expect(page.locator('.carry.pending')).toHaveCount(0);
});
