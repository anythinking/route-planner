import { test, expect } from '@playwright/test';
import { useLocalServer, asUser, loginForm, USERS, authFile, makeTrip, tokenOf } from './server';

// c-17 저장 흐름 — 실제 서버에서. 로그아웃 상태 시험은 빈 브라우저, 로그인 상태 시험은 로그인해 둔 브라우저(storageState)
const PLAN = 'c=london&d=2&p=stpaul:0,borough:0,tower:0';
const mine = async (who: 'owner' | 'editor') => { const { id } = await tokenOf(who); return asUser(who, `/rest/v1/projects?select=name,hash&user_id=eq.${id}`) as Promise<{ name: string; hash: string }[]>; };

test('로그아웃 상태로 플랜→저장→로그인하면, 안내가 뜨고 로그인 뒤 같은 플랜이 계정에 저장된다', async ({ page }) => {
  await useLocalServer(page);
  await page.goto('/#' + PLAN);
  await page.getByRole('button', { name: '여행으로 저장' }).click();
  await expect(page.locator('.pendingnote')).toContainText('런던 2일 플랜을 저장하려면 로그인');
  await loginForm(page, USERS.editor.email, USERS.editor.password);
  const box = page.locator('.carry.pending'); await expect(box).toContainText('로그인 전에 만든 플랜');
  await box.getByRole('textbox').fill('가입 뒤 런던');
  await box.getByRole('button', { name: '여행으로 저장' }).click();
  await expect(page).toHaveURL(/pr=/);
  const saved = (await mine('editor')).find(p => p.name === '가입 뒤 런던');
  expect(saved?.hash).toBe('c=london&d=2&t=570&e=1140&p=borough%3A0%2Cstpaul%3A0%2Ctower%3A0');
});

test('이 브라우저에만 있던 여행 2개를 로그인 뒤 「계정으로 옮기기」하면 계정 목록에 생기고 브라우저에선 빠진다', async ({ page }) => {
  await useLocalServer(page);
  await page.goto('/#tab=home');
  await page.evaluate(() => { const now = Date.now(); localStorage.setItem('rp.projects.local', JSON.stringify([
    { id: 'a1', name: '브라우저 런던', city: 'london', hash: 'c=london&d=3', shopping: [{ text: '홍차', done: false }], packing: { pass: true }, photos: [], createdAt: now, updatedAt: now },
    { id: 'b2', name: '브라우저 파리', city: 'paris', hash: 'c=paris&d=2', shopping: [], packing: {}, photos: [], createdAt: now, updatedAt: now + 1 }])); });
  await page.goto('/#tab=mine');
  await loginForm(page, USERS.owner.email, USERS.owner.password);
  const box = page.locator('.carry.import'); await expect(box).toContainText('이 브라우저에만 저장된 여행 2개');
  await box.getByRole('button', { name: '계정으로 옮기기' }).click();
  await expect(box).toHaveCount(0);
  const names = (await mine('owner')).map(p => p.name);
  expect(names).toEqual(expect.arrayContaining(['브라우저 런던', '브라우저 파리']));
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rp.projects.local') || '[]').length)).toBe(0);
  const ld = await asUser('owner', `/rest/v1/projects?select=shopping,packing&name=eq.${encodeURIComponent('브라우저 런던')}`);
  expect(ld[0]).toEqual({ shopping: [{ text: '홍차', done: false }], packing: { pass: true } });
});

test.describe('로그인해 둔 브라우저', () => {
  test.use({ storageState: authFile('owner') });
  test('열어 둔 여행을 고치면 저장 단추에 점, 저장하면 서버의 해시가 바뀌고 점이 사라진다', async ({ page }) => {
    const pid = await makeTrip('owner', '고쳐 볼 여행', PLAN);
    await useLocalServer(page);
    await page.goto(`/#${PLAN}&pr=${pid}`);
    const sv = page.locator('.v2head > .btn.primary'); await expect(sv).toHaveText('저장');
    await expect(sv).not.toHaveClass(/dirty/);
    await page.getByRole('button', { name: '+ 하루 추가' }).click();
    await expect(sv).toHaveClass(/dirty/);
    await sv.click();
    await expect(sv).not.toHaveClass(/dirty/);
    const [row] = await asUser('owner', `/rest/v1/projects?select=hash&id=eq.${pid}`);
    expect(row.hash).toContain('d=3');
  });
});
