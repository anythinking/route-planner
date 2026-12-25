// 장소의 종류 — 데이터의 cat(castle·temple·food…)을 화면이 가르는 큰 묶음으로 접는다. 숙소·공항·식당·병원처럼 "무엇을 하러 가는 곳인가"가 기준이고,
// 지도 마커 모양·일정 카드 표·담기 목록 필터가 전부 이 표 하나를 본다. 내 장소(u)는 kind를 직접 갖고, 출발점(s)은 늘 stay.
export const KINDS = {
  sight:   { label: '명소',    glyph: '',   hint: '볼거리·동네·공원' },
  food:    { label: '식당',    glyph: '🍴', hint: '먹을 곳·카페' },
  market:  { label: '시장',    glyph: '🧺', hint: '먹으며 걷는 시장' },
  event:   { label: '행사',    glyph: '🎌', hint: '그날만 있는 것' },
  airport: { label: '공항',    glyph: '✈', hint: '도착·출발' },
  clinic:  { label: '병원',    glyph: '✚',  hint: '진료·약국' },
  stay:    { label: '숙소',    glyph: '⌂',  hint: '하루를 시작하고 끝내는 곳' },
};
export const KIND_KEYS = Object.keys(KINDS);
const BY_CAT = { food: 'food', market: 'market', event: 'event', airport: 'airport', clinic: 'clinic', stay: 'stay', hotel: 'stay' };
// 장소 → 종류. 내 장소는 kind, 데이터 장소는 cat으로. 모르면 명소
export const kindOf = p => (p?.kind && KINDS[p.kind] ? p.kind : BY_CAT[p?.cat] || 'sight');
// 이름 옆 작은 표 — 명소는 표가 없다(대부분이라 시끄럽다)
export const kindTag = p => { const k = kindOf(p); return k === 'sight' ? '' : `<span class="kind k-${k}" title="${KINDS[k].hint}">${KINDS[k].glyph} ${KINDS[k].label}</span>`; };
