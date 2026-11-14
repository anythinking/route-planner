// innerHTML에 들어가는 사용자·외부 문자열은 전부 이걸 거친다. note(큐레이션, <b>만 허용)만 예외.
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = v => (v == null ? '' : String(v)).replace(/[&<>"']/g, ch => MAP[ch]);
// − 값 + 단추 — onDelta(-1 | 1)
export function stepper(val, onDelta, fmt = v => v) {
  const mk = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; e.textContent = h; return e; };
  const w = mk('span', 'stepper'), a = mk('button', null, '−'), v = mk('span', 'val', fmt(val)), b = mk('button', null, '+');
  a.type = b.type = 'button'; a.onclick = () => onDelta(-1); b.onclick = () => onDelta(1);
  w.append(a, v, b); return w;
}
