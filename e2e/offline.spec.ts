import { test, expect, Page } from '@playwright/test';

// service worker — 한 번 연 플랜은 오프라인으로 새로고침해도 노선도가 그려지고, 새 버전이 깔리면 옛 버전 캐시는 지워진다.
// 로컬 개발(localhost)에선 rp.sw=1 일 때만 등록한다
const PLAN = 'c=london&d=2&p=stpaul:0,tate:0,borough:0,tower:0';
async function withSw(page: Page) {
  await page.goto('/?local=1#tab=home');
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('rp.sw', '1'); });
  await page.goto('/?local=1&sw=1#' + PLAN);   // 해시만 바꾸면 같은 문서라 등록 코드가 다시 돌지 않는다
  await page.locator('.v2lines').waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // 미리 담기는 importmap 에 적힌 모듈뿐이다 — SW 가 잡은 뒤 한 번 더 열어 importmap 밖 모듈(bump 전 새 파일)까지 담는다
  await page.reload(); await page.locator('.v2lines').waitFor();
}

test('플랜을 한 번 연 뒤 오프라인으로 새로고침해도 날별 노선도가 그려진다', async ({ page, context }) => {
  await withSw(page);
  const online = await page.locator('.v2lines').innerText();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.v2lines')).toBeVisible();
  expect(await page.locator('.v2lines').innerText()).toBe(online);
  for (const name of ['세인트폴', '테이트 모던', '버러 마켓', '런던탑']) await expect(page.locator('.v2lines')).toContainText(name);
  await context.setOffline(false);
});

test('새 버전 sw.js 가 켜지면 옛 버전 캐시가 지워지고 지도 타일 캐시는 남는다', async ({ page, context }) => {
  await withSw(page);
  const cur = await page.evaluate(() => navigator.serviceWorker.controller!.scriptURL.match(/v=(\d+)/)![1]);
  await expect.poll(() => page.evaluate(() => caches.keys())).toContain(`algotrip-v${cur}`);
  await page.evaluate(async () => { const c = await caches.open('algotrip-tiles'); await c.put('https://tiles.openfreemap.org/x', new Response('x')); });
  await page.evaluate(v => navigator.serviceWorker.register('sw.js?v=' + v), cur);   // 새로고침 때 화면이 건 등록이 먼저 끝나게 — 등록은 차례로 처리된다
  await page.evaluate(() => navigator.serviceWorker.register('sw.js?v=999999999999'));   // npm run bump 뒤 index.html 이 하는 등록과 같다
  // 보통은 skipWaiting 으로 바로 켜지지만, 여러 테스트가 한꺼번에 돌 때 대기에 머무는 일이 있다 — 탭을 닫고 같은 범위의 다른 문서를 열면 켜진다
  await page.close();
  const p2 = await context.newPage();
  await p2.goto('/manifest.webmanifest');
  await expect.poll(() => p2.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL || '')).toContain('v=999999999999');
  await expect.poll(() => p2.evaluate(() => caches.keys())).not.toContain(`algotrip-v${cur}`);
  expect(await p2.evaluate(() => caches.keys())).toEqual(expect.arrayContaining(['algotrip-tiles', 'algotrip-v999999999999']));
});
