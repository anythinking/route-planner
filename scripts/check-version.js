// 모듈이나 도시 데이터를 고쳤는데 버전(?v=)을 안 올렸으면 실패한다.
// index.html 의 <!-- fp:… --> 가 지금 파일 내용의 지문과 다르면 = bump 를 잊은 것.
import { readFileSync } from 'node:fs';
import { fingerprint } from './fingerprint.js';

const html = readFileSync('index.html', 'utf8');
const saved = (html.match(/<!-- fp:(\w+) -->/) || [])[1];
const now = fingerprint();
if (saved !== now) {
  console.error(`버전을 안 올린 변경이 있다 (index.html fp=${saved ?? '없음'}, 지금=${now}). npm run bump 후 다시 커밋하세요.`);
  process.exit(1);
}
console.log(`버전 지문 일치 fp=${now}`);
