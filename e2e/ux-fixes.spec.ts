import { test, expect, Page } from '@playwright/test';

// 사용성 감사(design-ux)에서 고친 것 — 결과가 화면 밖에 있던 문제, 옮긴 뒤 반응, 지도 범례, 로그인 전 저장 안내
const PLAN = 'c=london&d=3&p=stpaul:0,borough:0,tower:0,buckingham:0,britishmuseum:0,shard:0';
let n = 0; const go = (page: Page, hash: string) => page.goto(`/?local=1&n=${++n}#${hash}`);
async function fresh(page: Page) { await go(page, 'tab=home'); await page.evaluate(() => localStorage.clear()); }
const ready = (page: Page) => page.locator('.v2tabs').waitFor();   // 플랜이 다 그려질 때까지
const tab = (page: Page, name: string) => page.locator('.v2tabs .tab', { hasText: name }).click();   // 패널 탭 — 전부 · 확정 · 담기 (12-25)

test('고른 곳이 있으면 「전부」 탭(일정)이 먼저 열리고, 담기 탭의 설명은 접혀 있다 (12-25 탭 셋)', async ({ page }) => {
  await fresh(page); await go(page, PLAN); await ready(page);
  await expect(page.locator('.v2tabs .tab.on')).toContainText('전부');
  await expect(page.locator('.v2lines')).toBeVisible();
  await expect(page.locator('.v2pickbox')).toHaveCount(0);
  await tab(page, '담기');
  await expect(page.locator('.v2pickbox p.note')).toHaveCount(0);
  await page.locator('.v2pickbox .notebtn').first().click();
  await expect(page.locator('.v2pickbox p.note')).toHaveCount(1);
});

test('빈 플랜에선 담기 탭이 먼저다', async ({ page }) => {
  await fresh(page); await go(page, 'tab=plan&c=london&d=3'); await ready(page);
  await expect(page.locator('.v2tabs .tab.on')).toContainText('담기');
  await expect(page.locator('.v2pickbox')).toBeVisible();
  await expect(page.locator('.v2tabs .tab', { hasText: '확정' })).toBeDisabled();   // 확정한 곳이 없으면 열 게 없다
});

test('옮기기로 다른 날에 보내면 알림이 뜨고, 알림의 되돌리기로 돌아온다', async ({ page }) => {
  await fresh(page); await go(page, PLAN);
  const mv = page.locator('section.line').first().locator('select.mv').first();
  const label = (await mv.locator('option').allTextContents()).find(o => o.includes('일차로'))!;
  await mv.selectOption({ label });
  await expect.poll(() => page.evaluate(() => location.hash)).toContain('o=');   // 직접 배정으로 굳었다
  const t = page.locator('#toast'); await expect(t).toBeVisible(); await expect(t).toContainText(`→ ${label.replace('로', '')}`);
  await t.getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(() => page.evaluate(() => location.hash)).not.toContain('o=');   // 자동 배정으로 돌아왔다
});

test('지도에 날 색 범례가 있다 — 플랜에서만', async ({ page }) => {
  await fresh(page); await go(page, PLAN);
  await expect(page.locator('#maplegend')).toBeVisible(); await expect(page.locator('#maplegend span')).toHaveCount(3);
  await page.locator('#tabs').getByRole('button', { name: '가이드', exact: true }).click();
  await expect(page.locator('#maplegend')).toBeHidden();
});

test.describe('휴대폰 폭', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test('담기 목록으로 내려가면 「일정 보기」 띠가 뜨고, 누르면 노선으로 올라간다', async ({ page }) => {
    await fresh(page); await go(page, PLAN);
    await ready(page); await tab(page, '담기'); await page.locator('.v2pickbox').waitFor();
    const bar = page.locator('#planbar');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(bar).toBeVisible(); await expect(bar).toContainText('3일 · 6곳');
    await bar.click();
    await expect(page.locator('.v2lines')).toBeInViewport();
  });
  test('정거장 줄의 단추가 카드 밖으로 잘리지 않고, 손잡이가 시각과 겹치지 않는다', async ({ page }) => {
    await fresh(page); await go(page, PLAN);
    const li = page.locator('.line li.stn').first(); await li.scrollIntoViewIfNeeded();
    const r = await li.evaluate(el => { const card = el.closest('.line')!.getBoundingClientRect(); const out = [...el.querySelectorAll('button,select')].filter(b => b.getBoundingClientRect().right > card.right + 1).length; const g = el.querySelector('.grip')!.getBoundingClientRect(), t = el.querySelector('time')!; const range = document.createRange(); range.selectNodeContents(t.firstChild!); const tr = range.getBoundingClientRect(); return { out, overlap: g.right > tr.left && g.left < tr.right }; });
    expect(r).toEqual({ out: 0, overlap: false });
  });
});

test('로그아웃 상태로 「여행으로 저장」을 누르면 왜 왔는지 알려 준다', async ({ page }) => {
  await fresh(page); await go(page, PLAN);
  await page.getByRole('button', { name: '여행으로 저장' }).click();
  await expect(page.locator('.pendingnote')).toContainText('런던 3일 플랜을 저장하려면');
});

test('검색 단추 — 바깥 지도가 못 찾아도 담기 목록에 있는 곳은 결과에 뜨고, 담기로 그날에 들어간다 (c-1)', async ({ page }) => {
  await page.route(/nominatim|wikidata/, r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('nominatim') ? '[]' : '{"search":[]}' }));
  await fresh(page); await go(page, 'tab=plan&c=cebu&d=2'); await ready(page);
  await page.locator('.v2add .search input').fill('마젤란');
  await page.getByRole('button', { name: '장소 검색' }).click();
  const card = page.locator('.result.local'); await expect(card).toHaveCount(1); await expect(card).toContainText('마젤란 십자가');
  await expect(page.getByText('이 도시 안에서 못 찾았어요')).toHaveCount(0);
  await card.getByRole('button', { name: '담기' }).click();
  await expect(page.locator('.v2pool')).toContainText('마젤란 십자가');   // 날을 안 고르면 미정으로 (11-15)
  await page.locator('.v2pool .row.place', { hasText: '마젤란 십자가' }).locator('select.mv').selectOption('0');
  await tab(page, '전부');
  await expect(page.locator('section.line').first()).toContainText('마젤란 십자가');
});

// 11-15 영철: 담을 때마다 1·2일차로 멋대로 흩어져 나중에 다시 찾아 옮겨야 했다 → 미정에 쌓아 두고 한 번에 나눈다
test('담으면 미정으로 모이고, 「날짜별로 나누기」로 한 번에 날에 들어간다 (c-1)', async ({ page }) => {
  await fresh(page); await go(page, 'tab=plan&c=london&d=2'); await ready(page);
  await expect(page.locator('.addrow')).toContainText('담으면');
  for (const nm of ['세인트폴', '버킹엄 궁전', '영국 박물관']) await page.locator('.v2pickbox .row.place', { hasText: nm }).locator('input[type=checkbox]').check();
  const pool = page.locator('.v2pool');
  await expect(pool.locator('.row.place')).toHaveCount(3);
  await expect(page.locator('section.line li.stn')).toHaveCount(0);   // 아직 어느 날에도 안 들어갔다
  await pool.getByRole('button', { name: '날짜별로 나누기' }).click();
  await expect(page.locator('.v2pool')).toHaveCount(0);
  await tab(page, '전부');
  await expect(page.locator('section.line li.stn')).toHaveCount(3);
});

test('「담으면」에서 2일차를 고르면 체크한 곳이 바로 2일차로 들어간다 (c-1)', async ({ page }) => {
  await fresh(page); await go(page, 'tab=plan&c=london&d=2'); await ready(page);
  await page.locator('.addrow').getByRole('button', { name: '2일차' }).click();
  await page.locator('.v2pickbox .row.place', { hasText: '영국 박물관' }).locator('input[type=checkbox]').check();
  await expect(page.locator('.v2pool')).toHaveCount(0);
  await tab(page, '전부');
  await expect(page.locator('section.line').nth(1)).toContainText('영국 박물관');
});

test('이미 나뉜 플랜에 하나 더 담아도 먼저 정한 날들은 그대로다 (c-1)', async ({ page }) => {
  await fresh(page); await go(page, 'tab=plan&c=london&d=2&p=stpaul:0,borough:0,tower:0&o=stpaul,borough|tower'); await ready(page); await tab(page, '담기');
  await page.locator('.v2pickbox .row.place', { hasText: '영국 박물관' }).locator('input[type=checkbox]').check();
  await expect(page.locator('.v2pool')).toContainText('영국 박물관');
  await tab(page, '전부');
  await expect(page.locator('section.line').first()).toContainText('세인트폴');
  await expect(page.locator('section.line').nth(1)).toContainText('런던탑');
});

