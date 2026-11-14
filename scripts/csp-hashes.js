// index.html 인라인 <script>(src 없는 것 — importmap·새 배포 확인)의 CSP 해시. bump 가 script-src 에 적고, tests/csp.test.js 가 대조한다.
import { createHash } from 'node:crypto';

export const inlineScriptHashes = html =>
  [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);

export const cspScriptHashes = html => (html.match(/script-src 'self'([^;"]*)/) || [, ''])[1].trim().split(/\s+/).filter(Boolean);
