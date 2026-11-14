// @ts-check
import { defineConfig, devices } from '@playwright/test';

// 로그인 상태 E2E — 로컬 Supabase(`supabase start`)에 붙어서 돈다. 운영 서버는 건드리지 않는다.
// 실행: supabase start → npm run test:server   (보통 E2E 는 playwright.config.ts, 서버 없이 돈다)
export default defineConfig({
  testDir: './e2e-server',
  globalSetup: './e2e-server/global-setup.ts',
  workers: 1,                       // 한 서버를 같이 쓰니 차례로
  reporter: 'line',
  use: { baseURL: 'http://localhost:8091', trace: 'retain-on-failure' },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'server', testMatch: /\.spec\.ts/, dependencies: ['setup'], use: { ...devices['Desktop Chrome'] } },
  ],
  // 보통 E2E(8080)와 포트를 나눈다 — 8080 에 다른 서버(scripts/serve.py 등)가 떠 있어도 이 시험은 저장소 그대로를 본다
  webServer: { command: 'python3 -m http.server 8091', url: 'http://localhost:8091', reuseExistingServer: true },
});
