import { test, expect, Page } from '@playwright/test';

// 사용성 감사(design-ux)에서 고친 것 — 결과가 화면 밖에 있던 문제, 옮긴 뒤 반응, 지도 범례, 로그인 전 저장 안내
const PLAN = 'c=london&d=3&p=stpaul:0,borough:0,tower:0,buckingham:0,britishmuseum:0,shard:0';
let n = 0; const go = (page: Page, hash: string) => page.goto(`/?local=1&n=${++n}#${hash}`);
async function fresh(page: Page) { await go(page, 'tab=home'); await page.evaluate(() => localStorage.clear()); }
const ready = (page: Page) => page.locator('.v2pickbox').waitFor();   // 플랜이 다 그려질 때까지

test('고른 곳이 있어도 담기 목록이 날짜별 노선 위에 그대로 있고, 설명은 접혀 있다 (11-14 영철: 고르면 담기가 밑으로 가 헷갈렸다)', async ({ page }) => {
  await fresh(page); await go(page, PLAN); await ready(page);
  const order = await page.evaluate(() => { const l = document.querySelector('.v2lines')!, k = document.querySelector('.v2pickbox')!; return !!(k.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING); });
  expect(order).toBe(true);
  await expect(page.locator('.v2pickbox p.note')).toHaveCount(0);
  await page.locator('.v2pickbox .notebtn').first().click();
  await expect(page.locator('.v2pickbox p.note')).toHaveCount(1);
});

test('빈 플랜에선 담기 목록이 먼저다', async ({ page }) => {
  await fresh(page); await go(page, 'tab=plan&c=london&d=3'); await ready(page);
  const order = await page.evaluate(() => { const l = document.querySelector('.v2lines')!, k = document.querySelector('.v2pickbox')!; return !!(k.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING); });
  expect(order).toBe(true);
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
    await ready(page); await page.locator('.v2lines').waitFor();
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
  await expect(page.locator('section.line').first()).toContainText('마젤란 십자가');
});

