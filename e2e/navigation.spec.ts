import { test, expect, Page } from '@playwright/test';

// 이동·뒤로 가기 막힘 — specs/navigation-dead-ends*.md 에서 찾은 여섯 곳이 다시 깨지지 않게
// 브라우저 저장 모드(?local=1)라 로그인 없이 「이름 → 시작」으로 들어간다

const tab = (page: Page, name: string) => page.locator('#tabs').getByRole('button', { name, exact: true });
const hash = (page: Page) => page.evaluate(() => location.hash);

// 내 여행에 들어가 여행 하나를 만들고 그 상세에 서 있는 상태
async function startWithTrip(page: Page) {
  await page.goto('/?local=1#tab=home');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/?local=1#tab=mine');
  await page.getByPlaceholder('이름', { exact: true }).fill('테스터');
  await page.getByRole('button', { name: '시작' }).click();
  page.once('dialog', d => d.accept('테스트 여행'));
  await page.getByRole('button', { name: '지금 플랜으로 새 여행' }).click();
  await expect(page.locator('.crumb')).toContainText('테스트 여행');
}
const onList = async (page: Page) => {
  await expect(page.getByRole('button', { name: '지금 플랜으로 새 여행' })).toBeVisible();
  expect(await hash(page)).not.toContain('pr=');
};

test.describe('이동·뒤로 가기', () => {
  test('① 「← 여행」 다음 브라우저 뒤로는 목록으로 간다 (상세↔플랜 핑퐁 없음)', async ({ page }) => {
    await startWithTrip(page);
    await page.getByRole('button', { name: '플랜 열기', exact: true }).first().click();
    await expect(page.locator('.v2head')).toBeVisible();
    await page.locator('.v2head').getByRole('button', { name: '← 여행' }).click();
    await expect(page.locator('.crumb')).toContainText('테스트 여행');
    await page.goBack();
    await onList(page);
  });

  test('② 계정 화면은 자기 주소가 있다 — 새로고침해도 계정, 뒤로는 목록', async ({ page }) => {
    await startWithTrip(page);
    await page.locator('.crumb a').click();
    await onList(page);
    await page.locator('#who .btn.user').click();
    await expect(page.getByRole('heading', { name: '내 계정' })).toBeVisible();
    expect(await hash(page)).toContain('tab=account');
    await page.reload();
    await expect(page.getByRole('heading', { name: '내 계정' })).toBeVisible();
    await page.goBack();
    await onList(page);
  });

  test('③ 계정을 벗어난 뒤 「내 여행」 탭은 목록을 연다', async ({ page }) => {
    await startWithTrip(page);
    await page.locator('#who .btn.user').click();
    await expect(page.getByRole('heading', { name: '내 계정' })).toBeVisible();
    await tab(page, '홈').click();
    await tab(page, '내 여행').click();
    await onList(page);
    await expect(page.getByRole('heading', { name: '내 계정' })).toHaveCount(0);
  });

  test('④ 상단 탭은 열린 여행을 놓는다', async ({ page }) => {
    await startWithTrip(page);
    await tab(page, '내 여행').click();          // 상세에서 누르면 목록으로
    await onList(page);
    await page.getByText('테스트 여행').first().click();
    await expect(page.locator('.crumb')).toContainText('테스트 여행');
    await tab(page, '홈').click();
    expect(await hash(page)).not.toContain('pr=');
    await tab(page, '내 여행').click();
    await onList(page);
  });
});

test.describe('휴대폰 폭', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('⑤ 없는 여행 404의 「홈으로」가 첫 화면에 보인다', async ({ page }) => {
    await startWithTrip(page);
    await page.goto('/?local=1#tab=mine&pr=nonexist');
    const home = page.getByRole('button', { name: '홈으로' });
    await expect(home).toBeInViewport();
    await expect(page.locator('#mapwrap')).toBeHidden();
  });

  test('⑥ 구간 플랜과 여행 상세의 돌아가기가 지도 위 첫 화면에 있다', async ({ page }) => {
    await startWithTrip(page);
    await expect(page.locator('#mapback')).toHaveText('← 내 여행');
    await expect(page.locator('#mapback')).toBeInViewport();
    await page.getByRole('button', { name: '플랜 열기', exact: true }).first().click();
    await expect(page.locator('#mapback')).toHaveText('← 여행');
    await expect(page.locator('#mapback')).toBeInViewport();
    await page.locator('#mapback').click();
    await expect(page.locator('.crumb')).toContainText('테스트 여행');
  });
});

test.describe('휴대폰 폭 — 지도와 스크롤', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

  test('⑦ 지도 위에서 스크롤해도 페이지가 내려간다 (지도가 스크롤을 삼키지 않는다)', async ({ page }) => {
    await page.goto('/?local=1#c=london&d=2&p=stpaul:0,tate:0,borough:0');
    await expect(page.locator('.v2head')).toBeVisible();
    await page.locator('#map canvas').waitFor();
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.move(187, 400);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 200);
  });
});

test.describe('플랜 — 고치기와 나누는 방법', () => {
  test('⑧ 수정 모드가 기본 — 역·구간 단추가 바로 있고, 나누기 알약이 해시 a=를 바꾼다', async ({ page }) => {
    await page.goto('/?local=1#c=london&d=2&p=stpaul:0,tate:0,borough:0,tower:0');
    await expect(page.locator('.v2lines')).toBeVisible();
    await expect(page.locator('#who .btn.edit')).toHaveCount(0);
    await expect(page.locator('.line select').first()).toBeVisible();
    await expect(page.locator('.line .addhere').first()).toBeVisible();
    await page.locator('details.settings summary').click();   // 나누기는 설정 줄 안에 (12-25)
    await page.getByRole('button', { name: '한붓그리기' }).click();
    expect(await hash(page)).toContain('a=route');
    await expect(page.getByRole('button', { name: '한붓그리기' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '지역별' }).click();
    expect(await hash(page)).not.toContain('a=');
  });
});

test.describe('플랜 — 브라우저 창 대신 화면 안 입력', () => {
  test('⑨ 「여행으로 저장」은 이름 칸이 화면에 뜨고, 저장하면 여행이 열린다', async ({ page }) => {
    await page.goto('/?local=1#tab=home');
    await page.evaluate(() => localStorage.clear());
    await page.goto('/?local=1#tab=mine');
    await page.getByPlaceholder('이름', { exact: true }).fill('테스터');
    await page.getByRole('button', { name: '시작' }).click();
    await page.goto('/?local=1#c=london&d=2&p=stpaul:0,tate:0');
    await page.getByRole('button', { name: '여행으로 저장' }).click();
    const inp = page.locator('.result.ask input.text');
    await expect(inp).toHaveValue('런던 2일');
    await inp.fill('주말 런던');
    await page.locator('.result.ask').getByRole('button', { name: '저장' }).click();
    await expect(page.locator('.v2head')).toBeVisible();
    expect(await hash(page)).toContain('pr=');
    await page.locator('.v2head').getByRole('button', { name: '← 여행' }).click();
    await expect(page.locator('.crumb')).toContainText('주말 런던');
  });

  test('⑩ 구간 「분 직접 입력」은 숫자 칸이 그 자리에 뜨고, 확인하면 해시 l=에 남는다', async ({ page }) => {
    await page.goto('/?local=1#c=london&d=1&p=stpaul:0,tate:0,borough:0');
    const sel = page.locator('.line li.leg select').first();
    await sel.selectOption('custom');
    const num = page.locator('.line li.leg .legedit input');
    await expect(num).toBeVisible();
    await num.fill('42');
    await page.locator('.legedit').getByRole('button', { name: '확인' }).click();
    expect(await hash(page)).toMatch(/l=[^&]*%3A42|l=[^&]*:42/);
    await expect(page.locator('.line li.leg select').first().locator('option:checked')).toHaveText(/직접 42분/);
  });
});

test('⑪ 홈·내 여행의 여행 카드에 이름·삭제가 늘 붙어 있다 (수정 모드가 기본)', async ({ page }) => {
  await startWithTrip(page);
  await tab(page, '홈').click();
  await expect(page.locator('#who .btn.edit')).toHaveCount(0);
  await expect(page.locator('.card.trip .cardtools').first()).toBeAttached();
  await tab(page, '내 여행').click();
  await expect(page.locator('.card.trip .cardtools').first()).toBeAttached();
});

test.describe('플랜 — 역 옮기기와 이 시각부터', () => {
  test('⑫ 역마다 ⋮⋮ 손잡이가 있고, 「옮기기」로 아래로·다른 날로 보내면 해시 o=가 생긴다', async ({ page }) => {
    await page.goto('/?local=1#c=london&d=2&p=stpaul:0,tate:0,borough:0,tower:0');
    await expect(page.locator('.line li.stn .grip').first()).toBeAttached();
    const first = page.locator('.line').first().locator('li.stn').first();
    const name = await first.locator('.nm').innerText();
    await first.locator('select.mv').selectOption('down');
    expect(await hash(page)).toContain('o=');
    await expect(page.locator('.line').first().locator('li.stn').nth(1).locator('.nm')).toHaveText(name);
    await page.locator('.line').first().locator('li.stn').nth(1).locator('select.mv').selectOption('d1');
    await expect(page.locator('.line').nth(1).locator('li.stn .nm', { hasText: name.replace(/ ★.*$/, '') })).toBeAttached();
  });

  test('⑬ 🕓로 17:30부터를 정하면 해시 at=에 남고 그 역이 17:30 이후에 선다', async ({ page }) => {
    await page.goto('/?local=1#c=london&d=1&p=stpaul:0,tate:0,tower:0');
    const tower = page.locator('.line li.stn', { hasText: '런던탑' });
    await tower.locator('button.at').click();
    await tower.locator('.atedit input').fill('17:30');
    await tower.locator('.atedit').getByRole('button', { name: '확인' }).click();
    expect(await hash(page)).toMatch(/at=tower(%3A|:)1050/);
    const t = page.locator('.line li.stn', { hasText: '런던탑' });
    await expect(t.locator('button.at')).toContainText('17:30부터');
    await expect(t.locator('time')).toContainText('17:30');
  });
});
