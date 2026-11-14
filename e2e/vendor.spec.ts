import { test, expect } from '@playwright/test';

// 스크립트는 전부 같은 출처(vendor/·src/)에서 온다 — CDN 하나가 오염돼도 이 사이트의 코드가 바뀌지 않는다
const PLAN = 'c=london&d=2&p=stpaul:0,tate:0,borough:0';
// 위도 51°30′N · 경도 0°7′30″W 가 EXIF GPS 로 든 8×8 JPEG
const GPS_JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/4QCIRXhpZgAATU0AKgAAAAgAAYglAAQAAAABAAAAGgAAAAAABAABAAIAAAACTgAAAAACAAUAAAADAAAAUAADAAIAAAACVwAAAAAEAAUAAAADAAAAaAAAAAAAAAAzAAAAAQAAAB4AAAABAAAAAAAAAAEAAAAAAAAAAQAAAAcAAAABAAAAHgAAAAH/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCOiiivmj7A/9k=';

test('홈·플랜·내 여행(계정 서버)을 도는 동안 다른 출처의 script 요청이 0개', async ({ page, baseURL }) => {
  const foreign: string[] = [];
  page.on('request', r => { if (r.resourceType() === 'script' && new URL(r.url()).origin !== new URL(baseURL!).origin) foreign.push(r.url()); });
  await page.goto('/#tab=home');
  await expect(page.locator('.card').first()).toBeVisible();
  await page.goto('/#' + PLAN);
  await expect(page.locator('#map canvas.maplibregl-canvas')).toBeVisible();
  await page.goto('/#tab=mine');
  await expect(page.locator('nav.authline')).toBeVisible();          // ?local 없이 — 계정 서버(supabase-js)가 붙어 로그인 화면이 뜬다
  expect(await page.evaluate(() => typeof (window as any).supabase?.createClient)).toBe('function');
  expect(foreign).toEqual([]);
});

test('지도가 뜨고, ☀ 를 누르면 해 위치가 나온다', async ({ page }) => {
  await page.goto('/?local=1#' + PLAN);
  await expect(page.locator('#map canvas.maplibregl-canvas')).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof (window as any).SunCalc?.getPosition)).toBe('function');
  await page.locator('#btnsun').click();
  await expect(page.locator('#sunbox')).toContainText(/고도 -?\d+°|해 진/);
});

test('사진 EXIF 에서 GPS 를 읽는다', async ({ page }) => {
  await page.goto('/?local=1#tab=home');
  await expect.poll(() => page.evaluate(() => typeof (window as any).exifr?.gps)).toBe('function');
  const g = await page.evaluate(async b64 => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    return (window as any).exifr.gps(new File([bytes], 'gps.jpg', { type: 'image/jpeg' }));
  }, GPS_JPEG);
  expect(g.latitude).toBeCloseTo(51.5, 3);
  expect(g.longitude).toBeCloseTo(-0.125, 3);
});
