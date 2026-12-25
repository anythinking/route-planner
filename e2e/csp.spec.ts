import { test, expect, Page } from '@playwright/test';

// CSP — 화면을 도는 동안 위반이 0이고, 끼워 넣은 인라인 스크립트(onerror)는 막힌다
const PLAN = 'c=london&d=2&p=stpaul:0,tate:0,borough:0';

async function watch(page: Page) {
  const seen: string[] = [];
  page.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) seen.push(m.text()); });
  await page.addInitScript(() => {
    (window as any).__csp = [];
    document.addEventListener('securitypolicyviolation', e => (window as any).__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  return async () => [...seen, ...await page.evaluate(() => (window as any).__csp as string[])];
}

test('홈·플랜(지도, 3D, ☀)·검색·가이드·내 여행을 도는 동안 CSP 위반 0', async ({ page }) => {
  // 검색 서버는 가짜 답으로 — 요청이 CSP 를 통과해야 가로채기까지 온다
  await page.route('https://nominatim.openstreetmap.org/**', r => r.fulfill({ json: [{ display_name: '빅벤, 런던', name: '빅벤', lat: '51.5007', lon: '-0.1246', type: 'attraction' }] }));
  await page.route('https://www.wikidata.org/**', r => r.fulfill({ json: { search: [] } }));
  const violations = await watch(page);
  await page.goto('/#tab=home');
  await expect(page.locator('.card').first()).toBeVisible();
  expect(await violations()).toEqual([]);
  await page.goto('/#' + PLAN);
  await expect(page.locator('#map canvas.maplibregl-canvas')).toBeVisible();
  await page.locator('#btn3d').click();
  await expect(page.locator('#btn3d')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#btnsun').click();
  await expect(page.locator('#sunbox')).toContainText('해와 그림자');
  await page.locator('.v2tabs .tab', { hasText: '담기' }).click();   // 검색은 담기 탭에 (12-25)
  await page.getByPlaceholder('장소 검색').fill('빅벤');
  await page.getByRole('button', { name: '장소 검색' }).click();
  await expect(page.locator('.result').first()).toContainText('빅벤');
  expect(await violations()).toEqual([]);
  await page.goto('/#tab=guide');
  await page.goto('/#tab=mine');
  await expect(page.locator('nav.authline')).toBeVisible();
  expect(await violations()).toEqual([]);
});

test('끼워 넣은 <img onerror> 는 실행되지 않는다', async ({ page }) => {
  const violations = await watch(page);
  await page.goto('/?local=1#tab=home');
  await expect(page.locator('.card').first()).toBeVisible();
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<img src=x onerror="window.__x=1">'));
  await expect.poll(async () => (await violations()).some(v => v.startsWith('script-src'))).toBe(true);
  expect(await page.evaluate(() => (window as any).__x)).toBeUndefined();
});
