// 「내 여행」 탭 — 로그인 · 여행 목록 · 여행 하나(플랜 저장, 살 것, 사진). 저장은 ctx.store 인터페이스만 쓴다.
import { esc, stepper } from './html.js';
import { hm } from './engine.js';
import { drawDayRoute } from './map.js';
import { perDay as perDayOf } from './plan-ops.js';
import { decode, DEFAULTS, legsOf, freshPlan, planHash } from './state.js';
import { parseVisits, buildTrips } from './timeline.js';

// 크게 보기 — 화면 덮는 한 장
function lightbox(src, caption) {
  const o = document.createElement('div'); o.className = 'lightbox';
  o.innerHTML = `<img src="${src}" alt=""><p>${caption.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</p>`;
  o.onclick = () => o.remove(); document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { o.remove(); document.removeEventListener('keydown', esc); } });
  document.body.appendChild(o);
}
// 좌표 → 장소 이름 (OpenStreetMap). 못 찾으면 빈 값
const fmtDate = t => new Date(t).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' });

// 파일 → 작은 JPEG data URL (긴 변 1200px). 브라우저 저장소 한도(≈5MB) 안에서 여러 장을 담으려고 줄인다.
async function shrink(file, max = 1200) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}
async function gpsOf(file) {
  try { const g = await window.exifr?.gps?.(file); return g && Number.isFinite(g.latitude) ? { lat: g.latitude, lng: g.longitude } : null; }
  catch { return null; }
}

const tripFold = new Set();  // 접어 둔 노선 (여행·구간·일차)
const tripDay = new Map();   // 여행 페이지 지도에 보이는 날 (여행·구간 → 일차 번호, 없으면 전체)
const tripLeg = new Map();   // 여행 페이지에서 보고 있는 구간 (여행 id → 번호)

export async function renderMine(ctx) {
  const { state, user, project, store } = ctx;
  if (!user && state.pr && project) return renderProject(ctx);   // 공개·링크 플랜은 로그인 없이 읽는다
  if (!user) return renderLogin(ctx);
  if ((ctx.accountOpen || store.recovering) && !state.pr) return renderAccount(ctx);   // 재설정 메일로 오면 계정 화면부터
  if (!state.pr || !project) return renderList(ctx);
  return renderProject(ctx);
}

// 공유 패널 — 주인: 범위·초대·멤버 / 멤버: 나가기
async function renderShare(ctx) {
  const { $, store, project: p, isOwner, user, render, setState } = ctx;
  const box = $('div', 'panel'); box.appendChild($('h2', null, '공유'));
  const note = (el, msg, warn) => { el.innerHTML = msg ? `<b style="color:${warn ? 'var(--warn)' : 'var(--d1)'}">${esc(msg)}</b>` : ''; };
  if (store.kind !== 'supabase') { box.appendChild($('p', 'muted', '브라우저 저장에선 공유가 안 돼요 — 로그인하면 돼요.')); return box; }
  const vis = p.visibility || 'private';
  if (isOwner) {
    const r = $('div', 'row regions'); r.appendChild($('span', 'muted', '범위'));
    for (const [v, label, hint] of [['private', '비공개', '나만'], ['link', '링크 초대', '초대 링크를 받은 사람만'], ['public', '공개', '누구나 보고 복사']]) {
      const b = $('button', 'btn sm' + (vis === v ? ' primary' : ''), label); b.type = 'button'; b.title = hint;
      b.onclick = async () => { if (v === 'public' && vis !== 'public' && !confirm('공개하면 이 플랜의 숙소 위치, 올린 사진, 사진을 찍은 위치까지 누구나 볼 수 있어요. 공개할까요?')) return; try { await store.updateProject(p.id, { visibility: v }); render(); } catch (e) { alert(`공유 범위를 바꾸지 못했어요 — ${e.message || e}`); } };
      r.appendChild(b);
    }
    box.appendChild(r);
    box.appendChild($('p', 'muted', vis === 'private' ? '지금은 나만 봐요.' : vis === 'link' ? '초대 링크를 받은 사람만 봐요. 편집 링크면 같이 고칠 수 있어요.' : '누구나 보고 「내 걸로 복사」할 수 있어요. 홈 「다른 사람의 플랜」에 떠요. 숙소 위치와 사진도 같이 보여요.'));
    if (vis !== 'private') {
      const ir = $('div', 'row'); const msg = $('span', null, '');
      for (const [role, label] of [['editor', '편집 링크 만들기'], ['viewer', '보기 링크 만들기']]) {
        const b = $('button', 'btn sm', label); b.type = 'button';
        b.onclick = async () => { try { const t = await store.createInvite(p.id, role); const url = location.href.split('#')[0] + `#join=${t}`; try { await navigator.clipboard.writeText(url); note(msg, '링크를 복사했어요 — 같이 갈 사람에게 보내 주세요'); } catch { prompt('이 링크를 보내 주세요', url); } } catch (e) { note(msg, e.message || e, true); } };
        ir.appendChild(b);
      }
      ir.appendChild(msg); box.appendChild(ir);
      if (vis === 'public') { const pr = $('div', 'row'); const pb = $('button', 'btn sm', '공개 링크 복사'); pb.type = 'button'; const pm = $('span', null, ''); pb.onclick = async () => { const url = location.href.split('#')[0] + `#pr=${p.id}&tab=mine`; try { await navigator.clipboard.writeText(url); note(pm, '복사했어요'); } catch { prompt('공개 링크', url); } }; pr.append(pb, pm); box.appendChild(pr); }
    }
    let members = []; try { members = await store.listMembers(p.id); } catch {}
    if (members.length) {
      box.appendChild($('p', null, `<b>같이 보는 사람</b> <span class="muted">${members.length}</span>`));
      for (const m of members) {
        const r2 = $('div', 'row'); r2.appendChild($('span', null, `${esc(m.name)} <span class="muted">· ${m.role === 'editor' ? '편집' : '보기'}</span>`));
        const x = $('button', 'btn sm', '내보내기'); x.type = 'button'; x.onclick = async () => { if (!confirm(`${m.name} 님을 빼면 이 여행을 더는 못 봐요. 뺄까요?`)) return; await store.removeMember(p.id, m.userId); render(); };
        r2.appendChild(x); box.appendChild(r2);
      }
    }
  } else if (user) {
    box.appendChild($('p', null, p.shared ? `<b>${esc(p.lastEditedBy || '주인')}</b>이 공유한 여행 · 나는 <b>${p.role === 'editor' ? '편집' : '보기'}</b> 권한` : '공개 플랜 — 복사해서 내 걸로 만들 수 있어요.'));
    const r = $('div', 'row');
    const copy = $('button', 'btn primary', '내 걸로 복사'); copy.type = 'button';
    copy.onclick = async () => { const n = await store.createProject({ name: `${p.name} (복사)`, city: p.city, hash: p.hash }); setState({ pr: n.id }); };
    r.appendChild(copy);
    if (p.shared) { const lv = $('button', 'btn sm', '나가기'); lv.type = 'button'; lv.onclick = async () => { if (!confirm('이 여행에서 나갈까요?')) return; await store.removeMember(p.id, user.id); setState({ pr: null }); }; r.appendChild(lv); }
    box.appendChild(r);
  } else {
    box.appendChild($('p', null, '공개 플랜이에요. 로그인하면 「내 걸로 복사」할 수 있어요.'));
    const b = $('button', 'btn', '로그인'); b.type = 'button'; b.onclick = () => setState({ pr: null }); box.appendChild(b);
  }
  return box;
}

// 내 계정 — 프로필 · 비밀번호 · 기본 설정 · 내 데이터 · 로그아웃
function renderAccount({ $, side, store, user, projects, setState, render, backTo, CITIES, INDEX, state }) {
  const photos = projects.reduce((n, x) => n + x.photos.length, 0);
  const note = (el, msg, warn) => { el.innerHTML = msg ? `<b style="color:${warn ? 'var(--warn)' : 'var(--d1)'}">${esc(msg)}</b>` : ''; };

  // 1. 요약
  const head = $('div', 'panel');
  head.appendChild($('h2', null, '내 계정'));
  head.appendChild($('p', 'meta', `${esc(user.email || '이 브라우저에만 저장되는 계정')} · 여행 ${projects.length}개 · 사진 ${photos}장`));
  head.appendChild($('p', null, store.kind === 'supabase' ? '계정 서버에 저장돼요 — 어느 기기에서든 같은 여행이 열려요.' : '이 브라우저에만 저장돼요 — 기기를 바꾸면 안 보여요.'));
  const last = projects.find(x => x.id === user.prefs?.lastPr);
  if (last) { const lr = $('div', 'row'); lr.appendChild($('span', null, `최근 여행 <b>${esc(last.name)}</b>`)); const lb = $('button', 'btn sm', '열기'); lb.type = 'button'; lb.onclick = () => setState({ tab: 'mine', pr: last.id }); lr.appendChild(lb); head.appendChild(lr); }
  const r0 = $('div', 'row');
  const list = $('button', 'btn primary', '내 여행 목록'); list.type = 'button'; list.onclick = () => backTo({ tab: 'mine', pr: null });
  const out = $('button', 'btn', '로그아웃'); out.type = 'button';
  // 브라우저 저장은 로그아웃해도 여행이 이 브라우저에 남는다 — 공용 컴퓨터면 다음 사람이 본다
  const wipe = $('input'); wipe.type = 'checkbox'; wipe.id = 'wipe-local';
  const wipeLab = $('label', 'muted', '이 브라우저에 남은 여행도 지우기'); wipeLab.htmlFor = wipe.id;
  out.onclick = async () => {
    const w = store.kind === 'local' && wipe.checked;
    if (!confirm(w ? `로그아웃하고 이 브라우저에 남은 여행 ${projects.length}개와 준비물 체크를 지울까요? 되돌릴 수 없어요.` : store.kind === 'local' ? '로그아웃할까요? 여행은 이 브라우저에 남아 같은 이름으로 들어오면 다시 보여요.' : '로그아웃할까요? 다시 들어오려면 비밀번호나 메일 링크가 필요해요.')) return;
    await store.signOut(w ? { wipe: true } : undefined); try { sessionStorage.removeItem('rp.join'); } catch {} setState({ tab: 'mine', pr: null });
  };
  r0.append(list, out); if (store.kind === 'local') r0.append(wipe, wipeLab); head.appendChild(r0); side.appendChild(head);

  // 2. 프로필 — 표시 이름
  const prof = $('div', 'panel'); prof.appendChild($('h2', null, '이름'));
  prof.appendChild($('p', null, '머리글과 여행 목록에 보이는 이름.'));
  const r1 = $('div', 'row');
  const nm = $('input', 'text'); nm.type = 'text'; nm.value = user.name; nm.maxLength = 40;
  const nmGo = $('button', 'btn sm', '바꾸기'); nmGo.type = 'button'; const nmMsg = $('span', null, '');
  nmGo.onclick = async () => { try { await store.updateUser({ name: nm.value }); note(nmMsg, '바꿨어요'); setTimeout(render, 500); } catch (e) { note(nmMsg, e.message || e, true); } };
  r1.append(nm, nmGo, nmMsg); prof.appendChild(r1); side.appendChild(prof);

  // 3. 비밀번호 (계정 서버일 때만) — 재설정 메일로 들어왔으면 맨 위에서 새 비밀번호부터
  if (user.canPassword) {
    const pwp = $('div', 'panel'); pwp.appendChild($('h2', null, store.recovering ? '새 비밀번호를 정해 주세요' : '비밀번호 정하기 · 바꾸기'));
    pwp.appendChild($('p', null, store.recovering ? '재설정 링크로 들어왔어요. 새 비밀번호를 두 번 적고 「바꾸기」를 누르면 끝나요.' : '메일 링크로만 들어왔다면 아직 비밀번호가 없어요. 여기서 정해 두면 다음부터 이메일과 비밀번호로 로그인돼요. 8자 이상, 바꿔도 지금 로그인은 그대로예요.'));
    if (store.recovering) { pwp.style.boxShadow = '0 0 0 2px var(--d1)'; side.insertBefore(pwp, side.firstChild); }
    const p1 = $('input', 'text'); p1.type = 'password'; p1.placeholder = '새 비밀번호'; p1.autocomplete = 'new-password'; p1.style.width = '100%';
    const p2 = $('input', 'text'); p2.type = 'password'; p2.placeholder = '한 번 더'; p2.autocomplete = 'new-password'; p2.style.width = '100%';
    const r2 = $('div', 'row'); const pwGo = $('button', 'btn sm', '바꾸기'); pwGo.type = 'button'; const pwMsg = $('span', null, '');
    pwGo.onclick = async () => {
      if (p1.value.length < 8) return note(pwMsg, '8자 이상', true); if (p1.value !== p2.value) return note(pwMsg, '두 칸이 달라요', true);
      try { await store.updateUser({ password: p1.value }); p1.value = p2.value = ''; note(pwMsg, '바꿨어요'); if (store.recovering) { store.recovering = false; setTimeout(render, 800); } } catch (e) { note(pwMsg, e.message || e, true); }
    };
    r2.append(pwGo, pwMsg); pwp.append(p1, p2, r2); if (!store.recovering) side.appendChild(pwp);
  }

  // 4. 기본 설정 — 언어·새 플랜 기본값
  const prefs = user.prefs || {};
  const pp = $('div', 'panel'); pp.appendChild($('h2', null, '기본 설정'));
  const rl = $('div', 'row'); rl.appendChild($('span', 'muted', '언어'));
  for (const [v, label, ready] of [['ko', '한국어', true], ['en', 'English', false], ['ja', '日本語', false]]) {
    const b = $('button', 'btn' + ((prefs.lang || 'ko') === v ? ' primary' : ''), label + (ready ? '' : ' · 준비 중')); b.type = 'button'; b.disabled = !ready;
    b.onclick = async () => { await store.updateUser({ prefs: { lang: v } }); render(); }; rl.appendChild(b);
  }
  pp.appendChild(rl);
  pp.appendChild($('p', 'muted', '장소 설명·팁이 한국어로 쓰여 있어 화면 글자만 바꾸면 반쪽이 돼요 — 다른 언어는 데이터 번역과 함께 열 예정이에요.'));
  pp.appendChild($('p', null, '새 플랜이 이 값으로 시작해요. 지하철이 없는 도시는 택시 위주로 열려요.'));
  const r3 = $('div', 'row'); r3.appendChild($('span', 'muted', '도시'));
  const csel = $('select'); for (const [id, name] of Object.entries(CITIES)) { const o = $('option', null, esc(name)); o.value = id; o.selected = (prefs.c || 'london') === id; csel.appendChild(o); }
  csel.onchange = async () => { await store.updateUser({ prefs: { c: csel.value } }); render(); }; r3.appendChild(csel);
  const r4 = $('div', 'row'); r4.appendChild($('span', 'muted', '기본 이동'));
  for (const [v, label] of [['transit', '걷기 + 지하철'], ['taxi', '택시 위주']]) { const b = $('button', 'btn' + ((prefs.v || 'transit') === v ? ' primary' : ''), label); b.type = 'button'; b.onclick = async () => { await store.updateUser({ prefs: { v } }); render(); }; r4.appendChild(b); }
  const r5 = $('div', 'row'); r5.appendChild($('span', 'muted', '하루'));
  const t = prefs.t ?? 570, e = prefs.e ?? 1140;
  const mk = (val, lo, hi, key, other) => stepper(val, async d => { const n = Math.max(lo, Math.min(hi, val + d * 30)); if (key === 't' && n >= other - 60) return; if (key === 'e' && n <= other + 60) return; await store.updateUser({ prefs: { [key]: n } }); render(); }, hm);
  r5.append(mk(t, 0, 1380, 't', e), $('span', 'muted', '부터'), mk(e, 60, 1440, 'e', t), $('span', 'muted', '까지'));
  pp.append(r3, r4, r5);
  const r6 = $('div', 'row'); const useBtn = $('button', 'btn', '기본값으로 새 플랜'); useBtn.type = 'button';
  useBtn.onclick = () => { const c = prefs.c || 'london'; setState(freshPlan(c, { prefs, cityPref: INDEX?.cities?.[c]?.pref })); };
  r6.appendChild(useBtn); pp.appendChild(r6); side.appendChild(pp);

  // 5. 내 데이터 — 내보내기 (사진은 메타데이터만)
  const dp = $('div', 'panel'); dp.appendChild($('h2', null, '내 데이터'));
  dp.appendChild($('p', null, '여행·플랜·살 것·사진 정보(좌표·장소·메모)를 JSON 한 파일로 받아요. 사진 원본은 들어가지 않아요.'));
  const r7 = $('div', 'row'); const ex = $('button', 'btn', 'JSON으로 내보내기'); ex.type = 'button'; const exMsg = $('span', null, '');
  ex.onclick = async () => {
    try {
      const full = []; for (const p of projects) { const d = await store.getProject(p.id); full.push({ ...d, photos: d.photos.map(({ dataUrl, url, ...m }) => m) }); }
      const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), user: { name: user.name, email: user.email || null }, projects: full }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `algotrip-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      note(exMsg, `${full.length}개 여행`);
    } catch (e) { note(exMsg, e.message || e, true); }
  };
  r7.append(ex, exMsg); dp.appendChild(r7);
  side.appendChild(dp);

  // 6. 탈퇴 — 되돌릴 수 없으니 「탈퇴」를 직접 적어야 눌린다
  const wd = $('div', 'panel danger'); wd.appendChild($('h2', null, '회원 탈퇴'));
  wd.appendChild($('p', null, `계정과 여행 ${projects.length}개, 사진 ${photos}장이 모두 지워지고 되돌릴 수 없어요. 남기고 싶으면 위의 「내 데이터」에서 먼저 받아 두세요. 같이 보던 여행에서는 빠지고, 내가 주인인 여행은 같이 보던 사람에게서도 사라져요.`));
  // 같이 쓰는 여행 — 내가 주인이고 다른 사람이 멤버로 있는 여행은 그 사람들에게서도 사라진다. 개수를 미리 보여 주고 확인 창에서 한 번 더
  const impact = $('p', 'shared-loss', ''); impact.hidden = true; wd.appendChild(impact);
  const sharedText = n => `다른 사람과 같이 쓰는 내 여행 ${n}개가 그 사람들에게서도 사라져요.`;
  store.accountImpact?.().then(({ sharedTrips: n }) => { if (n) { impact.innerHTML = `<b style="color:var(--warn)">${esc(sharedText(n))}</b>`; impact.hidden = false; } }).catch(() => {});
  const wr = $('div', 'row'); const wi = $('input', 'text'); wi.type = 'text'; wi.placeholder = '탈퇴 라고 적어 주세요';
  const wGo = $('button', 'btn', '탈퇴하기'); wGo.type = 'button'; wGo.disabled = true; wGo.style.color = 'var(--warn)'; const wMsg = $('span', null, '');
  wi.oninput = () => { wGo.disabled = wi.value.trim() !== '탈퇴'; };
  wGo.onclick = async () => {
    let n = 0; try { n = (await store.accountImpact?.())?.sharedTrips || 0; } catch {}
    if (!confirm(`정말 탈퇴할까요? 지금 바로 모두 지워져요.${n ? `\n${sharedText(n)}` : ''}`)) return;
    wGo.disabled = true; wGo.textContent = '지우는 중…';
    try { await store.deleteAccount(); setState({ pr: null, tab: 'home' }); }
    catch (e) { note(wMsg, e.message || e, true); wGo.textContent = '탈퇴하기'; wGo.disabled = false; }
  };
  wr.append(wi, wGo, wMsg); wd.appendChild(wr); side.appendChild(wd);
  side.appendChild($('p', 'muted legal', `<a href="#tab=terms">이용약관</a> · <a href="#tab=privacy">개인정보처리방침</a>`));
}

let mailSent = '';            // 보낸 메일 안내 (주소 + 무엇을 보냈나)
let authMode = 'login';       // login · signup · reset
const LEGAL = '<a href="#tab=terms">이용약관</a>과 <a href="#tab=privacy">개인정보처리방침</a>';
let guestName = '';   // 브라우저 저장 모드의 이름 칸 — 다시 그려도 지워지지 않게 (화면 상태)
function renderLogin({ $, side, store, render, state: ctxState, joinPending, authNote, pendingPlan, CITIES }) {
  const p = $('div', 'panel');
  // 플랜에서 「여행으로 저장」을 눌러 여기로 왔다 — 왜 왔는지, 플랜이 어떻게 되는지 먼저 알린다
  const pendingNote = pendingPlan && $('p', 'pendingnote', `<b>${esc(`${CITIES?.[pendingPlan.c] || pendingPlan.c} ${pendingPlan.d}일`)} 플랜을 저장하려면 ${store.kind === 'supabase' ? '로그인' : '이름을 적고 시작'}해 주세요.</b> 플랜은 기억해 뒀어요 — 들어오면 바로 저장할지 물어봐요.`);
  if (authNote) p.appendChild($('p', 'authnote', `메일 링크를 쓸 수 없어요 (${esc(authNote)}). 링크는 한 번만 쓸 수 있고 시간이 지나면 끝나요. 아래에서 새로 받아 주세요.`));
  if (store.kind === 'supabase') {
    // 세 화면을 한 노선의 역으로 — 지금 있는 역만 채워진다
    p.classList.add('auth');
    const line = $('nav', 'authline'); line.setAttribute('aria-label', '계정');
    for (const [m, label] of [['login', '로그인'], ['signup', '회원가입'], ['reset', '비밀번호 찾기']]) {
      const b = $('button', null, `<i></i><span>${label}</span>`); b.type = 'button'; b.setAttribute('aria-current', authMode === m ? 'page' : 'false');
      b.onclick = () => { authMode = m; mailSent = ''; render(); }; line.appendChild(b);
    }
    p.appendChild(line);
    p.appendChild($('p', 'authlead', { login: '여행별로 플랜과 살 것, 사진을 모아 둬요. 어느 기기에서든 같은 여행이 열려요.', signup: '이메일과 비밀번호만 있으면 돼요. 플랜을 짜는 데는 가입이 필요 없어요.', reset: '가입한 이메일로 새 비밀번호를 정하는 링크를 보내요.' }[authMode]));
    if (pendingNote) p.appendChild(pendingNote);
    else if (Object.keys(ctxState.p).length) p.appendChild($('p', null, '<b>지금 만든 플랜은 그대로 있어요</b> — 로그인한 뒤 플랜의 「저장」을 누르면 내 여행에 남아요.'));
    if (joinPending) p.appendChild($('p', null, '<b>초대받은 여행이 있어요</b> — 로그인하면 바로 열려요.'));
    if (mailSent) {
      p.appendChild($('p', null, `<b>${esc(mailSent)}</b> — 메일의 링크를 누르면 여기로 돌아와요. 안 보이면 스팸함도 확인해 주세요.`));
      const back = $('button', 'btn', '로그인 화면으로'); back.type = 'button'; back.onclick = () => { mailSent = ''; authMode = 'login'; render(); };
      p.appendChild(back); side.appendChild(p); return;
    }
    const field = (type, label, ac, hint) => { const l = $('label', 'field', `<span>${label}${hint ? ` <em>${hint}</em>` : ''}</span>`); const i = $('input', 'text'); i.type = type; i.autocomplete = ac; l.appendChild(i); p.appendChild(l); return i; };
    const nm = authMode === 'signup' ? field('text', '이름', 'nickname', '여행 목록에 보여요') : null;
    const inp = field('email', '이메일', 'email');
    const pw = authMode !== 'reset' ? field('password', '비밀번호', authMode === 'signup' ? 'new-password' : 'current-password', authMode === 'signup' ? '8자 이상' : '') : null;
    const pw2 = authMode === 'signup' ? field('password', '비밀번호 확인', 'new-password') : null;
    const err = $('p', null, '');
    const say = m => { err.innerHTML = `<b style="color:var(--warn)">${esc(m)}</b>`; };
    const email = () => { const v = inp.value.trim(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { say('이메일 주소를 확인해 주세요.'); inp.focus(); return null; } return v; };
    const KO = { 'Invalid login credentials': '이메일이나 비밀번호가 맞지 않아요.', 'Email not confirmed': '가입 확인 메일의 링크를 먼저 눌러 주세요.', 'User already registered': '이미 가입된 이메일이에요. 로그인하거나 비밀번호 찾기를 써 주세요.' };
    const busy = async (b, label, fn) => { b.disabled = true; const t = b.textContent; b.textContent = label; try { await fn(); } catch (x) { const m = x.message || String(x); say(KO[m] || (/rate limit/i.test(m) ? '메일을 너무 자주 보냈어요. 잠시 뒤 다시 해 주세요.' : m)); b.disabled = false; b.textContent = t; } };
    const row = $('div', 'row');
    if (authMode === 'login') {
      const go = $('button', 'btn primary', '로그인'); go.type = 'button';
      go.onclick = () => { const e = email(); if (!e) return; if (!pw.value) { pw.focus(); return; } busy(go, '확인 중…', async () => { await store.signIn({ email: e, password: pw.value }); render(); }); };
      pw.onkeydown = ev => { if (ev.key === 'Enter') go.click(); };
      const link = $('button', 'btn ghost', '메일 링크로 로그인'); link.type = 'button';
      link.onclick = () => { const e = email(); if (!e) return; busy(link, '보내는 중…', async () => { await store.signIn({ email: e }); mailSent = `${e} 로 로그인 링크를 보냈어요`; render(); }); };
      row.append(go, link);
    } else if (authMode === 'signup') {
      const go = $('button', 'btn primary', '가입하기'); go.type = 'button';
      go.onclick = () => {
        const e = email(); if (!e) return;
        if (!nm.value.trim()) { say('이름을 적어 주세요.'); nm.focus(); return; }
        if (pw.value.length < 8) { say('비밀번호는 8자 이상이에요.'); pw.focus(); return; }
        if (pw.value !== pw2.value) { say('두 비밀번호가 달라요.'); pw2.focus(); return; }
        busy(go, '가입하는 중…', async () => { const r = await store.signUp({ name: nm.value, email: e, password: pw.value }); if (!r.session) mailSent = `${e} 로 가입 확인 메일을 보냈어요`; render(); });
      };
      row.append(go);
    } else {
      const go = $('button', 'btn primary', '재설정 링크 받기'); go.type = 'button';
      go.onclick = () => { const e = email(); if (!e) return; busy(go, '보내는 중…', async () => { await store.resetPassword(e); mailSent = `${e} 로 비밀번호 재설정 링크를 보냈어요. 링크로 들어오면 새 비밀번호를 정하는 화면이 열려요`; render(); }); };
      row.append(go);
    }
    p.append(row, err);
    if (authMode === 'signup') p.appendChild($('p', 'muted', `가입하면 ${LEGAL}에 동의하는 것으로 봐요.`));
    p.appendChild($('p', 'muted', '메일(로그인 링크·가입 확인·재설정)은 시간당 몇 통으로 제한돼 있어요. 안 오면 잠시 뒤 다시 해 주세요.'));
  } else {
    p.appendChild($('h2', null, '내 여행'));
    if (pendingNote) p.appendChild(pendingNote);
    p.appendChild($('p', null, '여행별로 플랜·살 것·사진을 모아 둔다. 지금은 <b>이 브라우저 안에만</b> 저장된다(기기를 바꾸면 안 보인다).'));
    const row = $('div', 'row');
    const inp = $('input', 'text'); inp.type = 'text'; inp.placeholder = '이름'; inp.maxLength = 40; inp.value = guestName; inp.oninput = () => { guestName = inp.value; };   // 치는 중에 화면이 다시 그려져도 이름이 남게
    const go = $('button', 'btn primary', '시작'); go.type = 'button';
    const run = async () => { if (!inp.value.trim()) { inp.focus(); return; } await store.signIn({ name: inp.value }); guestName = ''; render(); };
    go.onclick = run; inp.onkeydown = e => { if (e.key === 'Enter') run(); };
    row.append(inp, go); p.appendChild(row);
  }
  side.appendChild(p);
}

function renderList(ctx) {
  const { state, setState, $, side, store, user, projects, CITIES, render } = ctx;
  const head = $('div', 'panel');
  head.appendChild($('h2', null, `${esc(user.name)}의 여행`));
  const row = $('div', 'row');
  // 여행 만들기 입구 셋이 모두 여기로 — 플랜(구간) 여러 개를 날짜순으로 묶어 저장하고 연다
  const md = dt => `${Number(dt.slice(5, 7))}/${Number(dt.slice(8, 10))}`;
  const newTrip = async (legs, name) => {
    legs = [...legs].sort((x, y) => (x.dt || '').localeCompare(y.dt || ''));
    const end = legs.at(-1), endDt = end.dt && new Date(Date.parse(end.dt) + (end.d - 1) * 864e5).toISOString().slice(0, 10);
    name ||= legs.map(st => CITIES[st.c]).join('·') + (legs[0].dt ? ` ${md(legs[0].dt)}–${md(endDt)}` : '');
    const pr = await store.createProject({ name, city: legs[0].c, hash: legs.map(planHash).join('\n') });
    setState({ pr: pr.id });
  };
  const fail = (el, e) => { el.textContent = `만들지 못했어요 — ${e.message || e}`; };
  const msg = $('p', 'muted', '');
  const nw = $('button', 'btn primary', '지금 플랜으로 새 여행'); nw.type = 'button';
  nw.onclick = () => { const name = prompt('여행 이름', `${CITIES[state.c]} ${state.d}일`); if (name) newTrip([state], name).catch(e => fail(msg, e)); };
  // 구글 지도 타임라인 → 실제로 다닌 여행. 파일은 이 브라우저 안에서만 읽는다
  const tl = $('button', 'btn', '구글 타임라인 가져오기'); tl.type = 'button';
  const file = $('input'); file.type = 'file'; file.accept = '.json,application/json'; file.hidden = true; file.id = 'timeline-file';
  tl.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return;
    try {
      const visits = parseVisits(JSON.parse(await f.text()));
      const cityData = {};
      for (const id of Object.keys(ctx.INDEX.cities)) { try { cityData[id] = await ctx.loadCity(id); } catch {} }
      const trips = buildTrips(visits, ctx.INDEX, cityData);
      if (!trips.length) { msg.textContent = '지원하는 도시(런던·파리·도쿄·오사카·교토·로마·바르셀로나)에 머문 기록을 못 찾았어요.'; return; }
      // 랜드마크에 안 맞은 곳은 「시각 머문 곳」 — 이름은 플랜에서 고친다
      await newTrip(trips.map(t => ({ ...DEFAULTS, c: t.city, d: t.d, t: t.t, e: t.e, s: t.s, p: t.p, m: t.m, u: t.u.map(({ at, lat, lng, min }) => ({ name: `${at.slice(11)} 머문 곳`, lat, lng, min })), o: t.o, ds: t.ds, dt: t.dt })),
        `${trips.map(t => CITIES[t.city]).join('·')} ${md(trips[0].dates[0])}–${md(trips.at(-1).dates.at(-1))} (실제 동선)`);
    } catch (e) { fail(msg, e); }
  };
  row.append(nw, tl, file); head.appendChild(row); head.appendChild(msg);
  // 플랜 링크 여러 개 → 여행 하나 (도시마다 구간). 링크의 # 뒤만 읽는다
  const lk = $('details'); lk.appendChild($('summary', null, '플랜 링크로 여행 만들기'));
  const ta = $('textarea', 'text'); ta.rows = 3; ta.placeholder = '플랜 링크를 붙여 넣어요 — 여러 도시면 줄마다 하나씩';
  const lkGo = $('button', 'btn primary', '여행 만들기'); lkGo.type = 'button'; const lkMsg = $('span', 'muted', '');
  lkGo.onclick = () => {
    const legs = (ta.value.match(/#[^\s]+/g) || []).map(h => decode(h)).filter(st => CITIES[st.c] && Object.keys(st.p).length + st.u.length);
    if (!legs.length) { lkMsg.textContent = '장소가 담긴 플랜 링크를 못 찾았어요.'; return; }
    newTrip(legs).catch(e => fail(lkMsg, e));
  };
  const lkRow = $('div', 'row'); lkRow.append(ta, lkGo, lkMsg); lk.appendChild(lkRow); head.appendChild(lk);
  head.appendChild($('p', 'muted', '타임라인 파일은 구글 지도 앱 → 설정 → 위치 및 개인정보 → 타임라인 내보내기에서 받아요. 파일은 이 브라우저 안에서만 읽고, 만들어진 플랜만 저장돼요.'));
  side.appendChild(head);

  if (!projects.length) {
    const em = $('div', 'panel empty', '<div class="emptyline" aria-hidden="true"><i></i><b>+</b></div><h3>아직 여행이 없어요</h3><p>도시를 골라 가고 싶은 곳을 담고, 플랜의 「저장」을 누르면 여기에 역처럼 쌓여요.</p>');
    const go = $('button', 'btn primary', '도시 고르기'); go.type = 'button'; go.onclick = () => setState({ tab: 'home' }); em.appendChild(go);
    side.appendChild(em); return;
  }
  const grid = $('div', 'cards');
  for (const p of projects) {
    const ci = ctx.INDEX?.cities?.[p.city] || {};
    const card = $('a', 'card trip'); card.href = '#';
    card.innerHTML = `<img src="${esc(ci.image || '')}" alt="" loading="lazy"><div class="cap"><b>${esc(p.name)}${p.id === user.prefs?.lastPr ? ' · 최근' : ''}</b><span>${legsOf(p.hash).map(h => esc(CITIES[decode('#' + h).c] || '')).join(' → ')} · 사진 ${p.photos.length} · 살 것 ${p.shopping.filter(x => !x.done).length} · ${fmtDate(p.updatedAt)}</span></div>`;
    card.onclick = e => { e.preventDefault(); setState({ pr: p.id }); };
    ctx.cardTools(card, p, store, render);   // 이름·삭제
    grid.appendChild(card);
  }
  side.appendChild(grid);
}

async function renderProject(ctx) {
  const { state, setState, $, side, store, project: p, CITIES, render, map, INDEX, loadCity, plan, resolvePlaces, canEdit = true, isOwner = true, saveToProject } = ctx;
  const ci = INDEX?.cities?.[p.city] || {};
  const legs = legsOf(p.hash).map(h => decode('#' + h));
  const crumb = $('nav', 'crumb');
  const cb = $('a', null, ctx.user ? '← 내 여행' : '← 홈'); cb.href = '#'; cb.onclick = e => { e.preventDefault(); ctx.backTo({ pr: null, tab: ctx.user ? 'mine' : 'home' }); };
  crumb.append(cb, $('span', null, esc(p.name)));
  side.appendChild(crumb);
  const head = $('div', 'panel'); head.style.padding = '0'; head.style.overflow = 'hidden';
  if (ci.image) { const cover = $('div', 'cover'); cover.innerHTML = `<img src="${esc(ci.image)}" alt=""><div class="cap"><b>${esc(p.name)}</b><span>${legs.map(l => esc(CITIES[l.c] || l.c)).join(' → ')} · 만든 날 ${fmtDate(p.createdAt)} · 고친 날 ${fmtDate(p.updatedAt)}</span></div>`; head.appendChild(cover); }
  const inner = $('div', null); inner.style.padding = '12px 16px 16px'; head.appendChild(inner);
  if (isOwner) { const ren = $('button', 'btn sm', '이름 바꾸기'); ren.type = 'button'; ren.onclick = async () => { const n = prompt('여행 이름', p.name); if (!n || n === p.name) return; await store.updateProject(p.id, { name: n }); render(); }; inner.appendChild(ren); }
  if (p.lastEditedBy) inner.appendChild($('span', 'muted', ` 마지막 수정 ${esc(p.lastEditedBy)}`));
  const row = $('div', 'row');
  const load = $('button', 'btn primary', '이 플랜 열기'); load.type = 'button';
  load.onclick = () => setState({ ...legs[0], tab: 'plan', pr: p.id, lg: 0 });
  row.appendChild(load);
  if (canEdit && legs.length === 1) { const save = $('button', 'btn', '지금 플랜을 여기 저장'); save.type = 'button'; save.onclick = async () => { try { await (saveToProject ? saveToProject(p.id) : store.updateProject(p.id, { city: state.c, hash: planHash(state) })); save.textContent = '저장됨'; setTimeout(render, 600); } catch (e) { alert(`저장하지 못했어요 — ${e.message || e}`); } }; row.appendChild(save); }
  if (isOwner) { const del = $('button', 'btn sm', '삭제'); del.type = 'button'; del.onclick = async () => { if (!confirm(`「${p.name}」을 지울까요? 사진도 같이 지워져요.`)) return; await store.deleteProject(p.id); setState({ pr: null }); }; row.appendChild(del); }
  inner.appendChild(row);
  side.appendChild(head);

  // 플랜 요약 — 노선도 모양 그대로, 구간 하나씩 (지도도 그 구간만)
  const li = Math.min(tripLeg.get(p.id) || 0, legs.length - 1), st = legs[li];
  if (legs.length > 1) {
    const pills = $('div', 'legpills');
    legs.forEach((l, k) => { const b = $('button', 'btn sm' + (k === li ? ' primary' : ''), esc(CITIES[l.c] || l.c)); b.type = 'button'; b.onclick = () => { tripLeg.set(p.id, k); render(); }; pills.appendChild(b); });
    side.appendChild(pills);
  }
  try {
    const cd = await loadCity(st.c);
    const places = resolvePlaces(st, cd);
    const sum = $('div', 'panel'); const sh = $('div', 'row');
    sh.appendChild($('h2', null, `${esc(CITIES[st.c] || st.c)} <span class="muted" style="font-weight:500">· ${st.d}일 · ${places.length}곳${st.dt ? ` · ${Number(st.dt.slice(5, 7))}/${Number(st.dt.slice(8, 10))}부터` : ''}</span>`));
    const op = $('button', 'btn sm', '플랜 열기'); op.type = 'button'; op.style.marginLeft = 'auto'; op.onclick = () => setState({ ...st, tab: 'plan', pr: p.id, lg: li }); sh.appendChild(op); sum.appendChild(sh);
    if (!places.length) sum.appendChild($('p', 'muted', '아직 고른 장소가 없어요. 「플랜 열기」로 가서 고르면 여기 노선이 떠요.'));
    else {
      const start = st.s || { lat: cd.center[0], lng: cd.center[1] };
      const perDay = perDayOf(st);
      const res = plan(places, { days: st.d, start, dayStart: st.t, dayEnd: st.e, pref: st.v, legs: st.l, manual: st.o, perDay, algo: st.a });
      const lines = $('div', 'v2lines'), bounds = [[start.lat, start.lng]], css = getComputedStyle(document.body);
      const key = `${p.id}:${li}`, sel = tripDay.get(key) ?? null;
      const pick = d => { d === null ? tripDay.delete(key) : tripDay.set(key, d); render(); };
      const chips = $('div', 'legpills');
      [null, ...res.days.map((d, i) => d.stops.length ? i : -1).filter(i => i >= 0)].forEach(d => {
        const b = $('button', 'btn sm' + (d === sel ? ' primary' : ''), d === null ? '전체' : `${d + 1}일차`); b.type = 'button'; b.onclick = () => pick(d); chips.appendChild(b);
      });
      const dayKeys = res.days.map((d, i) => d.stops.length ? `${key}:${i}` : null).filter(Boolean), allFolded = dayKeys.every(k => tripFold.has(k));
      const fa = $('button', 'btn sm', allFolded ? '모두 펴기' : '모두 접기'); fa.type = 'button'; fa.style.marginLeft = 'auto';
      fa.onclick = () => { dayKeys.forEach(k => allFolded ? tripFold.delete(k) : tripFold.add(k)); render(); };
      chips.appendChild(fa); sum.appendChild(chips);
      res.days.forEach((day, i) => {
        if (!day.stops.length) return;
        const cv = `--d${i % 10 + 1}`, col = css.getPropertyValue(cv).trim() || '#1F4FA8';
        const ln = $('section', 'line ro' + (i === sel ? ' active' : '')); ln.style.setProperty('--c', `var(${cv})`);
        if (sel !== null && i !== sel) ln.style.opacity = '.45';
        ln.innerHTML = `<header><b>${i + 1}일차</b><span>${hm(day.stops[0].arrive)}–${hm(day.end)} · 이동 ${day.moveMin}분</span></header>`;
        const ol = $('ol');
        for (const x of day.stops) {
          const who = p.edits?.[x.place.id]?.by, o = x.place.opts[x.place.opt];
          ol.appendChild($('li', 'stn', `<time>${hm(x.arrive)}</time><i class="dot"></i><div><div class="nm">${esc(x.place.name)}${who ? ` <span class="who">${esc(who)}</span>` : ''}</div><div class="meta">${esc(o?.label && o.label !== '머물기' ? o.label + ' · ' : '')}${o?.min || ''}분</div></div>`));
        }
        ln.appendChild(ol); lines.appendChild(ln);
        const hd = ln.querySelector('header'), fk = `${key}:${i}`; hd.style.cursor = 'pointer'; hd.onclick = () => pick(i === sel ? null : i);
        const fold = $('button', 'eye fold', '▾'); fold.type = 'button'; fold.setAttribute('aria-expanded', !tripFold.has(fk)); fold.setAttribute('aria-label', tripFold.has(fk) ? '펴기' : '접기');
        fold.onclick = e => { e.stopPropagation(); tripFold.has(fk) ? tripFold.delete(fk) : tripFold.add(fk); render(); };
        hd.appendChild(fold); ol.hidden = tripFold.has(fk);
        if (sel !== null && i !== sel) return;
        const s0 = perDay[i]?.start || start;
        drawDayRoute(map, day, s0, col, bounds);
      });
      sum.appendChild(lines);
      if (res.dropped.length) sum.appendChild($('p', 'muted', `시간이 모자라 뺀 곳 ${res.dropped.length}: ${res.dropped.map(x => esc(x.place.name)).join(', ')}`));
      map.fitBounds(bounds, 40);
    }
    side.appendChild(sum);
  } catch (e) { side.appendChild($('div', 'panel', `<p class="muted">노선을 못 그렸어요 — ${esc(e.message || e)}</p>`)); }
  side.appendChild(await renderShare(ctx));
  if (!canEdit) return;   // 보기만: 살 것·사진은 아래 읽기 전용으로 — 지금은 생략

  // 살 것
  const shop = $('div', 'panel'); shop.appendChild($('h2', null, `살 것 <span class="muted" style="font-weight:500">${p.shopping.filter(x => x.done).length}/${p.shopping.length}</span>`));
  const add = $('div', 'row');
  const inp = $('input', 'text'); inp.type = 'text'; inp.placeholder = '살 것 — 가이드의 기념품에서 「담기」로도 들어와요'; inp.maxLength = 80;
  const ab = $('button', 'btn sm', '추가'); ab.type = 'button';
  const addRun = async () => { const t = inp.value.trim(); if (!t) return; await store.updateProject(p.id, { shopping: [...p.shopping, { text: t, done: false }] }, { expect: p.version }); render(); };
  ab.onclick = addRun; inp.onkeydown = e => { if (e.key === 'Enter') addRun(); };
  add.append(inp, ab); shop.appendChild(add);
  p.shopping.forEach((it, i) => {
    const r = $('div', 'row');
    const cb = $('input'); cb.type = 'checkbox'; cb.checked = it.done; cb.id = 'sh-' + i;
    cb.onchange = async () => { const s = p.shopping.map((x, j) => j === i ? { ...x, done: cb.checked } : x); await store.updateProject(p.id, { shopping: s }, { expect: p.version }); render(); };
    const lab = $('label', null, esc(it.text)); lab.htmlFor = cb.id; if (it.done) lab.style.cssText = 'text-decoration:line-through;color:var(--faint)';
    const x = $('button', 'btn sm', '×'); x.type = 'button'; x.onclick = async () => { await store.updateProject(p.id, { shopping: p.shopping.filter((_, j) => j !== i) }, { expect: p.version }); render(); };
    r.append(cb, lab, x); shop.appendChild(r);
  });
  side.appendChild(shop);

  // 사진
  const ph = $('div', 'panel'); ph.appendChild($('h2', null, `사진 <span class="muted" style="font-weight:500">${p.photos.length}장</span>`));
  ph.appendChild($('p', null, '올리면 사진 안의 GPS로 지도에 찍혀요. GPS가 없으면 아래에서 장소를 골라 붙여 주세요.'));
  const cityData = await loadCity(p.city).catch(() => ({ places: [] }));
  const placeName = id => cityData.places.find(x => x.id === id)?.name;
  // 올리기: 파일 고르기 + 끌어다 놓기. 한 장씩 진행을 보여준다
  const drop = $('div', 'drop'); drop.innerHTML = '<b>사진을 여기 끌어다 놓거나</b> <span class="muted">눌러서 골라요 · 여러 장 가능 · 올릴 때 긴 변 1200px로 줄여요</span>';
  const file = $('input'); file.type = 'file'; file.accept = 'image/*'; file.multiple = true; file.hidden = true;
  const prog = $('p', 'muted', '');
  const ingest = async files => {
    const list = [...files].filter(f => f.type.startsWith('image/')); if (!list.length) return;
    let n = 0;
    for (const f of list) {
      prog.textContent = `올리는 중 ${++n}/${list.length} — ${f.name}`;
      try {
        const [dataUrl, gps] = await Promise.all([shrink(f), gpsOf(f)]);
        await store.addPhoto(p.id, { dataUrl, lat: gps?.lat ?? null, lng: gps?.lng ?? null, placeId: nearest(cityData, gps), note: '', takenAt: f.lastModified });
      } catch (e) { alert(`「${f.name}」을 담지 못했어요 — ${e.message || '브라우저 저장 한도(약 5MB)를 넘었을 수 있어요'}`); break; }
    }
    render();
  };
  drop.onclick = () => file.click(); file.onchange = () => ingest(file.files);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); ingest(e.dataTransfer.files); };
  ph.append(drop, file, prog);
  // 장소별로 묶어 보여준다 — GPS로 붙은 장소, 손으로 고른 장소, 장소 없음
  const groups = new Map();
  for (const x of [...p.photos].sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0))) { const k = x.placeId || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
  const order = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || (placeName(a) || '').localeCompare(placeName(b) || ''));
  for (const k of order) {
    ph.appendChild($('h3', 'photogroup', `${esc(placeName(k) || '장소 없음')} <span class="muted" style="font-weight:500">${groups.get(k).length}장</span>`));
    for (const x of groups.get(k)) ph.appendChild(photoRow(x));
  }
  function photoRow(x) {
    const r = $('div', 'photo');
    const img = $('img'); img.src = x.url || x.dataUrl; img.loading = 'lazy'; img.title = '크게 보기'; img.onclick = () => lightbox(x.url || x.dataUrl, x.note || placeName(x.placeId) || ''); r.appendChild(img);
    const body = $('div', 'body');
    const sel = $('select', 'quiet'); sel.title = '어디서 찍었나';
    [['', x.lat != null ? 'GPS 자리' : '장소 없음'], ...cityData.places.map(pl => [pl.id, pl.name])].forEach(([v, l]) => { const o = $('option', null, esc(l)); o.value = v; o.selected = (x.placeId || '') === v; sel.appendChild(o); });
    sel.onchange = async () => { await store.updatePhoto(p.id, x.id, { placeId: sel.value || null }); render(); };
    const note = $('input', 'text'); note.type = 'text'; note.placeholder = '메모'; note.value = x.note || ''; note.maxLength = 120;
    note.onchange = async () => { await store.updatePhoto(p.id, x.id, { note: note.value }); };
    const meta = $('div', 'muted', `${x.takenAt ? fmtDate(x.takenAt) : ''}${x.lat != null ? ` · ${x.lat.toFixed(4)}, ${x.lng.toFixed(4)}` : ' · GPS 없음'}`);
    const tools = $('div', 'row');
    const pick = $('button', 'btn sm', x.lat != null ? '지도에서 위치 옮기기' : '지도에서 위치 찍기'); pick.type = 'button';
    pick.onclick = () => { ctx.pickPhoto?.(async ll => { await store.updatePhoto(p.id, x.id, { lat: ll.lat, lng: ll.lng, placeId: nearest(cityData, ll) || x.placeId || null }); render(); }); pick.textContent = '지도를 눌러 주세요…'; };
    const del = $('button', 'btn sm', '삭제'); del.type = 'button'; del.onclick = async () => { if (!confirm('이 사진을 지울까요?')) return; await store.deletePhoto(p.id, x.id); render(); };
    tools.append(pick, del);
    body.append(sel, note, meta, tools); r.appendChild(body);
    // 지도: 좌표가 있으면 그 자리, 없으면 고른 장소 자리
    const at = x.lat != null ? [x.lat, x.lng] : (placeName(x.placeId) ? (pl => [pl.lat, pl.lng])(cityData.places.find(q => q.id === x.placeId)) : null);
    if (at && map) map.html('route', { lat: at[0], lng: at[1] }, `<img src="${x.url || x.dataUrl}" style="width:36px;height:36px;object-fit:cover;border-radius:4px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">`, { title: x.note || placeName(x.placeId) || '사진', onClick: () => lightbox(x.url || x.dataUrl, x.note || placeName(x.placeId) || '') });
    return r;
  }
  side.appendChild(ph);
  if (p.photos.length && ctx.fitPhotos) ctx.fitPhotos(p.photos.filter(x => x.lat != null).map(x => ({ lat: x.lat, lng: x.lng })));
}

// GPS에서 1km 안의 가장 가까운 랜드마크 id (없으면 null)
function nearest(city, gps) {
  if (!gps) return null;
  let best = null, bd = 1;
  for (const pl of city.places) {
    const d = Math.hypot((pl.lat - gps.lat) * 111, (pl.lng - gps.lng) * 111 * Math.cos(gps.lat * Math.PI / 180));
    if (d < bd) { bd = d; best = pl.id; }
  }
  return best;
}
