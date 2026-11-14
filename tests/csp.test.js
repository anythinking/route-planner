// index.html 의 CSP script-src 해시가 지금 인라인 스크립트와 맞는가 — 어긋나면 브라우저가 importmap 을 막아 화면이 통째로 안 뜬다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inlineScriptHashes, cspScriptHashes } from '../scripts/csp-hashes.js';

test('CSP script-src 해시 = index.html 인라인 스크립트 해시 (어긋나면 npm run bump)', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.deepEqual(cspScriptHashes(html), inlineScriptHashes(html));
});

test('CSP 에 object-src none · base-uri none 이 있고 script-src 에 unsafe-inline 이 없다', () => {
  const csp = readFileSync('index.html', 'utf8').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'none'/);
  assert.doesNotMatch(csp.match(/script-src[^;]*/)[0], /unsafe-inline|unsafe-eval|https?:/);
});
