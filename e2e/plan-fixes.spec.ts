import { test, expect, Page } from '@playwright/test';

// 플랜 화면에서 고친 것들이 다시 깨지지 않게 — 날 「설정」 칸, 저장 직후 목록, 도시를 바꾼 뒤 되돌리기, 계정 기본 설정
const PLAN = 'c=london&d=3&p=stpaul:0,borough:0,tower:0,towerbridge:0,buckingham:0,britishmuseum:0,bigben:0,londoneye:0,hydepark:0,portobello:0,tate:0,shard:0';
const hash = (page: Page) => page.evaluate(() => location.hash);
async function fresh(page: Page) { await page.goto('/?local=1#tab=home'); await page.evaluate(() => localStorage.clear()); }
async function signIn(page: Page) { await page.goto('/?local=1#tab=mine'); await page.getByPlaceholder('이름', { exact: true }).fill('테스터'); await page.getByRole('button', { name: '시작' }).click(); await expect(page.getByRole('button', { name: '지금 플랜으로 새 여행' })).toBeVisible(); }

test.describe('플랜 화면 고친 것', () => {
  test('날 「설정」 칸은 옆 칸을 내린 뒤에도 화면 안에 열리고, 안의 단추를 눌러도 열려 있다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await fresh(page); await page.goto('/?local=1#' + PLAN);
    const line = page.locator('section.line').first(); await expect(line).toBeVisible();
    await page.locator('#side').evaluate(e => e.scrollTo(0, 600));
    await line.locator('details.daycfgbox > summary').click();
    const cfg = line.locator('.daycfg'); await expect(cfg).toBeVisible();
    const box = (await cfg.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(900);
    const hit = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.daycfg'), [box.x + box.width / 2, box.y + box.height / 2]);
    expect(hit).toBe(true);
    await cfg.getByLabel('이 날만 다르게').check();
    await page.locator('section.line').first().locator('.daycfg .stepper button', { hasText: '+' }).first().click();
    await expect(page.locator('section.line').first().locator('details.daycfgbox')).toHaveAttribute('open', '');
    expect(decodeURIComponent(await hash(page))).toContain('ds=0:');
  });

  test('여행으로 저장한 직후 내 여행 목록에 카드가 보인다', async ({ page }) => {
    await fresh(page); await signIn(page);          // 빈 목록을 한 번 본 뒤
    await page.goto('/?local=1#' + PLAN);
    await page.getByRole('button', { name: '여행으로 저장' }).click();
    await page.locator('.result.ask input').fill('런던 봄 3일');
    await page.locator('.result.ask .btn.primary').click();
    await expect(page.locator('.v2head').getByRole('button', { name: '← 여행' })).toBeVisible();
    await page.locator('#tabs').getByRole('button', { name: '내 여행', exact: true }).click();
    await expect(page.locator('.card', { hasText: '런던 봄 3일' }).first()).toBeVisible();
    await expect(page.getByText('아직 여행이 없어요')).toHaveCount(0);
  });

  test('도시를 바꾼 뒤 ⌘Z는 앞 도시로 돌아가지 않는다', async ({ page }) => {
    await fresh(page); await page.goto('/?local=1#c=paris');
    await page.locator('.v2pickbox input[type=checkbox]').first().check();
    await expect(page.getByRole('button', { name: '↶ 되돌리기' })).toBeEnabled();
    await page.locator('#tabs').getByRole('button', { name: '홈', exact: true }).click();
    await page.locator('a.card', { hasText: '런던' }).click();
    await expect(page.locator('.v2title h2')).toHaveText('런던');
    await expect(page.getByRole('button', { name: '↶ 되돌리기' })).toBeDisabled();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(page.locator('.v2title h2')).toHaveText('런던');
    expect(await hash(page)).toContain('c=london');
  });

  test('계정의 하루 시간이 홈에서 고른 새 플랜에 들어가고, 앞 도시의 날별 설정은 따라오지 않는다', async ({ page }) => {
    await fresh(page); await signIn(page);
    await page.evaluate(() => { const u = JSON.parse(localStorage.getItem('rp.user')!); u.prefs = { t: 480, e: 1200 }; localStorage.setItem('rp.user', JSON.stringify(u)); });
    await page.goto('/?local=1#' + PLAN + '&ds=0:t600,e1200');
    await page.locator('#tabs').getByRole('button', { name: '홈', exact: true }).click();
    await page.locator('a.card', { hasText: '파리' }).click();
    await expect(page.locator('.v2title h2')).toHaveText('파리');
    const h = decodeURIComponent(await hash(page));
    expect(h).toContain('t=480'); expect(h).toContain('e=1200'); expect(h).not.toContain('ds=');
  });
});
