// 배포되는 모듈(src/*.js)과 도시 데이터의 내용 지문 — bump 가 index.html 에 적고, check-version 이 대조한다.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

export function fingerprint(root = '.') {
  const h = createHash('sha256');
  const files = readdirSync(`${root}/src`).filter(f => f.endsWith('.js')).sort().map(f => `src/${f}`);
  files.push('data/cities.json');
  for (const f of files) h.update(f).update('\0').update(readFileSync(`${root}/${f}`)).update('\0');
  return h.digest('hex').slice(0, 12);
}
