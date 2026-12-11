'use strict';
/* 하루여행 화면 (하루한판 app.js · 하루가계부 ledger.js 와 따로)
 * /trip                      여행 목록 (내 모든 공간의 여행)
 * /trip?space={sid}&id={tid} 여행 하나: 일정 · 티켓 · 준비물 · 경비 탭
 * 여행 하나는 GET 한 번에 전부 받고(장소·티켓·준비물·경비·정산), 저장·삭제 후에는 다시 받는다.
 * 1차는 지도 없이 "구글맵에서 보기/길찾기" 링크만 (API 키 불필요). 지도 넣기는 2차 (TRIP.md 6절).
 *
 * 오프라인 보기: "📥 오프라인 저장" 을 누른 여행만 응답을 Cache Storage('haru-trip-data')에, 티켓 파일을 'haru-trip-files' 에 저장한다.
 *   저장해 둔 여행은 열 때마다 최신으로 덮어쓰고, 지워진 티켓 파일은 기기에서도 지운다 (안 누른 여행은 저장하지 않음 — 폰에 쌓이지 않게).
 * 서버에 닿지 않으면 저장본으로 그리고 고치기 버튼은 숨긴다. 화면 파일(/trip, trip.js …)은 sw.js 가 네트워크 우선으로 저장한다.
 */

// ───────── 상태 ─────────
const T = {
  me: { id: '', name: '', login: '', ledger: false }, spaces: [], trips: [],
  sid: null, tid: null,  // 보고 있는 여행 (없으면 목록)
  data: null,            // GET 응답 {trip, places, tickets, checks, expenses, settlement}
  tab: 'plan',           // plan · tickets · checks · expenses
  day: 1,                // 일정 탭에서 보는 일차
  wish: false,           // 일정 탭에서 "가고 싶은 곳" 을 보는 중
  wishArea: '',          // 가고 싶은 곳 도시 칩 ('' = 전체)
  wishAll: false,        // 일차 화면 아래 후보: 다른 도시도 보기
  pickOpen: true,        // 일차 화면 아래 후보 펼침
  visitedOnly: false,    // 일정: 간 곳만 보기
  checkGroup: null,      // 체크리스트 탭에서 들어가 있는 목록 (null = 목록 고르기)
  newGroups: [],         // 방금 만든 (아직 항목 없는) 목록
  ticketCat: 'all',
  offline: false,        // 저장본으로 보는 중
  savedAt: null,         // 저장본 시각 (ISO)
  focus: null,           // 잠깐 강조할 장소 id (티켓 → 일정으로)
  hit: null,             // 검색에서 고른 항목 id: 다시 그린 뒤 그 자리로 스크롤하고 잠깐 강조
};
const DATA_CACHE = 'haru-trip-data';
const FILE_CACHE = 'haru-trip-files';

const PLACE_CAT = { sight: '관광', food: '식사', shop: '쇼핑', stay: '숙소', move: '이동', etc: '기타' };
const PLACE_COLOR = { sight: 'var(--s1)', food: 'var(--s2)', shop: 'var(--s3)', stay: 'var(--s7)', move: 'var(--s-other)', etc: 'var(--s-other)' };
const MOVE = { walk: '🚶 도보', transit: '🚇 대중교통', car: '🚗 차', taxi: '🚕 택시', flight: '✈️ 비행기', etc: '➜ 이동' };
const TICKET_CAT = { flight: '항공', stay: '숙소', transit: '교통', entry: '입장권', etc: '기타' };
const EXP_CAT = { food: '식사', transit: '교통', stay: '숙소', sight: '관광', shop: '쇼핑', etc: '기타' };
/** 경비 결제 수단 (비우면 안 정함) */
const PAY = { cash: '💵 현금', card: '💳 카드' };
const CURRENCIES = { KRW: '원', JPY: '엔', USD: '달러', EUR: '유로', CNY: '위안', TWD: '대만 달러', HKD: '홍콩 달러', THB: '바트',
  VND: '동', PHP: '페소', SGD: '싱가포르 달러', MYR: '링깃', IDR: '루피아', GBP: '파운드', AUD: '호주 달러', CAD: '캐나다 달러',
  CHF: '스위스 프랑', NZD: '뉴질랜드 달러' };
/** 환율을 100단위로 적는 통화 ("100엔 = 905원") */
const PER100 = new Set(['JPY', 'VND', 'IDR']);
/** 최소 단위 자릿수 0 인 통화 (ISO 4217, 서버 java.util.Currency 와 같게). 나머지는 2 */
const ZERO_DIGITS = new Set(['KRW', 'JPY', 'VND', 'CLP', 'ISK', 'PYG', 'UGX', 'XAF', 'XOF']);
const ZONES = { '': '(정하지 않음)', 'Asia/Seoul': '서울', 'Asia/Tokyo': '도쿄', 'Asia/Shanghai': '베이징·상하이', 'Asia/Taipei': '타이베이',
  'Asia/Hong_Kong': '홍콩', 'Asia/Bangkok': '방콕', 'Asia/Ho_Chi_Minh': '호찌민·하노이', 'Asia/Manila': '마닐라·세부',
  'Asia/Singapore': '싱가포르', 'Asia/Kuala_Lumpur': '쿠알라룸푸르', 'Asia/Makassar': '발리', 'Pacific/Guam': '괌·사이판',
  'Pacific/Honolulu': '하와이', 'Australia/Sydney': '시드니', 'Europe/London': '런던', 'Europe/Paris': '파리·로마·바르셀로나',
  'America/New_York': '뉴욕', 'America/Los_Angeles': 'LA·샌프란시스코' };
/** 체크리스트 기본 목록 (항목이 없어도 늘 보임). 목록이 빈 항목은 '준비물' */
const CHECK_GROUPS = ['예약할 것', '준비물', '쇼핑 리스트'];
const GROUP_ICON = { '예약할 것': '📅', '준비물': '🎒', '쇼핑 리스트': '🛍' };
const groupOf = c => c.group || '준비물';
const DEFAULT_CHECKS = ['여권', '항공권·숙소 예약 확인', '충전기·보조배터리', '멀티 어댑터', '유심·eSIM', '상비약', '세면도구', '옷·잠옷', '현금·카드', '여행자 보험'];

// ───────── 공통 유틸 ─────────
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const fmtDate = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`; };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const fmtTime = iso => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const won = n => Number(n || 0).toLocaleString('ko-KR') + '원';
const digitsOf = c => (ZERO_DIGITS.has(c) ? 0 : 2);
/** 최소 단위 정수 → "¥18,000" · "$10.00" */
function money(minor, c) {
  const d = digitsOf(c);
  try {
    return new Intl.NumberFormat('ko-KR', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol', minimumFractionDigits: d, maximumFractionDigits: d })
      .format(minor / 10 ** d);
  } catch (e) { return (minor / 10 ** d).toLocaleString('ko-KR') + ' ' + c; }
}
/** 입력한 금액(소수 가능) → 최소 단위 정수. 잘못되면 0 */
const toMinor = (text, c) => { const v = parseFloat(String(text).replace(/,/g, '')); return v > 0 ? Math.round(v * 10 ** digitsOf(c)) : 0; };
const fromMinor = (minor, c) => String(minor / 10 ** digitsOf(c));
const unitLabel = c => `${PER100.has(c) ? 100 : 1}${CURRENCIES[c] || c}`;

// 금액 묶음: {통화: 최소 단위 합}
const addSum = (sums, c, v) => { if (v) sums[c] = (sums[c] || 0) + v; return sums; };
const sumText = sums => Object.entries(sums).map(([c, v]) => money(v, c)).join(' + ');
/** 일정의 예상 금액 (통화가 비면 여행 통화) */
const budgetOf = p => (p.budget ? { [p.budgetCurrency || trip().currency]: p.budget } : {});
/** 그 일정에서 쓴 경비 */
const spentOf = id => T.data.expenses.filter(e => e.placeRef === id).reduce((m, e) => addSum(m, e.currency, e.amount), {});
/** 대략 원화 "약 17만 원" (환율을 모르는 통화가 있으면 빈칸) */
function approxWon(sums) {
  let total = 0;
  for (const [c, v] of Object.entries(sums)) {
    const rate = rateOf({ currency: c });
    if (!rate) return '';
    total += v / 10 ** digitsOf(c) * rate;
  }
  return total && Object.keys(sums).some(c => c !== 'KRW') ? `약 ${won(Math.round(total))}` : '';
}
/** 카드 아래 "예상 €25 · 씀 €32.50" */
function costLine(p) {
  const b = budgetOf(p), sp = spentOf(p.id);
  if (!Object.keys(b).length && !Object.keys(sp).length) return '';
  return `<div class="small tp-cost">${Object.keys(b).length ? `<span>예상 ${sumText(b)}</span>` : ''}${Object.keys(sp).length ? `<span class="spent">씀 ${sumText(sp)}</span>` : ''}</div>`;
}
// 일정 분류 → 경비 분류
const EXP_OF_PLACE = { sight: 'sight', food: 'food', shop: 'shop', stay: 'stay', move: 'transit', etc: 'etc' };

function on(root, type, selector, fn) {
  root.addEventListener(type, e => {
    const el = e.target.closest(selector);
    if (el && root.contains(el)) fn(el, e);
  });
}

const space = (sid = T.sid) => T.spaces.find(s => s.id === sid);
const canEdit = () => !T.offline && (space() || {}).role !== 'viewer';
const members = () => (space() || {}).members || [];
const isTeam = () => (space() || {}).kind === 'team';
function userName(id) {
  if (!id) return '';
  const m = members().find(x => x.id === id);
  return m ? m.name : (id === T.me.id ? T.me.name : '(나간 멤버)');
}
const trip = () => T.data.trip;
const dayCount = (t = trip()) => daysBetween(t.startDate, t.endDate) + 1;
const dayDate = n => addDays(trip().startDate, n - 1);
const dayLabel = n => `${n}일차 ${fmtDate(dayDate(n))}`;
const placesOf = day => T.data.places.filter(p => p.dayNo === day).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
/** 그날 일정을 상위·하위로 [{p, subs}] (하위 일정 = 상위 아래에 넣은 장소, 한 단계. 상위가 그날에 없으면 일반 일정처럼) */
function dayTree(day) {
  const list = placesOf(day);
  const ids = new Set(list.map(p => p.id));
  return list.filter(p => !p.parentRef || !ids.has(p.parentRef)).map(p => ({ p, subs: list.filter(c => c.parentRef === p.id) }));
}
const flatDay = day => dayTree(day).flatMap(g => [g.p, ...g.subs]);
/** 가고 싶은 곳: 일차가 없는 장소 (날을 아직 안 정한 후보). 꼭 가기 먼저, 도시·이름 순 */
const wishes = () => T.data.places.filter(p => p.dayNo == null)
  .sort((a, b) => b.must - a.must || (a.area || '').localeCompare(b.area || '') || a.name.localeCompare(b.name));
const areas = (list = T.data.places) => [...new Set(list.map(p => p.area).filter(Boolean))].sort();
/** 그날 도시: 그날 숙소에 적힌 도시, 없으면 그날 장소 중 마지막으로 도시가 적힌 것 */
function dayArea(day) {
  const list = placesOf(day).filter(p => p.area);
  const stay = list.filter(p => p.category === 'stay').pop();
  return (stay || list[list.length - 1] || {}).area || '';
}
const placeName = id => (T.data.places.find(p => p.id === id) || {}).name || '';
const ticketsOfPlace = id => T.data.tickets.filter(k => k.placeRef === id);
const fileUrl = id => `/files/${encodeURIComponent(id)}`;

// ───────── 구글맵 링크 (키 없음) ─────────
/**
 * 구글맵 검색어: 좌표 > "이름, 주소" > 이름.
 * 가게·호텔은 "이름, 주소" 라야 그 주소의 건물이 아니라 그 가게로 간다 (주소만 주면 건물로 감).
 * 단 이름이 한글이고 주소가 로마자(외국)면 이름은 내가 붙인 설명("포르투 스냅 투어")이라 구글이 못 찾으므로 주소만.
 */
function placeQuery(p) {
  if (p.lat != null && p.lng != null) return `${p.lat},${p.lng}`;
  if (!p.address) return p.name;
  if (/[가-힣]/.test(p.name) && /[A-Za-z]/.test(p.address)) return p.address;
  return `${p.name}, ${p.address}`;
}
const located = p => (p.lat != null && p.lng != null) || !!p.address;
const mapUrl = p => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeQuery(p))}`;
const dirUrl = p => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(placeQuery(p))}`;
/** 그날 동선: 처음 → (경유지 최대 9개) → 마지막. 주소(좌표) 있는 장소만 ("자유여행" 같은 항목은 구글이 못 찾아 경로가 깨짐) */
function routeUrl(list) {
  list = list.filter(located);
  if (list.length < 2) return '';
  const q = list.map(placeQuery);
  const way = q.slice(1, -1).slice(0, 9);
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(q[0])}&destination=${encodeURIComponent(q[q.length - 1])}`
    + (way.length ? `&waypoints=${encodeURIComponent(way.join('|'))}` : '');
}

// ───────── 서버 통신 ─────────
function csrfToken() {
  const m = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}
function setStatus(text, isError = false) {
  const el = $('#save-state');
  el.textContent = text;
  el.classList.toggle('err', isError);
}
class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const READ_TIMEOUT = 8000; // 읽기는 8초 안에 답이 없으면 끊고 저장본으로 (신호만 잡히고 안 되는 인터넷에서 멈춰 있지 않게)
async function request(method, path, body) {
  let res;
  const ctl = method === 'GET' && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), READ_TIMEOUT);
  try {
    res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': csrfToken() },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal: ctl ? ctl.signal : undefined,
    });
  } catch (e) {
    throw new ApiError(0, '서버에 연결할 수 없습니다');
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (res.status === 401) {
    setStatus('로그인이 만료되었습니다 — 새로고침 후 다시 로그인하세요', true);
    throw new ApiError(401, '로그인이 만료되었습니다');
  }
  if (res.status === 503) {
    setStatus('DB 에 연결할 수 없습니다', true);
    throw new ApiError(503, 'DB 에 연결할 수 없습니다');
  }
  let json = {};
  try { json = await res.json(); } catch (e) { /* 본문 없음 */ }
  if (!res.ok) throw new ApiError(res.status, json.error || String(res.status));
  return json;
}
const api = (sid = T.sid, tid = T.tid) => `/api/trip/spaces/${encodeURIComponent(sid)}/trips/${encodeURIComponent(tid)}`;

function savedNow(text = '저장됨') {
  const d = new Date();
  setStatus(`${text} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`);
}
function showError(err) {
  if (err.status === 409) setStatus('다른 사람이 먼저 수정해서 최신 내용으로 바꿨습니다', true);
  else if (err.status === 0) setStatus('서버에 연결할 수 없습니다', true);
  else if (![401, 503].includes(err.status)) setStatus('저장 실패 — ' + err.message, true);
}
/** 저장·삭제 하나: 실패하면 알리고 최신으로 다시 받는다 */
async function send(method, path, body) {
  try {
    setStatus('저장 중…');
    const res = await request(method, path, body);
    savedNow();
    return res;
  } catch (err) {
    showError(err);
    throw err;
  } finally {
    await loadTrip().catch(() => {});
  }
}

// ───────── 오프라인 저장본 ─────────
const cacheKey = (sid, tid) => `/trip-data/${encodeURIComponent(sid)}/${encodeURIComponent(tid)}`;
const hasCaches = () => typeof caches !== 'undefined';

async function putJson(key, value) {
  if (!hasCaches()) return;
  try {
    const c = await caches.open(DATA_CACHE);
    await c.put(key, new Response(JSON.stringify({ savedAt: new Date().toISOString(), value }), { headers: { 'Content-Type': 'application/json' } }));
  } catch (e) { /* 저장 공간 부족·차단: 오프라인 보기만 안 됨 */ }
}
async function getJson(key) {
  if (!hasCaches()) return null;
  try {
    const res = await caches.match(key, { cacheName: DATA_CACHE });
    return res ? await res.json() : null;
  } catch (e) { return null; }
}
const allFileIds = d => [...new Set(d.tickets.flatMap(k => k.fileIds))];

/** 여행 응답과 티켓 파일을 저장해 둔다 (덮어쓰기). 지난 저장본에만 있던 티켓 파일은 지운다. @return 저장된 티켓 파일 수 */
async function saveOffline(d) {
  const prev = await getJson(cacheKey(T.sid, T.tid));
  await putJson(cacheKey(T.sid, T.tid), d);
  T.savedAt = new Date().toISOString();
  if (!hasCaches()) return 0;
  let n = 0;
  try {
    const c = await caches.open(FILE_CACHE);
    const keep = new Set(allFileIds(d));
    for (const id of prev ? allFileIds(prev.value) : []) if (!keep.has(id)) await c.delete(fileUrl(id));
    for (const id of keep) {
      if (!(await c.match(fileUrl(id)))) {
        const res = await fetch(fileUrl(id), { credentials: 'same-origin' });
        if (res.ok) await c.put(fileUrl(id), res);
      }
      n++;
    }
  } catch (e) { /* 일부만 저장됨 */ }
  return n;
}
async function clearOffline() {
  T.savedAt = null;
  T.fileCount = null;
  if (!hasCaches()) return;
  try {
    const prev = await getJson(cacheKey(T.sid, T.tid));
    await (await caches.open(DATA_CACHE)).delete(cacheKey(T.sid, T.tid));
    const c = await caches.open(FILE_CACHE);
    const ids = new Set([...(T.data ? allFileIds(T.data) : []), ...(prev ? allFileIds(prev.value) : [])]);
    for (const id of ids) await c.delete(fileUrl(id));
  } catch (e) { /* 무시 */ }
}

function setOffline(on, savedAt) {
  T.offline = on;
  const bar = $('#offline-bar');
  bar.classList.toggle('hidden', !on);
  bar.textContent = on ? `오프라인 · ${savedAt ? fmtTime(savedAt) + '에 저장한 ' : ''}일정 (보기만 가능)` : '';
}

// ───────── 불러오기 ─────────
async function loadMeta() {
  try {
    const meta = await request('GET', '/api/trip/meta');
    putJson('/trip-data/meta', meta);
    setOffline(false);
    return meta;
  } catch (e) {
    if (e.status !== 0) throw e;
    const saved = await getJson('/trip-data/meta');
    if (!saved) throw e;
    setOffline(true, saved.savedAt);
    return saved.value;
  }
}

async function loadTrip() {
  if (!T.tid) return;
  let d;
  try {
    d = await request('GET', api());
    setOffline(false);
    T.data = d;
    // 저장해 둔 여행만 최신으로 덮어쓴다
    const saved = await getJson(cacheKey(T.sid, T.tid));
    T.savedAt = saved ? saved.savedAt : null;
    render();
    if (saved) saveOffline(d).then(n => { T.fileCount = n; renderSavedNote(); });
    return;
  } catch (e) {
    if (e.status !== 0) throw e;
    const saved = await getJson(cacheKey(T.sid, T.tid));
    if (!saved) throw e;
    setOffline(true, saved.savedAt);
    T.savedAt = saved.savedAt;
    d = saved.value;
  }
  T.data = d;
  render();
}

function open(sid, tid, push = true) {
  T.sid = sid;
  T.tid = tid;
  T.data = null;
  T.savedAt = null;
  T.fileCount = null;
  T.tab = 'plan';
  T.wish = false;
  T.wishArea = '';
  T.checkGroup = null;
  T.newGroups = [];
  T.ticketCat = 'all';
  const url = tid ? `/trip?space=${encodeURIComponent(sid)}&id=${encodeURIComponent(tid)}` : '/trip';
  if (push) history.pushState(null, '', url);
  if (!tid) { reloadList().catch(showLoadError); return; }
  $('#main').innerHTML = '<div class="empty">불러오는 중…</div>';
  loadTrip().then(() => {
    const t = trip();
    // 여행 중이면 오늘 일차, 아니면 1일차
    const n = daysBetween(t.startDate, today()) + 1;
    T.day = n >= 1 && n <= dayCount() ? n : 1;
    render();
  }).catch(showLoadError);
}

async function reloadList() {
  const meta = await loadMeta();
  T.me = meta.me;
  T.spaces = meta.spaces;
  T.trips = meta.trips;
  render();
}

function showLoadError(e) {
  if (e.status === 401) { location.replace('/login.html'); return; }
  $('#main').innerHTML = `<div class="empty">${e.status === 404 ? '여행이 없습니다 (지워졌거나 주소가 틀림).' : '불러오지 못했습니다: ' + esc(e.message)}
    <div><button class="ghost small" data-back>여행 목록으로</button></div></div>`;
  $('#main [data-back]').addEventListener('click', () => open(null, null));
}

// ───────── 화면 ─────────
function render() {
  $('#me-name').textContent = T.me.name || T.me.login;
  const main = $('#main');
  const fresh = main.cloneNode(false); // 이전 화면의 이벤트 리스너를 버린다
  main.replaceWith(fresh);
  if (!T.tid) { renderList(fresh); return; }
  if (!T.data) { fresh.innerHTML = '<div class="empty">불러오는 중…</div>'; return; }
  renderTrip(fresh);
  if (T.hit) {
    const el = fresh.querySelector(`[data-id="${CSS.escape(T.hit)}"]`);
    T.hit = null;
    if (el) {
      el.classList.add('tp-hit');
      el.scrollIntoView({ block: 'center' });
      setTimeout(() => el.classList.remove('tp-hit'), 2500);
    }
  }
}

/** 여행 상태 글자: D-3 · 여행 중 2일차 · 지난 여행 */
function when(t) {
  const n = daysBetween(today(), t.startDate);
  if (n > 0) return { text: `D-${n}`, cls: 'soon' };
  if (today() <= t.endDate) return { text: `여행 중 ${1 - n}일차`, cls: 'now' };
  return { text: '다녀옴', cls: 'past' };
}
const nights = t => { const n = dayCount(t); return n === 1 ? '당일' : `${n - 1}박 ${n}일`; };

function renderList(root) {
  const upcoming = T.trips.filter(t => t.endDate >= today()).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = T.trips.filter(t => t.endDate < today());
  const card = t => {
    const s = space(t.spaceId) || {};
    const w = when(t);
    return `<button type="button" class="panel tp-card" data-open="${esc(t.id)}" data-sid="${esc(t.spaceId)}">
      <div class="tp-card-top"><span class="tp-when ${w.cls}">${w.text}</span>
        <span class="space-tag muted small">${s.kind === 'team' ? '👥 ' : '👤 '}${esc(s.name || '')}</span></div>
      <h2>${esc(t.title)}</h2>
      <div class="muted small">${t.destination ? esc(t.destination) + ' · ' : ''}${fmtDate(t.startDate)} – ${fmtDate(t.endDate)} · ${nights(t)}</div>
    </button>`;
  };
  const editable = T.spaces.some(s => s.role !== 'viewer');
  root.innerHTML = `
  <div class="tp-list-head">
    <h1>내 여행</h1>
    <span class="grow"></span>
    ${editable && !T.offline ? '<button type="button" data-act="new">＋ 새 여행</button>' : ''}
  </div>
  ${T.trips.length ? '' : `<div class="panel empty tp-empty">아직 여행이 없어요.${editable && !T.offline ? ' <b>＋ 새 여행</b>으로 일정을 만들어 보세요.' : ''}</div>`}
  ${upcoming.length ? `<h2 class="tp-sec">다가오는 여행</h2><div class="tp-cards">${upcoming.map(card).join('')}</div>` : ''}
  ${past.length ? `<h2 class="tp-sec">지난 여행</h2><div class="tp-cards">${past.map(card).join('')}</div>` : ''}`;
  on(root, 'click', '[data-open]', el => open(el.dataset.sid, el.dataset.open));
  on(root, 'click', '[data-act=new]', () => tripDialog(null));
}

function renderTrip(root) {
  const t = trip();
  const s = space() || {};
  const w = when(t);
  const n = dayCount();
  if (T.day > n) T.day = n;
  const done = T.data.checks.filter(c => c.done).length;
  // 현지 시각은 한국과 다를 때만 (도쿄처럼 같으면 생략)
  const local = t.timezone && localNow(t.timezone) !== localNow('Asia/Seoul') ? localNow(t.timezone) : '';
  root.innerHTML = `
  <section class="panel tp-head">
    <div class="tp-head-main">
      <button type="button" class="icon tp-back" data-act="list" title="여행 목록" aria-label="여행 목록">←</button>
      <div class="tp-title">
        <h1>${esc(t.title)} <span class="tp-when ${w.cls}">${w.text}</span></h1>
        <div class="muted small">${t.destination ? esc(t.destination) + ' · ' : ''}${fmtDate(t.startDate)} – ${fmtDate(t.endDate)} · ${nights(t)}
          ${local ? ` · 현지 ${local}` : ''}</div>
        <div class="muted small">${s.kind === 'team' ? '👥 ' + esc(s.name) + ' · ' + members().map(m => esc(m.name)).join(', ') : '👤 ' + esc(s.name || '내 공간')}
          ${canEdit() ? '' : ' · <span class="badge lang">보기 전용</span>'}</div>
      </div>
      <span class="grow"></span>
      <span class="tp-saved muted small" id="saved-note"></span>
      ${canEdit() ? '<button type="button" class="ghost small" data-act="edit">✎<span class="label-text"> 여행 정보</span></button>' : ''}
      <button type="button" class="ghost small" data-act="more" title="더 보기" aria-label="더 보기">⋯</button>
    </div>
    ${cityChips()}
    <div class="tp-search">
      <input type="search" id="trip-search" placeholder="🔍 일정·티켓·체크리스트·메모 검색" aria-label="여행 안에서 검색" autocomplete="off">
      <div class="tp-search-results hidden" role="listbox"></div>
    </div>
    <div class="seg tp-tabs" role="tablist">
      ${[['plan', '🗓 일정', ''], ['tickets', '🎫 티켓', T.data.tickets.length || ''], ['checks', '✅ 체크리스트', T.data.checks.length ? done + '/' + T.data.checks.length : ''],
        ['notes', '📝 메모', (T.data.notes || []).length || ''], ['expenses', '💴 경비', '']].map(([k, label, n]) =>
        `<button type="button" role="tab" class="${T.tab === k ? 'on' : ''}" data-tab="${k}">${label}${n ? ` <span class="n">${n}</span>` : ''}</button>`).join('')}
    </div>
  </section>
  <div id="tab"></div>`;
  renderSavedNote();
  on(root, 'click', '[data-tab]', el => { T.tab = el.dataset.tab; render(); });
  on(root, 'click', '[data-act=list]', () => open(null, null));
  on(root, 'click', '[data-act=edit]', () => tripDialog(t));
  on(root, 'click', '[data-act=more]', () => moreDialog());
  bindSearch(root);
  on(root, 'click', '[data-city-day]', el => { T.tab = 'plan'; T.wish = false; T.day = Number(el.dataset.cityDay); render(); });
  on(root, 'click', '[data-act=save-offline]', () => saveNow());
  const tab = $('#tab', root);
  ({ plan: renderPlan, tickets: renderTickets, checks: renderChecks, notes: renderNotes, expenses: renderExpenses })[T.tab](tab);
}

/**
 * 도시 요약: 숙소에 적힌 도시로 묶은 머무는 기간 [{area, from, to}] (from~to 일차에 잠, 체크아웃은 to+1 일차).
 * 숙소가 없거나 도시가 비어 있는 밤에서 끊긴다
 */
function cityStays() {
  const out = [];
  for (let d = 1; d <= dayCount(); d++) {
    const stay = placesOf(d).filter(p => p.category === 'stay' && p.area).pop();
    const last = out[out.length - 1];
    if (stay && last && last.area === stay.area && last.to === d - 1) last.to = d;
    else if (stay) out.push({ area: stay.area, from: d, to: d });
  }
  return out;
}
/** "12/6–8", 달이 바뀌면 "12/30–1/2" */
function mdRange(a, b) {
  const x = parse(a), y = parse(b);
  return `${x.getMonth() + 1}/${x.getDate()}–${x.getMonth() === y.getMonth() ? '' : y.getMonth() + 1 + '/'}${y.getDate()}`;
}
/** 여행 머리글의 도시 칩 (두 도시 이상일 때). 누르면 그 도시 첫날, 여행 중이면 지금 도시 강조 */
function cityChips() {
  const list = cityStays();
  if (list.length < 2) return '';
  const now = daysBetween(trip().startDate, today()) + 1;
  return `<div class="tp-cities">${list.map(c => `<button type="button" class="${now >= c.from && now <= c.to ? 'now' : ''}" data-city-day="${c.from}"
    style="--dc: var(--s${(c.from - 1) % 8 + 1})" title="${c.from}일차로 · ${c.to - c.from + 1}박"><i></i><b>${esc(c.area)}</b>
    <span>${mdRange(dayDate(c.from), dayDate(c.to + 1))}</span></button>`).join('')}</div>`;
}

// ───────── 여행 안 검색 ─────────
/** 비교용: 대소문자·띄어쓰기 무시, 로마자 악센트 제거 (Gaudí → gaudi). 한글은 그대로 */
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').toLowerCase().replace(/\s+/g, '');

/** 검색 대상: [{id, kind, label, text, go}] — 장소·가고 싶은 곳·티켓·체크리스트·메모·경비 */
function searchIndex() {
  const d = T.data;
  const out = [];
  for (const p of d.places) {
    const parent = p.parentRef ? placeById(p.parentRef) : null;
    const label = p.dayNo == null ? `💡 ${p.name}`
      : `${p.dayNo}일차 · ${parent ? `${parent.time ? parent.time + ' ' : ''}${parent.name} ↳ ` : (p.time ? p.time + ' ' : '')}${p.name}`;
    out.push({ id: p.id, label, text: [p.name, p.address, p.memo, p.area], go: () => {
      T.tab = 'plan';
      T.wish = p.dayNo == null;
      if (p.dayNo) T.day = p.dayNo;
      T.focus = p.id;
    } });
  }
  for (const k of d.tickets) out.push({ id: k.id, label: `🎫 ${k.title}`, text: [k.title, k.memo], go: () => { T.tab = 'tickets'; T.ticketCat = 'all'; } });
  for (const c of d.checks) out.push({ id: c.id, label: `✅ ${groupOf(c)} · ${c.title}`, text: [c.title], go: () => { T.tab = 'checks'; T.checkGroup = groupOf(c); } });
  for (const n of d.notes || []) out.push({ id: n.id, label: `📝 ${n.title}`, text: [n.title, n.body], go: () => { T.tab = 'notes'; } });
  for (const e of d.expenses) out.push({ id: e.id, label: `💴 ${e.title} · ${money(e.amount, e.currency)}`, text: [e.title], go: () => { T.tab = 'expenses'; } });
  return out;
}

/** 찾은 곳 둘레 글자 (메모·주소에서 찾았을 때 무엇이 걸렸는지 보이게) */
function snippet(texts, q) {
  for (const t of texts.slice(1)) {
    const s = String(t || '');
    const flat = norm(s);
    if (!flat.includes(q)) continue;
    // 띄어쓰기를 지운 위치 → 원래 글자 위치 (대략)
    let i = 0, n = 0;
    const target = flat.indexOf(q);
    while (i < s.length && n < target) { if (!/\s/.test(s[i])) n++; i++; }
    const from = Math.max(0, i - 15);
    return (from > 0 ? '…' : '') + s.slice(from, i + q.length + 25).replace(/\s+/g, ' ') + '…';
  }
  return '';
}

function bindSearch(root) {
  const input = $('#trip-search', root);
  const box = $('.tp-search-results', root);
  if (!input) return;
  let hits = [];
  const close = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  const pick = h => {
    close();
    input.value = '';
    h.go();
    T.hit = h.id;
    if (T.tab === 'tickets' && h.label.startsWith('🎫')) { render(); openViewer(h.id); return; }
    render();
  };
  input.addEventListener('input', () => {
    const q = norm(input.value);
    if (!q) { close(); return; }
    hits = searchIndex().filter(h => h.text.some(t => norm(t).includes(q))).slice(0, 30);
    box.innerHTML = hits.length ? hits.map((h, i) => `<button type="button" class="tp-search-hit" data-i="${i}">
        <span>${esc(h.label)}</span>${norm(h.text[0]).includes(q) ? '' : `<span class="muted small">${esc(snippet(h.text, q))}</span>`}</button>`).join('')
      : '<div class="muted small tp-search-none">찾는 게 없어요.</div>';
    box.classList.remove('hidden');
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && hits.length && !box.classList.contains('hidden')) { e.preventDefault(); pick(hits[0]); }
    if (e.key === 'Escape') { input.value = ''; close(); input.blur(); }
  });
  // 결과를 누르는 동안 입력 칸의 blur 로 목록이 먼저 닫히지 않게 mousedown 에서 고른다
  box.addEventListener('mousedown', e => {
    const b = e.target.closest('[data-i]');
    if (b) { e.preventDefault(); pick(hits[Number(b.dataset.i)]); }
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
}

/** 현지 시각 "13:05" */
function localNow(zone) {
  try {
    return new Intl.DateTimeFormat('ko-KR', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  } catch (e) { return ''; }
}

function renderSavedNote() {
  const el = $('#saved-note');
  if (!el || !T.data) return;
  if (T.offline) { el.innerHTML = ''; return; }
  if (T.savedAt) {
    el.textContent = `📥 오프라인 저장됨 · 티켓 ${T.fileCount ?? allFileIds(T.data).length}개 · ${fmtTime(T.savedAt)}`;
    return;
  }
  // 출발 2주 전부터 여행이 끝날 때까지는 저장을 권한다
  const t = trip();
  const soon = daysBetween(today(), t.startDate) <= 14 && today() <= t.endDate;
  el.innerHTML = `<button type="button" class="small ${soon ? '' : 'ghost'}" data-act="save-offline"
    title="이 기기에 일정·티켓을 저장해 인터넷 없이도 봐요">📥 오프라인 저장</button>${soon ? ' <span>아직 저장 안 함</span>' : ''}`;
}

/** "📥 오프라인 저장": 이 여행을 이 기기에 저장 (이후 열 때마다 최신으로 덮어씀) */
async function saveNow() {
  setStatus('오프라인 저장 중…');
  T.fileCount = await saveOffline(T.data);
  savedNow('오프라인 저장');
  renderSavedNote();
}

// ───────── 일정 탭 ─────────
function renderPlan(root) {
  const n = dayCount();
  const wish = wishes();
  let html = `<div class="tp-days" role="tablist">
    <button type="button" class="chip tp-wish-chip ${T.wish ? 'on' : ''}" data-wish title="날을 정하지 않은 후보${canEdit() ? ' · 일정의 장소를 여기 끌어 놓으면 후보로' : ''}">💡 가고 싶은 곳 <span class="n">${wish.length || ''}</span></button>
    ${Array.from({ length: n }, (_, i) => i + 1).map(d =>
    `<button type="button" class="chip ${!T.wish && d === T.day ? 'on' : ''}" data-day="${d}" style="--dc: var(--s${(d - 1) % 8 + 1})">
      <span class="tp-dot"></span>${dayLabel(d)} <span class="n">${(T.visitedOnly ? placesOf(d).filter(p => p.visited) : placesOf(d)).length || ''}</span></button>`).join('')}</div>`;
  html += T.wish ? wishPanel(wish) : dayPanel(wish);
  root.innerHTML = html;
  T.focus = null;

  on(root, 'click', '[data-wish]', () => { T.wish = true; render(); });
  on(root, 'click', '[data-day]', el => { T.wish = false; T.day = Number(el.dataset.day); render(); });
  on(root, 'click', '[data-area]', el => { T.wishArea = el.dataset.area; render(); });
  on(root, 'click', '[data-act=wish-all]', () => { T.wishAll = !T.wishAll; render(); });
  on(root, 'click', '[data-act=add-place]', () => placeDialog(null));
  on(root, 'click', '[data-ticket]', (el, e) => { e.stopPropagation(); openViewer(el.dataset.ticket); });
  on(root, 'click', '[data-pick]', el => scheduleDialog(placeById(el.dataset.pick)));
  on(root, 'click', '[data-spend]', (el, e) => { e.stopPropagation(); placeExpenses(placeById(el.dataset.spend)); });
  on(root, 'click', '[data-act=visited-only]', () => {
    T.visitedOnly = !T.visitedOnly;
    try { localStorage.setItem('tripVisitedOnly', T.visitedOnly ? '1' : ''); } catch (e) { /* 저장소 차단 */ }
    render();
  });
  on(root, 'click', '[data-visit]', (el, e) => {
    e.stopPropagation();
    const p = placeById(el.dataset.visit);
    if (!p) return;
    const visited = !p.visited;
    send('PUT', `${api()}/places/${encodeURIComponent(p.id)}`, placeBody(p, { visited, visitedAt: visited ? new Date().toISOString() : '' })).catch(() => {});
  });
  on(root, 'click', '.tp-place, .tp-wish-row', (el, e) => {
    if (e.target.closest('a, button, select')) return;
    if (canEdit()) placeDialog(placeById(el.dataset.id));
  });
  const pick = $('.tp-pick', root);
  if (pick) pick.addEventListener('toggle', () => { T.pickOpen = pick.open; });
  if (canEdit()) bindDrag(root);
  // 휴대폰: 칩 줄은 가로 스크롤이라, 다시 그린 뒤 고른 칩이 가운데 오게 (안 하면 맨 앞으로 돌아감)
  const days = $('.tp-days', root);
  const picked = $('.chip.on', days);
  if (picked && days.scrollWidth > days.clientWidth) {
    days.scrollLeft += picked.getBoundingClientRect().left - days.getBoundingClientRect().left - (days.clientWidth - picked.offsetWidth) / 2;
  }
}

const placeById = id => T.data.places.find(p => p.id === id);
const must = p => p.must ? '<span class="tp-must" title="꼭 가기">⭐</span>' : '';

/** 일차 화면: 그날 장소 + 아래에 가고 싶은 곳(그날 도시 먼저) */
/** 간 곳만 보기: 간 곳과, 하위 중 간 곳이 있는 상위(점심 같은 칸)만 남긴다 */
const visitedTree = tree => tree.map(g => ({ p: g.p, subs: g.subs.filter(c => c.visited) })).filter(g => g.p.visited || g.subs.length);

function dayPanel(wish) {
  const tree = T.visitedOnly ? visitedTree(dayTree(T.day)) : dayTree(T.day);
  const route = routeUrl(tree.flatMap(g => [...(T.visitedOnly && !g.p.visited ? [] : [g.p]), ...g.subs]));
  const visitedCount = placesOf(T.day).filter(p => p.visited).length;
  const dayBudget = flatDay(T.day).reduce((m, p) => { Object.entries(budgetOf(p)).forEach(([c, v]) => addSum(m, c, v)); return m; }, {});
  const daySpent = T.data.expenses.filter(e => e.dayNo === T.day).reduce((m, e) => addSum(m, e.currency, e.amount), {});
  const dayCost = [Object.keys(dayBudget).length ? `예상 ${sumText(dayBudget)}${approxWon(dayBudget) ? ` (${approxWon(dayBudget)})` : ''}` : '',
    Object.keys(daySpent).length ? `씀 ${sumText(daySpent)}` : ''].filter(Boolean).join(' · ');
  let html = `<section class="panel tp-plan">
    <div class="panel-head">
      <h2>${dayLabel(T.day)}</h2>
      ${dayCost ? `<span class="muted small tp-day-cost">${dayCost}</span>` : ''}
      <span class="grow"></span>
      <button type="button" class="chip small tp-visited-chip ${T.visitedOnly ? 'on' : ''}" data-act="visited-only" title="실제로 간 곳만 보기">✓ 간 곳만${visitedCount ? ` <span class="n">${visitedCount}</span>` : ''}</button>
      ${route ? `<a class="btn small" href="${esc(route)}" target="_blank" rel="noopener" title="주소가 있는 장소만 이어서 보여 줍니다">🗺 이 날 동선 구글맵에서 보기</a>` : ''}
      ${canEdit() && !T.visitedOnly ? '<button type="button" class="small" data-act="add-place">＋ 장소</button>' : ''}
    </div>
    <div class="tp-places" data-day-list="${T.day}">`;
  if (!tree.length) html += T.visitedOnly
    ? `<div class="empty">이 날 간 곳으로 표시한 곳이 없어요.${canEdit() ? ' 장소의 "✓ 갔어요"를 눌러 표시해요.' : ''}</div>`
    : `<div class="empty">이 날 일정이 없어요.${canEdit() ? ' ＋ 장소로 추가하세요.' : ''}</div>`;
  const card = (p, i, sub) => {
    const tickets = ticketsOfPlace(p.id);
    const ctx = T.visitedOnly && !p.visited; // 간 곳만 보기에서 하위만 간 상위 칸 (자리만 보여 줌)
    return `<div class="tp-place ${sub ? 'tp-sub' : ''} ${p.visited ? 'visited' : ''} ${ctx ? 'tp-ctx' : ''} ${T.focus === p.id ? 'focus' : ''}" data-id="${esc(p.id)}" ${canEdit() && !sub && !T.visitedOnly ? 'draggable="true"' : ''}>
      ${sub ? '<span class="tp-sub-mark" aria-hidden="true">↳</span>'
        : `${canEdit() && !T.visitedOnly ? '<span class="tp-grip" title="끌어서 순서 바꾸기 · 다른 일차 칩에 놓으면 그 날로 (하위 일정도 함께)" aria-hidden="true">⠿</span>' : ''}
      <span class="tp-num" style="--c: ${PLACE_COLOR[p.category] || PLACE_COLOR.etc}">${i + 1}</span>`}
      <div class="tp-body">
        <div class="tp-name">${p.time ? `<span class="tp-time">${esc(p.time)}</span>` : ''}${must(p)}<b>${esc(p.name)}</b>
          <span class="tp-cat" style="--c: ${PLACE_COLOR[p.category] || PLACE_COLOR.etc}">${PLACE_CAT[p.category] || '기타'}</span></div>
        ${p.address ? `<div class="muted small">${esc(p.address)}</div>` : ''}
        ${p.memo ? `<div class="small tp-memo">${esc(p.memo)}</div>` : ''}
        ${costLine(p)}
        <div class="tp-links small">
          <a href="${esc(mapUrl(p))}" target="_blank" rel="noopener">구글맵</a>
          <a href="${esc(dirUrl(p))}" target="_blank" rel="noopener">길찾기</a>
          ${tickets.map(k => `<button type="button" class="tp-tk" data-ticket="${esc(k.id)}">🎫 ${esc(k.title)}</button>`).join('')}
          ${canEdit() && !T.offline ? `<button type="button" class="tp-tk" data-spend="${esc(p.id)}" title="이 일정에서 쓴 돈을 경비로">💴 경비</button>` : ''}
          ${canEdit() && !T.offline ? `<button type="button" class="tp-tk tp-visit ${p.visited ? 'on' : ''}" data-visit="${esc(p.id)}"
            title="${p.visited ? '간 곳 표시 지우기' : '실제로 간 곳으로 표시'}">${p.visited ? '✓ 갔어요' : '○ 갔어요'}</button>` : p.visited ? '<span class="tp-visit on">✓ 갔어요</span>' : ''}
          ${p.visited && p.visitedAt ? `<span class="muted small">${fmtTime(p.visitedAt)}</span>` : ''}
        </div>
      </div>
    </div>`;
  };
  tree.forEach(({ p, subs }, i) => {
    html += card(p, i, false) + subs.map(c => card(c, 0, true)).join('');
    if (i < tree.length - 1 && (p.moveMode || p.moveMinutes || p.moveMemo)) {
      html += `<div class="tp-move small muted">${MOVE[p.moveMode] || '➜'}${p.moveMinutes ? ` ${p.moveMinutes}분` : ''}${p.moveMemo ? ` · ${esc(p.moveMemo)}` : ''}</div>`;
    }
  });
  html += `</div>${canEdit() && tree.length > 1 && !T.visitedOnly ? '<div class="muted small tp-hint">⠿ 를 끌어 순서를 바꾸고, 위의 일차 칩에 놓으면 그 날로 옮겨요. 휴대폰은 장소를 눌러 일차·순서를 바꿔요.</div>' : ''}`;
  if (wish.length && !T.visitedOnly) {
    // 그날 도시의 후보를 먼저. 그 도시 후보가 없으면 전부
    const area = dayArea(T.day);
    const near = area ? wish.filter(p => p.area === area) : [];
    const shown = T.wishAll || !near.length ? wish : near;
    html += `<details class="tp-pick" ${T.pickOpen ? 'open' : ''}>
      <summary>💡 가고 싶은 곳 · ${near.length && !T.wishAll ? `${esc(area)} ${near.length}곳` : `${wish.length}곳`}</summary>
      <div class="tp-wish-list">${shown.map(p => wishRow(p, 'pick')).join('')}</div>
      ${near.length && near.length < wish.length ? `<button type="button" class="ghost small" data-act="wish-all">${T.wishAll ? `${esc(area)}만 보기` : `다른 도시도 보기 (${wish.length - near.length})`}</button>` : ''}
    </details>`;
  }
  return html + '</section>';
}

/** "💡 가고 싶은 곳" 화면: 후보 목록 + 도시 칩 + 일차 고르기 */
function wishPanel(wish) {
  const list = areas(wish);
  if (T.wishArea && !list.includes(T.wishArea)) T.wishArea = '';
  const shown = T.wishArea ? wish.filter(p => p.area === T.wishArea) : wish;
  return `<section class="panel tp-plan">
    <div class="panel-head">
      <h2>💡 가고 싶은 곳</h2>
      <span class="grow"></span>
      ${canEdit() ? '<button type="button" class="small" data-act="add-place">＋ 가고 싶은 곳</button>' : ''}
    </div>
    ${list.length > 1 ? `<div class="tp-areas">${[['', '전체', wish.length], ...list.map(a => [a, a, wish.filter(p => p.area === a).length])].map(([v, label, c]) =>
      `<button type="button" class="chip ${T.wishArea === v ? 'on' : ''}" data-area="${esc(v)}">${esc(label)} <span class="n">${c}</span></button>`).join('')}</div>` : ''}
    <div class="tp-wish-list">${shown.length ? shown.map(p => wishRow(p, 'list')).join('')
      : `<div class="empty">아직 없어요.${canEdit() ? ' 가 보고 싶은 곳을 ＋ 로 모아 두고, 그날 골라 일정에 넣어요.' : ''}</div>`}</div>
    <div class="muted small tp-hint">날을 정하지 않은 후보예요. "＋ 일정 추가" 로 일차·시간을 정해 넣거나, 이미 있는 일정의 하위로 넣어요 (예: 점심 식사 아래 식당).${canEdit() ? ' 일정의 장소를 💡 칩에 끌어 놓으면 다시 후보로 돌아와요.' : ''}</div>
  </section>`;
}

/** 후보 한 줄. pick: 일차 화면 아래, list: 가고 싶은 곳 화면 (도시도 보임). "＋ 일정 추가" → scheduleDialog */
function wishRow(p, mode) {
  const c = PLACE_COLOR[p.category] || PLACE_COLOR.etc;
  const act = canEdit() ? `<button type="button" class="small" data-pick="${esc(p.id)}">＋ 일정 추가</button>` : '';
  return `<div class="tp-wish-row" data-id="${esc(p.id)}">
    <div class="tp-body">
      <div class="tp-name">${must(p)}<b>${esc(p.name)}</b>
        <span class="tp-cat" style="--c: ${c}">${PLACE_CAT[p.category] || '기타'}</span>
        ${p.area && (mode === 'list' || T.wishAll) ? `<span class="muted small">${esc(p.area)}</span>` : ''}</div>
      ${p.memo ? `<div class="small muted tp-memo">${esc(p.memo)}</div>` : ''}
      ${costLine(p)}
      <div class="tp-links small">
        <a href="${esc(mapUrl(p))}" target="_blank" rel="noopener">구글맵</a>
        <a href="${esc(dirUrl(p))}" target="_blank" rel="noopener">길찾기</a>
      </div>
    </div>
    ${act}
  </div>`;
}

/**
 * 새로 넣는 자리(sort). 하위면 형제 사이, 아니면 그날 상위 일정 사이에서:
 * 시간이 있으면 그보다 늦은 첫 일정 앞, 없으면 끝 (마지막이 숙소면 숙소 앞, 넣는 것이 숙소면 맨 끝)
 */
function sortFor(day, time, category, parentRef, selfId) {
  const list = (parentRef ? placesOf(day).filter(c => c.parentRef === parentRef) : dayTree(day).map(g => g.p)).filter(x => x.id !== selfId);
  const at = time ? list.findIndex(x => x.time && x.time > time) : -1;
  if (at >= 0) return at > 0 ? (list[at - 1].sort + list[at].sort) / 2 : list[at].sort - 1;
  const last = list[list.length - 1];
  if (!parentRef && last && last.category === 'stay' && category !== 'stay') {
    return list.length > 1 ? (list[list.length - 2].sort + last.sort) / 2 : last.sort - 1;
  }
  return Math.max(0, ...list.map(x => x.sort)) + 1;
}

const placeBody = (p, over = {}) => ({
  dayNo: p.dayNo, sort: p.sort, time: p.time, name: p.name, category: p.category, address: p.address, memo: p.memo,
  moveMode: p.moveMode, moveMinutes: p.moveMinutes, moveMemo: p.moveMemo, placeId: p.placeId || '', lat: p.lat ?? null, lng: p.lng ?? null,
  area: p.area || '', must: !!p.must, parentRef: p.parentRef || '', budget: p.budget || null, budgetCurrency: p.budgetCurrency || '',
  visited: !!p.visited, visitedAt: p.visitedAt || '',
  version: p.version, ...over,
});
/** 장소를 day 끝으로 (day 가 null 이면 다시 가고 싶은 곳으로, 하위 일정이었으면 하위에서 빠짐) */
function schedulePlace(p, day) {
  if (!p) return;
  return send('PUT', `${api()}/places/${encodeURIComponent(p.id)}`,
    placeBody(p, { dayNo: day, parentRef: '', sort: day ? sortFor(day, p.time, p.category, '', p.id) : 0 })).catch(() => {});
}

/** 상위 일정 고르기 (하위로 넣을 수 있는 그날 일정) */
const parentOptions = (day, selfId, v) => (day ? dayTree(day).map(g => g.p).filter(x => x.id !== selfId) : [])
  .map(x => `<option value="${esc(x.id)}" ${x.id === v ? 'selected' : ''}>${x.time ? esc(x.time) + ' ' : ''}${esc(x.name)}</option>`).join('');

/** 가고 싶은 곳 → 일정: 일차·시간을 정하고 "일정에 추가" 또는 그날 일정의 "하위로 추가" */
function scheduleDialog(p) {
  if (!p) return;
  const dlg = $('#dlg');
  const day0 = !T.wish ? T.day
    : (Array.from({ length: dayCount() }, (_, i) => i + 1).find(d => p.area && dayArea(d) === p.area) || 1);
  // 하위로 넣을 때 기본 상위: 같은 분류의 일정, 그중 주소 없는 것 먼저 (식당이면 "점심 식사" 같은 자리 잡아 둔 일정)
  const guess = day => {
    const same = dayTree(day).map(g => g.p).filter(x => x.category === p.category && x.id !== p.id);
    return (same.find(x => !x.address && !located(x)) || same[0] || {}).id;
  };
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>일정 추가 · ${esc(p.name)}</h3>
    <div class="fields">
      <label class="field"><span>일차</span><select name="dayNo">${dayOptions(day0)}</select></label>
      <label class="field"><span>시간</span><input type="time" name="time" value="${esc(p.time)}"></label>
      <div class="field full"><span>넣을 곳</span>
        <div class="seg tp-where" role="radiogroup">
          <label><input type="radio" name="where" value="top" checked><span>일정에 추가</span></label>
          <label><input type="radio" name="where" value="sub"><span>하위로 추가</span></label>
        </div>
      </div>
      <label class="field full tp-parent hidden"><span>어느 일정 아래에</span><select name="parentRef"></select></label>
    </div>
    <div class="muted small">시간을 넣으면 그날 일정에서 시간 순서 자리에 들어가요.</div>
    <div class="dlg-acts">
      <span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button>
      <button type="submit">추가</button>
    </div>
  </form>`;
  const form = $('form', dlg);
  const f = form.elements;
  const sync = () => {
    const day = Number(f.dayNo.value);
    const opts = parentOptions(day, p.id, f.parentRef.value || guess(day));
    f.parentRef.innerHTML = opts;
    const sub = form.querySelector('input[value=sub]');
    sub.disabled = !opts;
    sub.parentElement.title = opts ? '' : '이 날 일정이 아직 없어요';
    if (!opts && f.where.value === 'sub') f.where.value = 'top';
    $('.tp-parent', form).classList.toggle('hidden', f.where.value !== 'sub');
  };
  f.dayNo.addEventListener('change', () => { f.parentRef.value = ''; sync(); });
  form.addEventListener('change', e => { if (e.target.name === 'where') sync(); });
  sync();
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const day = Number(f.dayNo.value);
    const parentRef = f.where.value === 'sub' ? f.parentRef.value : '';
    const time = f.time.value;
    dlg.close();
    T.day = day;
    T.wish = false;
    T.focus = p.id;
    await send('PUT', `${api()}/places/${encodeURIComponent(p.id)}`,
      placeBody(p, { dayNo: day, time, parentRef, sort: sortFor(day, time, p.category, parentRef, p.id) })).catch(() => {});
  });
  on(form, 'click', '[data-act=cancel]', () => dlg.close());
  dlg.showModal();
}

/** 장소 끌어 옮기기: 같은 날 안에서 순서, 일차 칩에 놓으면 그 날 맨 끝으로 */
function bindDrag(root) {
  let dragId = null;
  const clear = () => root.querySelectorAll('.drop-before, .drop-after, .drop-day').forEach(x => x.classList.remove('drop-before', 'drop-after', 'drop-day'));
  root.addEventListener('dragstart', e => {
    const el = e.target.closest('.tp-place');
    if (!el) return;
    dragId = el.dataset.id;
    el.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  root.addEventListener('dragend', e => { const el = e.target.closest('.tp-place'); if (el) el.classList.remove('dragging'); clear(); dragId = null; });
  root.addEventListener('dragover', e => {
    if (!dragId) return;
    const target = e.target.closest('.tp-place, [data-day], [data-wish]');
    if (!target) return;
    e.preventDefault();
    clear();
    if (target.dataset.day || 'wish' in target.dataset) target.classList.add('drop-day');
    else if (target.dataset.id !== dragId) {
      const r = target.getBoundingClientRect();
      target.classList.add(e.clientY < r.top + r.height / 2 ? 'drop-before' : 'drop-after');
    }
  });
  root.addEventListener('drop', e => {
    if (!dragId) return;
    const target = e.target.closest('.tp-place, [data-day], [data-wish]');
    if (!target) return;
    e.preventDefault();
    const before = target.classList.contains('drop-before');
    clear();
    if ('wish' in target.dataset) schedulePlace(placeById(dragId), null);
    else if (target.dataset.day) movePlace(dragId, Number(target.dataset.day), null);
    else if (target.dataset.id !== dragId) movePlace(dragId, T.day, target.dataset.id, before);
  });
}

/** 일정(상위)을 day 의 targetId 앞/뒤로 (targetId 가 없으면 맨 끝). 하위 일정은 상위를 따라간다. 화면을 먼저 바꾸고 서버에 순서를 보낸다 */
async function movePlace(id, day, targetId, before = false) {
  const tops = Array.from({ length: dayCount() }, (_, i) => dayTree(i + 1).map(g => g.p.id).filter(x => x !== id));
  const list = tops[day - 1];
  const target = placeById(targetId);
  if (target && target.parentRef && list.includes(target.parentRef)) targetId = target.parentRef; // 하위 위에 놓으면 그 상위 기준
  const at = targetId ? list.indexOf(targetId) + (before ? 0 : 1) : list.length;
  list.splice(at, 0, id);
  const subs = pid => T.data.places.filter(c => c.parentRef === pid && c.dayNo != null).sort((a, b) => a.sort - b.sort).map(c => c.id);
  const days = tops.map(ids => ids.flatMap(pid => [pid, ...subs(pid)]));
  days.forEach((ids, i) => ids.forEach((pid, j) => { const p = T.data.places.find(x => x.id === pid); p.dayNo = i + 1; p.sort = j + 1; }));
  render();
  try {
    setStatus('저장 중…');
    await request('PUT', `${api()}/places/order`, days);
    savedNow();
  } catch (err) {
    showError(err);
    await loadTrip().catch(() => {});
  }
}

const dayOptions = (v, blank) => (blank ? `<option value="">${blank}</option>` : '')
  + Array.from({ length: dayCount() }, (_, i) => i + 1).map(d => `<option value="${d}" ${Number(v) === d ? 'selected' : ''}>${dayLabel(d)}</option>`).join('');
const options = (map, v) => Object.entries(map).map(([k, label]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(label)}</option>`).join('');

function placeDialog(p) {
  const isNew = !p;
  p = p || { id: 'p' + uid(), dayNo: T.wish ? null : T.day, category: 'sight', time: '', name: '', address: '', memo: '', moveMode: '', moveMinutes: null, moveMemo: '',
    area: T.wish ? T.wishArea : dayArea(T.day), must: false };
  const dlg = $('#dlg');
  const hasSubs = T.data.places.some(c => c.parentRef === p.id);
  // ▲▼ 는 상위 일정끼리만 (하위는 상위 대화상자에서 따로 정하지 않음)
  const list = p.dayNo && !p.parentRef ? dayTree(p.dayNo).map(g => g.p) : [];
  const idx = list.findIndex(x => x.id === p.id);
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>${isNew ? (p.dayNo ? '장소 추가' : '가고 싶은 곳 추가') : '장소'}</h3>
    <div class="fields">
      <label class="field full"><span>이름 *</span><input type="text" name="name" maxlength="200" required value="${esc(p.name)}" placeholder="예: 센소지, 이치란 라멘 시부야점"></label>
      <label class="field"><span>일차</span><select name="dayNo">${dayOptions(p.dayNo, '💡 가고 싶은 곳 (날 미정)')}</select></label>
      <label class="field"><span>시간</span><input type="time" name="time" value="${esc(p.time)}"></label>
      ${hasSubs ? '' : `<label class="field full tp-parent"><span>상위 일정 (이 일정 아래에 넣기)</span><select name="parentRef"></select></label>`}
      <label class="field"><span>분류</span><select name="category">${options(PLACE_CAT, p.category)}</select></label>
      <label class="field"><span>주소 (구글맵 검색에 씀)</span><input type="text" name="address" maxlength="300" value="${esc(p.address)}"></label>
      <label class="field"><span>도시</span><input type="text" name="area" maxlength="50" list="tp-area-list" value="${esc(p.area || '')}" placeholder="예: 마드리드">
        <datalist id="tp-area-list">${areas().map(a => `<option value="${esc(a)}">`).join('')}</datalist></label>
      <label class="field check"><input type="checkbox" name="must" ${p.must ? 'checked' : ''}><span>⭐ 꼭 가기</span></label>
      <label class="field"><span>예상 금액 (계획용 · 정산에 안 들어감)</span><input type="text" name="budget" inputmode="decimal"
        value="${p.budget ? fromMinor(p.budget, p.budgetCurrency || trip().currency) : ''}" placeholder="예: 25"></label>
      <label class="field"><span>통화</span><select name="budgetCurrency">${options(CURRENCIES, p.budgetCurrency || trip().currency)}</select></label>
      <label class="field full"><span>메모</span><textarea name="memo" rows="2" maxlength="1000">${esc(p.memo)}</textarea></label>
      <label class="field"><span>다음 장소까지</span><select name="moveMode"><option value="">-</option>${options(MOVE, p.moveMode)}</select></label>
      <label class="field"><span>걸리는 시간(분)</span><input type="number" name="moveMinutes" min="0" max="1440" inputmode="numeric" value="${p.moveMinutes ?? ''}"></label>
      <label class="field full"><span>이동 메모</span><input type="text" name="moveMemo" maxlength="200" value="${esc(p.moveMemo)}" placeholder="예: 긴자선 아사쿠사역 → 시부야역"></label>
    </div>
    <div class="dlg-acts">
      ${isNew ? '' : '<button type="button" class="danger" data-act="del">삭제</button>'}
      ${!isNew && list.length > 1 ? `<button type="button" class="ghost" data-act="up" ${idx <= 0 ? 'disabled' : ''} title="위로" aria-label="위로">▲</button>
        <button type="button" class="ghost" data-act="down" ${idx >= list.length - 1 ? 'disabled' : ''} title="아래로" aria-label="아래로">▼</button>` : ''}
      <span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button>
      <button type="submit">저장</button>
    </div>
  </form>`;
  const form = $('form', dlg);
  const syncParent = () => {
    const sel = form.elements.parentRef;
    if (!sel) return;
    const day = Number(form.elements.dayNo.value);
    sel.innerHTML = '<option value="">(없음 · 그냥 일정)</option>' + parentOptions(day, p.id, sel.value || p.parentRef);
    $('.tp-parent', form).classList.toggle('hidden', !day || sel.options.length < 2);
  };
  form.elements.dayNo.addEventListener('change', syncParent);
  syncParent();
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = form.elements;
    const day = f.dayNo.value ? Number(f.dayNo.value) : null;  // 비우면 가고 싶은 곳
    const parentRef = day && f.parentRef ? f.parentRef.value : '';
    const moved = isNew || day !== p.dayNo || parentRef !== (p.parentRef || '');
    const body = placeBody(p, {
      dayNo: day, parentRef, sort: !moved ? p.sort : day ? sortFor(day, f.time.value, f.category.value, parentRef, p.id) : 0,
      time: f.time.value, name: f.name.value.trim(), category: f.category.value, address: f.address.value.trim(), memo: f.memo.value.trim(),
      moveMode: f.moveMode.value, moveMinutes: f.moveMinutes.value === '' ? null : Number(f.moveMinutes.value), moveMemo: f.moveMemo.value.trim(),
      area: f.area.value.trim(), must: f.must.checked,
      budget: toMinor(f.budget.value, f.budgetCurrency.value) || null,
      budgetCurrency: f.budgetCurrency.value === trip().currency ? '' : f.budgetCurrency.value,
    });
    if (!body.name) { f.name.focus(); return; }
    dlg.close();
    if (day) { T.day = day; T.wish = false; } else T.wish = true;
    await send('PUT', `${api()}/places/${encodeURIComponent(p.id)}`, body).catch(() => {});
  });
  on(form, 'click', '[data-act]', async el => {
    const act = el.dataset.act;
    if (act === 'cancel') dlg.close();
    if (act === 'del' && confirm(`"${p.name}" 을(를) ${p.dayNo ? '일정' : '가고 싶은 곳'}에서 지울까요?`)) {
      dlg.close();
      await send('DELETE', `${api()}/places/${encodeURIComponent(p.id)}`).catch(() => {});
    }
    if (act === 'up' || act === 'down') {
      dlg.close();
      const target = list[idx + (act === 'up' ? -1 : 1)];
      movePlace(p.id, p.dayNo, target.id, act === 'up');
    }
  });
  dlg.showModal();
  if (isNew) form.elements.name.focus();
}

// ───────── 티켓 탭 ─────────
function visibleTickets() {
  return T.data.tickets.filter(k => T.ticketCat === 'all' || k.category === T.ticketCat)
    .sort((a, b) => (a.dayNo ?? 999) - (b.dayNo ?? 999) || a.sort - b.sort || a.createdAt.localeCompare(b.createdAt));
}

function renderTickets(root) {
  const list = visibleTickets();
  const groups = new Map();
  list.forEach(k => { const g = k.dayNo || 0; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(k); });
  const thumb = k => {
    const id = k.fileIds[0];
    return `<button type="button" class="tp-ticket" data-ticket="${esc(k.id)}">
      <span class="tp-thumb"><img src="${fileUrl(id)}" alt="" loading="lazy" data-fid="${esc(id)}">
        ${k.fileIds.length > 1 ? `<span class="tp-pages">${k.fileIds.length}장</span>` : ''}</span>
      <span class="tp-ticket-body"><b>${esc(k.title)}</b>
        <span class="muted small">${TICKET_CAT[k.category] || '기타'}${k.placeRef ? ' · ' + esc(placeName(k.placeRef)) : ''}</span>
        ${k.memo ? `<span class="small tp-memo">${esc(k.memo)}</span>` : ''}</span>
    </button>`;
  };
  root.innerHTML = `<section class="panel">
    <div class="panel-head tp-wrap">
      ${['all', ...Object.keys(TICKET_CAT)].map(c => `<span class="chip ${T.ticketCat === c ? 'on' : ''}" data-cat="${c}">${c === 'all' ? '전체' : TICKET_CAT[c]}</span>`).join('')}
      <span class="grow"></span>
      ${canEdit() ? `<label class="btn small tp-upload">＋ 티켓 올리기<input type="file" accept="image/*,application/pdf" multiple hidden></label>` : ''}
    </div>
    ${list.length ? [...groups.entries()].sort((a, b) => (a[0] || 999) - (b[0] || 999)).map(([d, ks]) =>
      `<h3 class="tp-group">${d ? dayLabel(d) : '날짜 없음'}</h3><div class="tp-tickets">${ks.map(thumb).join('')}</div>`).join('')
      : `<div class="empty">${T.data.tickets.length ? '이 분류의 티켓이 없어요.' : '비행기표 · 숙소 · 입장권을 사진이나 PDF 로 올려 두면 여행 중에 바로 꺼내 볼 수 있어요.'}</div>`}
    ${canEdit() ? '<div class="muted small tp-hint">휴대폰에서는 카메라로 바로 찍거나 사진·파일에서 고를 수 있어요. 사진은 올리기 전에 알맞은 크기로 줄여요.</div>' : ''}
  </section>`;
  on(root, 'click', '[data-cat]', el => { T.ticketCat = el.dataset.cat; render(); });
  on(root, 'click', '[data-ticket]', el => openViewer(el.dataset.ticket));
  // 이미지가 아니면(PDF) 썸네일 대신 PDF 표시
  root.querySelectorAll('img[data-fid]').forEach(img => img.addEventListener('error', () => { img.replaceWith(Object.assign(document.createElement('span'), { className: 'tp-pdf', textContent: 'PDF' })); }));
  const input = $('.tp-upload input', root);
  if (input) input.addEventListener('change', () => { const files = [...input.files]; input.value = ''; if (files.length) uploadTicket(files); });
}

/**
 * 올리기 전에 사진을 줄인다: 긴 변 2000px, JPEG 0.85. 이미 작은 사진(2000px 이하·1.5MB 이하)과 PDF 는 그대로.
 * 브라우저가 못 여는 형식(데스크톱의 HEIC 등)은 원본을 보내고 서버가 거절한다.
 */
async function shrink(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  let img;
  try {
    img = await createImageBitmap(file, { imageOrientation: 'from-image' }); // 휴대폰 사진의 방향 정보대로 세운다
  } catch (e) { return file; }
  const max = 2000;
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  if (scale === 1 && file.size <= 1.5 * 1024 * 1024) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // 투명한 PNG 는 흰 바탕으로
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
  if (!blob || blob.size >= file.size) return file;
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
}

/**
 * 사진을 90° 돌려 새 파일로 올린다 (탁자에 놓고 찍어 눕혀진 티켓 등). 원래 파일은 티켓에서 빠지면 서버가 하루 뒤 정리한다.
 * @param dir 1 = 오른쪽(시계 방향), -1 = 왼쪽
 * @return 새 파일 id, 사진이 아니면(PDF) null
 */
async function rotateFile(fid, dir) {
  const res = await fetch(fileUrl(fid), { credentials: 'same-origin' }).catch(() => null);
  if (!res || !res.ok) throw new ApiError(res ? res.status : 0, '사진을 불러오지 못했어요');
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) return null;
  const img = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const canvas = document.createElement('canvas');
  canvas.width = img.height;
  canvas.height = img.width;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(dir * Math.PI / 2);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  const out = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.92));
  if (!out) throw new ApiError(0, '사진을 돌리지 못했어요');
  const [u] = await uploadFiles([new File([out], 'rotated.jpg', { type: 'image/jpeg' })]);
  return u.id;
}

/** 파일들을 올리고 id·종류를 돌려준다 */
async function uploadFiles(files) {
  const out = [];
  for (let i = 0; i < files.length; i++) {
    setStatus(`올리는 중… ${i + 1}/${files.length}`);
    const file = await shrink(files[i]);
    const fd = new FormData();
    fd.append('file', file);
    let res;
    try {
      res = await fetch(`/api/spaces/${encodeURIComponent(T.sid)}/files?kind=ticket&page=${encodeURIComponent(T.tid)}`, {
        method: 'POST', body: fd, headers: { 'X-XSRF-TOKEN': csrfToken() }, credentials: 'same-origin',
      });
    } catch (e) { throw new ApiError(0, '서버에 연결할 수 없습니다'); }
    let json = {};
    try { json = await res.json(); } catch (e) { /* 본문 없음 */ }
    if (!res.ok) throw new ApiError(res.status, `${files[i].name}: ${json.error || res.status}`);
    out.push({ id: json.file.id, mime: json.file.mime });
  }
  setStatus('');
  return out;
}

async function uploadTicket(files) {
  try {
    const up = await uploadFiles(files);
    const k = { id: 'k' + uid(), title: '', category: 'etc', memo: '', dayNo: null, placeRef: '',
      fileIds: up.map(u => u.id), sort: 0, isNew: true };
    ticketDialog(k);
  } catch (err) { showError(err); }
}

function ticketDialog(k) {
  const dlg = $('#dlg');
  // 연결할 일정: 일차를 고르면 그날 일정만, 날짜 없음이면 전부(가고 싶은 곳 포함)
  const placeOpts = (day, v) => '<option value="">(연결 안 함)</option>'
    + (day ? [day] : Array.from({ length: dayCount() }, (_, i) => i + 1)).flatMap(d =>
      flatDay(d).map(p => `<option value="${esc(p.id)}" ${p.id === v ? 'selected' : ''}>${day ? '' : d + '일차 · '}${p.parentRef ? '↳ ' : ''}${p.time ? esc(p.time) + ' ' : ''}${esc(p.name)}</option>`)).join('')
    + (day ? '' : wishes().map(p => `<option value="${esc(p.id)}" ${p.id === v ? 'selected' : ''}>💡 ${esc(p.name)}</option>`).join(''));
  const files = [...k.fileIds];
  const drawFiles = () => {
    $('.tp-files', dlg).innerHTML = files.map((id, i) => `<span class="tp-file">
      <img src="${fileUrl(id)}" alt="" data-fid="${esc(id)}">
      <button type="button" class="icon" data-rm="${i}" title="빼기" aria-label="이 장 빼기">✕</button>
      <button type="button" class="icon tp-rot l" data-rot="${i}" data-dir="-1" title="왼쪽으로 돌리기" aria-label="왼쪽으로 돌리기">↺</button>
      <button type="button" class="icon tp-rot r" data-rot="${i}" data-dir="1" title="오른쪽으로 돌리기" aria-label="오른쪽으로 돌리기">↻</button></span>`).join('')
      + `<label class="tp-file tp-file-add" title="장 추가">＋<input type="file" accept="image/*,application/pdf" multiple hidden></label>`;
    dlg.querySelectorAll('.tp-file img').forEach(img => img.addEventListener('error', () => {
      img.parentElement.querySelectorAll('.tp-rot').forEach(b => b.remove()); // PDF 는 돌리지 않음
      img.replaceWith(Object.assign(document.createElement('span'), { className: 'tp-pdf', textContent: 'PDF' }));
    }));
    $('.tp-file-add input', dlg).addEventListener('change', async e => {
      const add = [...e.target.files];
      if (!add.length) return;
      try { (await uploadFiles(add)).forEach(u => files.push(u.id)); drawFiles(); } catch (err) { showError(err); }
    });
  };
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>${k.isNew ? '티켓 저장' : '티켓'}</h3>
    <div class="tp-files"></div>
    <div class="fields">
      <label class="field full"><span>이름 *</span><input type="text" name="title" maxlength="200" required value="${esc(k.title)}" placeholder="예: 인천 → 나리타 KE703"></label>
      <label class="field"><span>분류</span><select name="category">${options(TICKET_CAT, k.category)}</select></label>
      <label class="field"><span>일차</span><select name="dayNo">${dayOptions(k.dayNo, '(날짜 없음)')}</select></label>
      <label class="field full"><span>연결할 일정</span><select name="placeRef">${placeOpts(k.dayNo, k.placeRef)}</select></label>
      <label class="field full"><span>메모 (예약번호 등)</span><textarea name="memo" rows="2" maxlength="1000">${esc(k.memo)}</textarea></label>
    </div>
    <div class="dlg-acts">
      ${k.isNew ? '' : '<button type="button" class="danger" data-act="del">삭제</button>'}
      <span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button>
      <button type="submit">저장</button>
    </div>
  </form>`;
  drawFiles();
  const form = $('form', dlg);
  form.elements.dayNo.addEventListener('change', () => {
    const f = form.elements;
    f.placeRef.innerHTML = placeOpts(f.dayNo.value ? Number(f.dayNo.value) : null, f.placeRef.value);
  });
  on(form, 'click', '[data-rm]', el => { files.splice(Number(el.dataset.rm), 1); drawFiles(); });
  on(form, 'click', '[data-rot]', async el => {
    const i = Number(el.dataset.rot);
    form.querySelectorAll('.tp-rot').forEach(b => { b.disabled = true; });
    try {
      const id = await rotateFile(files[i], Number(el.dataset.dir));
      if (id) files[i] = id;
      setStatus(k.isNew ? '돌렸어요' : '돌렸어요 — 저장을 누르면 반영돼요');
    } catch (err) { showError(err); }
    drawFiles();
  });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = form.elements;
    if (!f.title.value.trim()) { f.title.value = ''; f.title.reportValidity(); f.title.focus(); setStatus('티켓 이름을 입력해 주세요', true); return; }
    if (!files.length) { setStatus('파일이 한 장은 있어야 해요', true); return; }
    const place = T.data.places.find(p => p.id === f.placeRef.value);
    const body = { title: f.title.value.trim(), category: f.category.value, memo: f.memo.value.trim(), fileIds: files,
      dayNo: f.dayNo.value ? Number(f.dayNo.value) : (place ? place.dayNo : null), placeRef: f.placeRef.value, sort: k.sort || 0, version: k.version };
    dlg.close();
    await send('PUT', `${api()}/tickets/${encodeURIComponent(k.id)}`, body).catch(() => {});
  });
  on(form, 'click', '[data-act]', async el => {
    if (el.dataset.act === 'cancel') dlg.close(); // 새로 올린 파일은 하루 뒤 서버가 정리한다
    if (el.dataset.act === 'del' && confirm(`"${k.title}" 티켓을 지울까요? 올린 파일도 함께 지워져요.`)) {
      dlg.close();
      await send('DELETE', `${api()}/tickets/${encodeURIComponent(k.id)}`).catch(() => {});
    }
  });
  if (!dlg.open) dlg.showModal();
}

// ───────── 티켓 크게 보기 ─────────
const V = { pages: [], i: 0, bright: false, lock: null };

// 보이는 티켓(분류 필터)의 모든 장을 이어서 넘긴다. 일정 탭에서 열면 전체 티켓
const viewerPages = () => (T.tab === 'tickets' ? visibleTickets() : T.data.tickets).flatMap(k => k.fileIds.map((fid, j) => ({ k, fid, j })));

function openViewer(ticketId) {
  V.pages = viewerPages();
  V.i = Math.max(0, V.pages.findIndex(p => p.k.id === ticketId));
  const dlg = $('#viewer');
  dlg.addEventListener('close', releaseLock, { once: true });
  drawViewer();
  if (!dlg.open) dlg.showModal();
}

function drawViewer() {
  const dlg = $('#viewer');
  const p = V.pages[V.i];
  if (!p) { dlg.close(); return; }
  const { k, fid, j } = p;
  dlg.classList.toggle('bright', V.bright);
  dlg.innerHTML = `<div class="tp-v-top">
      <div class="tp-v-title"><b>${esc(k.title)}</b>${k.fileIds.length > 1 ? ` <span class="small">(${j + 1}/${k.fileIds.length})</span>` : ''}
        ${k.memo ? `<div class="small">${esc(k.memo)}</div>` : ''}</div>
      <button type="button" class="icon" data-v="close" title="닫기" aria-label="닫기">✕</button>
    </div>
    <div class="tp-v-stage">
      <button type="button" class="icon tp-v-nav" data-v="prev" ${V.i === 0 ? 'disabled' : ''} aria-label="이전">‹</button>
      <div class="tp-v-img"><img src="${fileUrl(fid)}" alt="${esc(k.title)}" draggable="false"></div>
      <button type="button" class="icon tp-v-nav" data-v="next" ${V.i >= V.pages.length - 1 ? 'disabled' : ''} aria-label="다음">›</button>
    </div>
    <div class="tp-v-acts">
      <span class="small">${V.i + 1} / ${V.pages.length}</span>
      <span class="grow"></span>
      <button type="button" class="ghost small" data-v="bright" title="QR·바코드를 찍을 때">${V.bright ? '☀️ 밝게 끄기' : '☀️ 화면 밝게'}</button>
      ${k.placeRef && placeName(k.placeRef) ? `<button type="button" class="ghost small" data-v="plan">🗓 ${esc(placeName(k.placeRef))}</button>` : ''}
      <a class="btn small" href="${fileUrl(fid)}" target="_blank" rel="noopener" download>저장·열기</a>
      ${canEdit() && !T.offline ? `<button type="button" class="ghost small tp-v-rot" data-v="rot" data-dir="-1" title="왼쪽으로 돌리기" aria-label="왼쪽으로 돌리기">↺</button>
        <button type="button" class="ghost small tp-v-rot" data-v="rot" data-dir="1" title="오른쪽으로 돌리기" aria-label="오른쪽으로 돌리기">↻</button>` : ''}
      ${canEdit() ? '<button type="button" class="ghost small" data-v="edit">✎ 수정</button>' : ''}
    </div>`;
  const img = $('.tp-v-img img', dlg);
  img.addEventListener('error', () => {
    dlg.querySelectorAll('.tp-v-rot').forEach(b => b.remove());
    img.parentElement.innerHTML = `<div class="tp-v-pdf"><span class="tp-pdf big">PDF</span>
      <a class="btn" href="${fileUrl(fid)}" target="_blank" rel="noopener">PDF 열기</a>
      <span class="small">새 탭에서 열려요. 오프라인에서도 저장해 둔 PDF 는 열 수 있어요.</span></div>`;
  });
  dlg.onclick = e => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    const v = b.dataset.v;
    if (v === 'close') dlg.close();
    if (v === 'prev' && V.i > 0) { V.i--; drawViewer(); }
    if (v === 'next' && V.i < V.pages.length - 1) { V.i++; drawViewer(); }
    if (v === 'bright') { V.bright = !V.bright; V.bright ? requestLock() : releaseLock(); drawViewer(); }
    if (v === 'plan') { dlg.close(); const pl = placeById(k.placeRef); T.tab = 'plan'; T.wish = pl.dayNo == null; if (pl.dayNo) T.day = pl.dayNo; T.focus = pl.id; render(); }
    if (v === 'edit') { dlg.close(); ticketDialog(k); }
    if (v === 'rot') rotateInViewer(Number(b.dataset.dir));
  };
  dlg.onkeydown = e => {
    if (e.key === 'ArrowLeft' && V.i > 0) { V.i--; drawViewer(); }
    if (e.key === 'ArrowRight' && V.i < V.pages.length - 1) { V.i++; drawViewer(); }
  };
  zoomable(img, dx => {
    if (dx < 0 && V.i < V.pages.length - 1) { V.i++; drawViewer(); }
    if (dx > 0 && V.i > 0) { V.i--; drawViewer(); }
  });
}

/**
 * 크게 보기 이미지 확대: 두 손가락 벌리기·두 번 탭·휠로 키우고, 키운 동안은 한 손가락으로 끌어 옮긴다.
 * 옆으로 밀어 넘기기는 원래 크기일 때 한 손가락으로만 — 확대해서 보다가 다음 장으로 넘어가지 않게.
 * (브라우저 확대 대신 직접 처리: 그쪽은 끌기와 넘기기를 구분할 수 없다)
 */
function zoomable(img, onSwipe) {
  const box = img.parentElement;
  const MAX = 5;
  let s = 1, tx = 0, ty = 0;
  const pts = new Map();
  let pinch = null, start = null, multi = false, lastTap = 0;

  const apply = () => {
    // 이미지가 화면 밖으로 다 빠져나가지 않게 옮길 수 있는 만큼만
    const mx = Math.max(0, (img.offsetWidth * s - box.clientWidth) / 2);
    const my = Math.max(0, (img.offsetHeight * s - box.clientHeight) / 2);
    tx = Math.min(mx, Math.max(-mx, tx));
    ty = Math.min(my, Math.max(-my, ty));
    img.style.transform = s === 1 ? '' : `translate(${tx}px, ${ty}px) scale(${s})`;
    box.classList.toggle('zoomed', s > 1);
  };
  // 화면의 (cx, cy) 점이 그대로 손가락·커서 아래 있도록 배율을 바꾼다
  const zoomAt = (ns, cx, cy, base = { s, tx, ty }) => {
    if (!img.isConnected) return;
    ns = Math.min(MAX, Math.max(1, ns));
    const r = box.getBoundingClientRect();
    const ox = cx - (r.left + r.width / 2), oy = cy - (r.top + r.height / 2);
    tx = ox - (ox - base.tx) * ns / base.s;
    ty = oy - (oy - base.ty) * ns / base.s;
    s = ns;
    if (s === 1) { tx = 0; ty = 0; }
    apply();
  };
  const startPinch = () => {
    const [a, b] = [...pts.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s, tx, ty };
  };

  box.addEventListener('pointerdown', e => {
    // PDF 로 바뀐 장은 확대 없이 넘기기만 (링크가 눌리도록 잡아 두지 않는다)
    if (img.isConnected) box.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, t: Date.now() }; multi = false; }
    if (pts.size === 2) { multi = true; startPinch(); }
  });
  box.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const prev = { ...p };
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size >= 2 && pinch) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(pinch.s * d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2, pinch);
      // 두 손가락을 같이 움직이면 옮기기도 같이
      tx += (p.x - prev.x) / 2; ty += (p.y - prev.y) / 2;
      pinch = { d, s, tx, ty };
      apply();
    } else if (pts.size === 1 && s > 1) {
      tx += p.x - prev.x; ty += p.y - prev.y;
      apply();
    }
  });
  const up = e => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size === 2) startPinch();
    if (pts.size === 1) pinch = null;
    if (pts.size > 0 || !start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    const moved = Math.hypot(dx, dy);
    if (s < 1.05) { s = 1; apply(); }
    if (multi || e.type === 'pointercancel') { start = null; return; }
    if (moved < 10 && Date.now() - start.t < 300) {
      // 두 번 탭: 그 자리를 2.5배로, 키운 상태면 원래대로
      if (Date.now() - lastTap < 300) { zoomAt(s > 1 ? 1 : 2.5, e.clientX, e.clientY); lastTap = 0; }
      else lastTap = Date.now();
    } else if (s === 1 && Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      onSwipe(dx);
    }
    start = null;
  };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', e => {
    if (!img.isConnected) return;
    e.preventDefault();
    zoomAt(s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY);
  }, { passive: false });
}
/** 크게 보기에서 지금 장을 돌려 티켓에 바로 저장하고, 같은 장을 다시 보여 준다 */
async function rotateInViewer(dir) {
  const { k, fid, j } = V.pages[V.i];
  $('#viewer').querySelectorAll('.tp-v-rot').forEach(b => { b.disabled = true; });
  try {
    setStatus('돌리는 중…');
    const id = await rotateFile(fid, dir);
    if (!id) return;
    await request('PUT', `${api()}/tickets/${encodeURIComponent(k.id)}`, {
      title: k.title, category: k.category, memo: k.memo, fileIds: k.fileIds.map((x, n) => (n === j ? id : x)),
      dayNo: k.dayNo, placeRef: k.placeRef, sort: k.sort, version: k.version });
    savedNow('돌림');
  } catch (err) { showError(err); }
  await loadTrip().catch(() => {});
  V.pages = viewerPages();
  V.i = Math.min(V.i, V.pages.length - 1);
  drawViewer();
}

/** "화면 밝게": 웹에서는 밝기를 바꿀 수 없어 흰 바탕으로 바꾸고 화면이 꺼지지 않게만 한다 */
async function requestLock() {
  try { if ('wakeLock' in navigator) V.lock = await navigator.wakeLock.request('screen'); } catch (e) { /* 지원 안 함 */ }
}
function releaseLock() {
  if (V.lock) { V.lock.release().catch(() => {}); V.lock = null; }
  V.bright = false;
}

// ───────── 준비물 탭 ─────────
/** 체크리스트 탭: 목록(예약할 것·준비물·쇼핑 리스트 …) 카드 → 들어가면 그 목록의 체크리스트 */
function renderChecks(root) {
  const all = T.data.checks;
  const groups = [...new Set([...CHECK_GROUPS, ...all.map(groupOf), ...T.newGroups])];
  if (T.checkGroup && !groups.includes(T.checkGroup)) T.checkGroup = null;
  if (!T.checkGroup) {
    root.innerHTML = `<section class="panel tp-checks">
      <div class="panel-head"><h2>체크리스트</h2><span class="grow"></span>
        ${canEdit() ? '<button type="button" class="small" data-act="new-group">＋ 목록 추가</button>' : ''}</div>
      <div class="tp-groups">${groups.map(g => {
        const list = all.filter(c => groupOf(c) === g);
        const done = list.filter(c => c.done).length;
        return `<button type="button" class="tp-group-card" data-group="${esc(g)}">
          <span class="tp-group-name">${GROUP_ICON[g] || '📝'} ${esc(g)}</span>
          <span class="muted small">${list.length ? `${done} / ${list.length}` : '비어 있음'}</span>
          ${list.length ? `<span class="tp-progress"><span style="width:${Math.round(done / list.length * 100)}%"></span></span>` : ''}
        </button>`;
      }).join('')}</div>
    </section>`;
    on(root, 'click', '[data-group]', el => { T.checkGroup = el.dataset.group; render(); });
    on(root, 'click', '[data-act=new-group]', () => {
      const name = (prompt('새 목록 이름 (예: 환전, 선물 살 것)') || '').trim().slice(0, 30);
      if (!name) return;
      if (!groups.includes(name)) T.newGroups.push(name);
      T.checkGroup = name;
      render();
    });
    return;
  }
  const g = T.checkGroup;
  const list = all.filter(c => groupOf(c) === g).sort((a, b) => a.sort - b.sort || a.createdAt.localeCompare(b.createdAt));
  const done = list.filter(c => c.done).length;
  const team = isTeam();
  const assignOpts = v => '<option value="">담당 없음</option>' + members().map(m => `<option value="${esc(m.id)}" ${m.id === v ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
  root.innerHTML = `<section class="panel tp-checks">
    <div class="panel-head">
      <button type="button" class="icon tp-back" data-act="groups" title="목록으로" aria-label="목록으로">←</button>
      <h2>${GROUP_ICON[g] || '📝'} ${esc(g)} ${list.length ? `<span class="muted small">${done} / ${list.length}</span>` : ''}</h2>
      <span class="grow"></span>
      ${canEdit() && !list.length && g === '준비물' ? '<button type="button" class="ghost small" data-act="defaults">기본 목록 넣기</button>' : ''}
      ${canEdit() && !CHECK_GROUPS.includes(g) ? '<button type="button" class="ghost small danger" data-act="del-group">목록 지우기</button>' : ''}
    </div>
    ${list.length ? `<div class="tp-progress"><span style="width:${Math.round(done / list.length * 100)}%"></span></div>` : ''}
    ${canEdit() ? `<form class="tp-check-add" autocomplete="off">
      <input type="text" name="title" maxlength="200" placeholder="${esc(g)}에 추가 (엔터)" aria-label="항목">
      ${team ? `<select name="assignee" aria-label="담당">${assignOpts('')}</select>` : ''}
      <button type="submit" class="small">추가</button></form>` : ''}
    <div class="tp-check-list">
      ${list.map(c => `<div class="tp-check ${c.done ? 'done' : ''}" data-id="${esc(c.id)}">
        <input type="checkbox" ${c.done ? 'checked' : ''} ${canEdit() ? '' : 'disabled'} aria-label="${esc(c.title)} 완료">
        <span class="tp-check-t">${esc(c.title)}</span>
        ${c.assigneeId ? `<span class="tag">${esc(userName(c.assigneeId))}</span>` : ''}
        ${canEdit() ? `<button type="button" class="icon" data-edit title="고치기" aria-label="고치기">✎</button>
          <button type="button" class="icon" data-del title="지우기" aria-label="지우기">✕</button>` : ''}
      </div>`).join('') || '<div class="empty">아직 없어요.</div>'}
    </div>
  </section>`;
  const byId = id => T.data.checks.find(c => c.id === id);
  const nextSort = () => Math.max(0, ...T.data.checks.map(c => c.sort)) + 1;
  const form = $('.tp-check-add', root);
  if (form) form.addEventListener('submit', async e => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;
    await send('PUT', `${api()}/checks/c${uid()}`, { title, group: g === '준비물' ? '' : g,
      assigneeId: form.elements.assignee ? form.elements.assignee.value : '', sort: nextSort() }).catch(() => {});
    const again = $('.tp-check-add input[name=title]');
    if (again) again.focus();
  });
  on(root, 'click', '[data-act=groups]', () => { T.checkGroup = null; render(); });
  on(root, 'change', '.tp-check input[type=checkbox]', async el => {
    const c = byId(el.closest('.tp-check').dataset.id);
    await send('PUT', `${api()}/checks/${encodeURIComponent(c.id)}`, { ...c, done: el.checked }).catch(() => {});
  });
  on(root, 'click', '[data-del]', async el => {
    const c = byId(el.closest('.tp-check').dataset.id);
    await send('DELETE', `${api()}/checks/${encodeURIComponent(c.id)}`).catch(() => {});
  });
  on(root, 'click', '[data-edit]', el => checkDialog(byId(el.closest('.tp-check').dataset.id), assignOpts, groups));
  on(root, 'click', '[data-act=del-group]', async () => {
    // 빈 목록은 화면에만 있으니 바로 빼고, 항목이 있으면 항목을 지운다
    T.newGroups = T.newGroups.filter(x => x !== g);
    if (!list.length) { T.checkGroup = null; render(); return; }
    if (!confirm(`"${g}" 목록과 항목 ${list.length}개를 지울까요?`)) return;
    try {
      setStatus('지우는 중…');
      for (const c of list) await request('DELETE', `${api()}/checks/${encodeURIComponent(c.id)}`);
      savedNow('지움');
    } catch (err) { showError(err); }
    T.checkGroup = null;
    await loadTrip().catch(() => {});
  });
  on(root, 'click', '[data-act=defaults]', async () => {
    let sort = nextSort();
    try {
      setStatus('저장 중…');
      for (const title of DEFAULT_CHECKS) await request('PUT', `${api()}/checks/c${uid()}`, { title, sort: sort++ });
      savedNow();
    } catch (err) { showError(err); }
    await loadTrip().catch(() => {});
  });
}

function checkDialog(c, assignOpts, groups) {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>체크리스트 항목</h3>
    <div class="fields">
      <label class="field full"><span>이름</span><input type="text" name="title" maxlength="200" required value="${esc(c.title)}"></label>
      <label class="field full"><span>목록</span><select name="group">${groups.map(g => `<option ${g === groupOf(c) ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
      ${isTeam() ? `<label class="field full"><span>담당</span><select name="assignee">${assignOpts(c.assigneeId)}</select></label>` : ''}
    </div>
    <div class="dlg-acts"><span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button><button type="submit">저장</button></div>
  </form>`;
  const form = $('form', dlg);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;
    dlg.close();
    await send('PUT', `${api()}/checks/${encodeURIComponent(c.id)}`,
      { ...c, title, group: form.elements.group.value === '준비물' ? '' : form.elements.group.value,
        assigneeId: form.elements.assignee ? form.elements.assignee.value : c.assigneeId }).catch(() => {});
  });
  on(form, 'click', '[data-act=cancel]', () => dlg.close());
  dlg.showModal();
}

// ───────── 경비 탭 ─────────
/** 경비의 원화 환율 (정산과 같은 규칙: 경비 환율 → KRW 면 1 → 여행 통화면 여행 환율) */
function rateOf(e) {
  if (e.rateToKrw > 0) return e.rateToKrw;
  if (e.currency === 'KRW') return 1;
  if (e.currency === trip().currency && trip().rateToKrw > 0) return trip().rateToKrw;
  return null;
}
const splitText = e => (e.splitWith.length ? e.splitWith.map(userName).join(', ') : '모두');

// ───────── 메모 탭 ─────────
/** 메모 글 → HTML: 링크는 새 탭, 전화번호(+34 … / 010-…)는 눌러서 걸기 */
function linkify(text) {
  return esc(text).replace(/(https?:\/\/[^\s<]+)|(\+\d[\d\s-]{6,}\d|\b0\d{1,2}-\d{3,4}-\d{4}\b)/g, (m, url, tel) => url
    ? `<a href="${url}" target="_blank" rel="noopener">${url}</a>`
    : `<a href="tel:${tel.replace(/[\s-]/g, '')}">${tel}</a>`);
}

/** 메모 탭: 비상 연락처·현지 말·여행 기록 … (오프라인 저장에도 들어감) */
function renderNotes(root) {
  const list = T.data.notes || [];
  root.innerHTML = `<section class="panel tp-notes">
    <div class="panel-head"><h2>메모</h2><span class="grow"></span>
      ${canEdit() ? '<button type="button" class="small" data-act="add">＋ 메모</button>' : ''}</div>
    ${list.length ? list.map(n => `<article class="tp-note" data-id="${esc(n.id)}">
      <div class="tp-note-head"><h3>${n.pinned ? '<span title="고정">📌</span> ' : ''}${esc(n.title)}</h3><span class="grow"></span>
        ${canEdit() ? '<button type="button" class="icon" data-edit title="고치기" aria-label="고치기">✎</button>' : ''}</div>
      ${n.body ? `<div class="tp-note-body">${linkify(n.body)}</div>` : ''}
      <div class="muted small">${esc(userName(n.updatedBy))} · ${fmtTime(n.updatedAt)}</div>
    </article>`).join('') : `<div class="empty">아직 메모가 없어요.${canEdit() ? ' 비상 연락처, 현지에서 쓸 말, 여행 기록 등을 적어 두세요.' : ''}</div>`}
  </section>`;
  on(root, 'click', '[data-act=add]', () => noteDialog(null));
  on(root, 'click', '[data-edit]', el => noteDialog(list.find(n => n.id === el.closest('.tp-note').dataset.id)));
}

function noteDialog(n) {
  const isNew = !n;
  n = n || { id: 'n' + uid(), title: '', body: '', pinned: false, sort: Math.max(0, ...(T.data.notes || []).map(x => x.sort)) + 1 };
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>${isNew ? '메모 추가' : '메모'}</h3>
    <div class="fields">
      <label class="field full"><span>제목 *</span><input type="text" name="title" maxlength="200" required value="${esc(n.title)}" placeholder="예: 비상 연락처"></label>
      <label class="field full"><span>내용</span><textarea name="body" rows="12" maxlength="20000" placeholder="링크와 전화번호(+34 …)는 눌러서 열 수 있어요">${esc(n.body)}</textarea></label>
      <label class="field check"><input type="checkbox" name="pinned" ${n.pinned ? 'checked' : ''}><span>📌 맨 위에 고정</span></label>
    </div>
    <div class="dlg-acts">
      ${isNew ? '' : '<button type="button" class="danger" data-act="del">삭제</button>'}
      <span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button>
      <button type="submit">저장</button>
    </div>
  </form>`;
  const form = $('form', dlg);
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const f = form.elements;
    if (!f.title.value.trim()) { f.title.value = ''; f.title.reportValidity(); return; }
    dlg.close();
    await send('PUT', `${api()}/notes/${encodeURIComponent(n.id)}`,
      { title: f.title.value.trim(), body: f.body.value, pinned: f.pinned.checked, sort: n.sort, version: n.version }).catch(() => {});
  });
  on(form, 'click', '[data-act]', async el => {
    if (el.dataset.act === 'cancel') dlg.close();
    if (el.dataset.act === 'del' && confirm(`"${n.title}" 메모를 지울까요?`)) {
      dlg.close();
      await send('DELETE', `${api()}/notes/${encodeURIComponent(n.id)}`).catch(() => {});
    }
  });
  dlg.showModal();
  if (isNew) form.elements.title.focus();
}

function renderExpenses(root) {
  const t = trip();
  const s = T.data.settlement;
  const list = [...T.data.expenses].sort((a, b) => (a.dayNo ?? 0) - (b.dayNo ?? 0) || a.createdAt.localeCompare(b.createdAt));
  const groups = new Map();
  list.forEach(e => { const g = e.dayNo || 0; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(e); });
  const many = members().length > 1;
  const settle = s.byCurrency.map(c => {
    const lines = c.transfers.map(x => `<div class="tp-transfer"><b>${esc(userName(x.from))}</b> → <b>${esc(userName(x.to))}</b>
      <span class="tp-amt">${money(x.amount, c.currency)}</span></div>`).join('');
    const people = Object.keys(c.paid).map(id => `<tr><td>${esc(userName(id))}</td><td class="num">${money(c.paid[id], c.currency)}</td>
      <td class="num">${money(c.share[id], c.currency)}</td></tr>`).join('');
    return `<div class="tp-settle"><h3>${esc(CURRENCIES[c.currency] || c.currency)} <span class="muted small">합계 ${money(c.total, c.currency)}</span></h3>
      ${many ? (lines || '<div class="muted small">주고받을 돈이 없어요.</div>')
        + `<table class="tp-table"><thead><tr><th>사람</th><th class="num">낸 돈</th><th class="num">내 몫</th></tr></thead><tbody>${people}</tbody></table>` : ''}</div>`;
  }).join('');
  root.innerHTML = `
  <div class="tp-exp-grid">
    <section class="panel">
      <div class="panel-head">
        <h2>쓴 돈</h2><span class="grow"></span>
        ${T.me.ledger && !T.offline && list.some(e => !e.ledgerRef) ? '<button type="button" class="ghost small" data-act="ledger">💰 하루가계부로 보내기</button>' : ''}
        ${canEdit() ? '<button type="button" class="small" data-act="add">＋ 경비</button>' : ''}
      </div>
      ${list.length ? [...groups.entries()].map(([d, es]) => `<h3 class="tp-group">${d ? dayLabel(d) : '날짜 없음'}</h3>
        ${es.map(e => `<button type="button" class="tp-exp" data-id="${esc(e.id)}">
          <span class="tp-exp-main"><b>${esc(e.title)}</b>
            <span class="muted small">${PAY[e.pay] ? PAY[e.pay] + ' · ' : ''}${EXP_CAT[e.category] || '기타'} · ${esc(userName(e.paidBy))} 냄${many ? ' · ' + esc(splitText(e)) : ''}
              ${e.ticketRef ? ' · 🎫' : ''}${e.placeRef && placeName(e.placeRef) ? ' · 📍 ' + esc(placeName(e.placeRef)) : ''}${e.ledgerRef ? ' · <span class="tp-sent">가계부에 보냄</span>' : ''}</span></span>
          <span class="tp-amt">${money(e.amount, e.currency)}${e.currency !== 'KRW' && rateOf(e) ? `<span class="muted small">≈ ${won(Math.round(e.amount / 10 ** digitsOf(e.currency) * rateOf(e)))}</span>` : ''}</span>
        </button>`).join('')}`).join('') : '<div class="empty">아직 기록한 경비가 없어요.</div>'}
    </section>
    <div class="stack">
      <section class="panel">
        <h2>합계</h2>
        <div class="tp-total">${won(s.totalKrw)}</div>
        ${(() => {
          const plan = T.data.places.filter(p => p.dayNo != null).reduce((m, p) => { Object.entries(budgetOf(p)).forEach(([c, v]) => addSum(m, c, v)); return m; }, {});
          return Object.keys(plan).length ? `<div class="small tp-plan-total">일정 예상 합계 <b>${sumText(plan)}</b>${approxWon(plan) ? ` · ${approxWon(plan)}` : ''}</div>` : '';
        })()}
        <div class="muted small">원화로 바꾼 합계${s.unconverted ? ` · 환율 없는 ${s.unconverted}건 빠짐` : ''}${t.currency !== 'KRW' ? ` · ${unitLabel(t.currency)} = ${t.rateToKrw ? won(Math.round(t.rateToKrw * (PER100.has(t.currency) ? 100 : 1) * 100) / 100) : '환율 없음'}` : ''}</div>
        ${(() => {
          // 결제 수단별 (하나라도 적었을 때만): 💵 현금 ¥12,000 · 약 108,600원
          if (!list.some(e => PAY[e.pay])) return '';
          return `<div class="tp-pay-sums">${[...Object.keys(PAY), ''].map(k => {
            const sums = list.filter(e => (PAY[e.pay] ? e.pay : '') === k).reduce((m, e) => addSum(m, e.currency, e.amount), {});
            return Object.keys(sums).length ? `<div class="small"><span>${PAY[k] || '안 정함'}</span> <b>${sumText(sums)}</b>${approxWon(sums) ? ` <span class="muted">· ${approxWon(sums)}</span>` : ''}</div>` : '';
          }).join('')}</div>`;
        })()}
      </section>
      ${s.byCurrency.length ? `<section class="panel"><h2>${many ? '정산' : '통화별'}</h2>${settle}
        ${many ? '<div class="muted small tp-hint">통화마다 따로 정산해요. 가장 적은 횟수에 가깝게 주고받도록 짝지었어요.</div>' : ''}</section>` : ''}
    </div>
  </div>`;
  on(root, 'click', '[data-act=add]', () => expenseDialog(null));
  on(root, 'click', '[data-act=ledger]', () => ledgerDialog());
  on(root, 'click', '.tp-exp', el => expenseDialog(T.data.expenses.find(e => e.id === el.dataset.id)));
}

/** 일정 카드의 "💴 경비": 이 일정에서 쓴 경비가 없으면 새로, 1건이면 그것을 고치고, 여러 건이면 고른다 (누를 때마다 새로 생기지 않게) */
function placeExpenses(place) {
  const linked = T.data.expenses.filter(e => e.placeRef === place.id);
  if (linked.length <= 1) { expenseDialog(linked[0] || null, place); return; }
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>${esc(place.name)} · 경비 ${linked.length}건</h3>
    <div>${linked.map(e => `<button type="button" class="tp-exp" data-id="${esc(e.id)}">
      <span class="tp-exp-main"><b>${esc(e.title)}</b><span class="muted small">${PAY[e.pay] ? PAY[e.pay] + ' · ' : ''}${EXP_CAT[e.category] || '기타'} · ${esc(userName(e.paidBy))} 냄</span></span>
      <span class="tp-amt">${money(e.amount, e.currency)}</span></button>`).join('')}</div>
    <div class="dlg-acts">
      <span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">닫기</button>
      <button type="button" data-act="new">＋ 새 경비</button>
    </div>
  </form>`;
  const form = $('form', dlg);
  on(form, 'click', '.tp-exp', el => expenseDialog(linked.find(e => e.id === el.dataset.id), place));
  on(form, 'click', '[data-act]', el => { if (el.dataset.act === 'cancel') dlg.close(); else expenseDialog(null, place); });
  if (!dlg.open) dlg.showModal();
}

/**
 * 경비 1건. place 를 주면(일정의 "💴 경비") 새 경비는 그 일정의 이름·일차·분류·예상 금액을 미리 채우고 연결하고,
 * 고치는 경비에는 "＋ 하나 더" 를 단다
 */
function expenseDialog(e, place) {
  const isNew = !e;
  const t = trip();
  e = e || { id: 'e' + uid(), title: place ? place.name : '', amount: place && place.budget ? place.budget : 0,
    currency: place && place.budget && place.budgetCurrency ? place.budgetCurrency : t.currency, rateToKrw: null,
    dayNo: place ? place.dayNo : T.day || null, category: place ? EXP_OF_PLACE[place.category] || 'etc' : 'food',
    paidBy: T.me.id, splitWith: [], ticketRef: '', placeRef: place ? place.id : '', pay: lastPay() };
  const ro = !canEdit();
  const dis = ro ? 'disabled' : '';
  const dlg = $('#dlg');
  const ms = members();
  const all = !e.splitWith.length;
  const ticketOpts = '<option value="">(연결 안 함)</option>' + T.data.tickets.map(k => `<option value="${esc(k.id)}" ${k.id === e.ticketRef ? 'selected' : ''}>${esc(k.title)}</option>`).join('');
  const placeOpts = Array.from({ length: dayCount() }, (_, i) => i + 1).flatMap(d => flatDay(d).map(p =>
    `<option value="${esc(p.id)}" ${p.id === e.placeRef ? 'selected' : ''}>${d}일차 · ${p.parentRef ? '↳ ' : ''}${esc(p.name)}</option>`)).join('');
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>${isNew ? '경비 추가' : '경비'} ${ro ? '<span class="badge lang">보기 전용</span>' : ''}</h3>
    <div class="fields">
      <label class="field full"><span>내용 *</span><input type="text" name="title" maxlength="200" required value="${esc(e.title)}" ${dis} placeholder="예: 저녁 라멘"></label>
      <label class="field"><span>금액 *</span><input type="text" name="amount" inputmode="decimal" required value="${e.amount ? fromMinor(e.amount, e.currency) : ''}" ${dis}></label>
      <label class="field"><span>통화</span><select name="currency" ${dis}>${options(CURRENCIES, e.currency)}</select></label>
      <label class="field"><span>일차</span><select name="dayNo" ${dis}>${dayOptions(e.dayNo, '(날짜 없음)')}</select></label>
      <label class="field"><span>분류</span><select name="category" ${dis}>${options(EXP_CAT, e.category)}</select></label>
      <div class="field full"><span>결제</span><div class="seg tp-pay" role="group">${Object.entries({ ...PAY, '': '안 정함' }).map(([k, label]) =>
        `<button type="button" data-pay="${k}" class="${(PAY[e.pay] ? e.pay : '') === k ? 'on' : ''}" ${dis}>${label}</button>`).join('')}</div></div>
      <label class="field full tp-rate"><span>환율 (비우면 여행 환율)</span>
        <span class="row"><span class="muted small" data-unit></span> = <input type="text" name="rate" inputmode="decimal" ${dis}
          value="${e.rateToKrw ? +(e.rateToKrw * (PER100.has(e.currency) ? 100 : 1)).toFixed(4) : ''}" placeholder="${t.rateToKrw && t.currency === e.currency ? +(t.rateToKrw * (PER100.has(t.currency) ? 100 : 1)).toFixed(4) : ''}"> 원</span></label>
      ${ms.length > 1 ? `<label class="field full"><span>낸 사람</span><select name="paidBy" ${dis}>${ms.map(m => `<option value="${esc(m.id)}" ${m.id === e.paidBy ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      <div class="field full"><span>나눌 사람</span><div class="row tp-split">${ms.map(m => `<label class="field check"><input type="checkbox" name="split" value="${esc(m.id)}"
        ${all || e.splitWith.includes(m.id) ? 'checked' : ''} ${dis}><span>${esc(m.name)}</span></label>`).join('')}</div></div>` : ''}
      ${T.data.tickets.length ? `<label class="field full"><span>연결할 티켓</span><select name="ticketRef" ${dis}>${ticketOpts}</select></label>` : ''}
      ${placeOpts ? `<label class="field full"><span>연결할 일정</span><select name="placeRef" ${dis}><option value="">(연결 안 함)</option>${placeOpts}</select></label>` : ''}
    </div>
    ${e.ledgerRef ? '<div class="muted small">하루가계부에 보낸 경비예요. 여기서 고쳐도 가계부 내역은 그대로예요.</div>' : ''}
    <div class="dlg-acts">
      ${isNew || ro ? '' : '<button type="button" class="danger" data-act="del">삭제</button>'}
      <span class="grow"></span>
      ${place && !isNew && !ro ? '<button type="button" class="ghost" data-act="more">＋ 하나 더</button>' : ''}
      <button type="button" class="ghost" data-act="cancel">${ro ? '닫기' : '취소'}</button>
      ${ro ? '' : '<button type="submit">저장</button>'}
    </div>
  </form>`;
  const form = $('form', dlg);
  const f = form.elements;
  const syncUnit = () => { $('[data-unit]', form).textContent = unitLabel(f.currency.value); $('.tp-rate', form).classList.toggle('hidden', f.currency.value === 'KRW'); };
  syncUnit();
  f.currency.addEventListener('change', syncUnit);
  let pay = PAY[e.pay] ? e.pay : '';
  on(form, 'click', '[data-pay]', el => { pay = el.dataset.pay; form.querySelectorAll('[data-pay]').forEach(b => b.classList.toggle('on', b === el)); });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (ro) return;
    const cur = f.currency.value;
    const amount = toMinor(f.amount.value, cur);
    if (!f.title.value.trim()) { f.title.focus(); return; }
    if (!amount) { f.amount.focus(); return; }
    const rate = parseFloat(String(f.rate.value).replace(/,/g, ''));
    const checked = f.split ? [...form.querySelectorAll('input[name=split]:checked')].map(x => x.value) : [];
    if (f.split && !checked.length) { setStatus('나눌 사람을 한 명 이상 골라 주세요', true); return; }
    const body = { title: f.title.value.trim(), amount, currency: cur, category: f.category.value, dayNo: f.dayNo.value ? Number(f.dayNo.value) : null,
      rateToKrw: cur !== 'KRW' && rate > 0 ? rate / (PER100.has(cur) ? 100 : 1) : null,
      paidBy: f.paidBy ? f.paidBy.value : e.paidBy, splitWith: checked.length === ms.length ? [] : checked,
      ticketRef: f.ticketRef ? f.ticketRef.value : e.ticketRef, placeRef: f.placeRef ? f.placeRef.value : e.placeRef || '', pay, version: e.version };
    try { localStorage.setItem('tripPay', pay); } catch (err) { /* 무시 */ }
    dlg.close();
    await send('PUT', `${api()}/expenses/${encodeURIComponent(e.id)}`, body).catch(() => {});
  });
  on(form, 'click', '[data-act]', async el => {
    if (el.dataset.act === 'cancel') dlg.close();
    if (el.dataset.act === 'more') expenseDialog(null, place);
    if (el.dataset.act === 'del' && confirm(`"${e.title}" 경비를 지울까요?`)) {
      dlg.close();
      await send('DELETE', `${api()}/expenses/${encodeURIComponent(e.id)}`).catch(() => {});
    }
  });
  if (!dlg.open) dlg.showModal();
  if (isNew) f.title.focus();
}

/** 새 경비의 결제 수단: 이 기기에서 마지막으로 고른 것 */
function lastPay() {
  try { const v = localStorage.getItem('tripPay'); return PAY[v] ? v : ''; } catch (e) { return ''; }
}

/** 경비를 하루가계부(변동지출)로 보내기: 가계부 공간, 내 몫/전체, 대분류, 보낼 경비 */
function ledgerDialog() {
  const dlg = $('#dlg');
  const books = T.spaces.filter(s => s.role !== 'viewer');
  const unsent = T.data.expenses.filter(e => !e.ledgerRef);
  let last = null;
  try { last = localStorage.getItem('ledgerSpace'); } catch (e) { /* 무시 */ }
  const book = books.find(s => s.id === last) || books.find(s => s.kind === 'personal') || books[0];
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>하루가계부로 보내기</h3>
    <div class="fields">
      <label class="field"><span>가계부</span><select name="book">${books.map(s => `<option value="${esc(s.id)}" ${s === book ? 'selected' : ''}>${s.kind === 'team' ? '👥 ' : '👤 '}${esc(s.name)}</option>`).join('')}</select></label>
      <label class="field"><span>대분류 (변동지출)</span><input type="text" name="major" maxlength="50" value="여행"></label>
      <div class="field full"><span>보낼 금액</span><div class="seg" role="group">
        <button type="button" class="on" data-share="mine">내 몫만</button><button type="button" data-share="all">전체 금액</button></div></div>
    </div>
    <div class="tp-send-list">${unsent.map(e => `<label class="field check"><input type="checkbox" name="ids" value="${esc(e.id)}" checked>
      <span>${e.dayNo ? e.dayNo + '일차 · ' : ''}${esc(e.title)} <span class="muted small">${money(e.amount, e.currency)}${rateOf(e) ? '' : ' · 환율 없음 (건너뜀)'}</span></span></label>`).join('')}</div>
    <div class="muted small">원화로 바꿔 그 일차 날짜로 기록해요. 보낸 경비는 "가계부에 보냄"으로 표시되고 다시 보내지 않아요.</div>
    <div class="dlg-acts"><span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button><button type="submit">보내기</button></div>
  </form>`;
  const form = $('form', dlg);
  let mine = true;
  on(form, 'click', '[data-share]', el => { mine = el.dataset.share === 'mine'; form.querySelectorAll('[data-share]').forEach(b => b.classList.toggle('on', b === el)); });
  on(form, 'click', '[data-act=cancel]', () => dlg.close());
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const ids = [...form.querySelectorAll('input[name=ids]:checked')].map(x => x.value);
    if (!ids.length) return;
    dlg.close();
    try {
      setStatus('보내는 중…');
      const res = await request('POST', `${api()}/expenses/to-ledger`, { ledgerSpace: form.elements.book.value, ids, mineOnly: mine, major: form.elements.major.value.trim() });
      savedNow(`가계부에 ${res.sent}건 보냄${res.skipped.length ? ` (${res.skipped.length}건 건너뜀)` : ''} ·`);
    } catch (err) {
      if (err.message === 'ledger_denied') setStatus('하루가계부 권한이 없어요', true); else showError(err);
    }
    await loadTrip().catch(() => {});
  });
  dlg.showModal();
}

// ───────── 여행 만들기·고치기 ─────────
function tripDialog(t) {
  const isNew = !t;
  const books = T.spaces.filter(s => s.role !== 'viewer');
  const start = addDays(today(), 7);
  t = t || { id: 't' + uid(), title: '', destination: '', startDate: start, endDate: addDays(start, 3), timezone: '', currency: 'KRW', rateToKrw: null, memo: '' };
  const dlg = $('#dlg');
  const per = c => (PER100.has(c) ? 100 : 1);
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>${isNew ? '새 여행' : '여행 정보'}</h3>
    <div class="fields">
      <label class="field full"><span>여행 이름 *</span><input type="text" name="title" maxlength="100" required value="${esc(t.title)}" placeholder="예: 도쿄 3박 4일"></label>
      <label class="field full"><span>여행지</span><input type="text" name="destination" maxlength="100" value="${esc(t.destination)}" placeholder="예: 일본 도쿄"></label>
      <label class="field"><span>가는 날</span><input type="date" name="startDate" required value="${t.startDate}"></label>
      <label class="field"><span>오는 날</span><input type="date" name="endDate" required value="${t.endDate}"></label>
      ${isNew ? `<label class="field full"><span>공간 (팀 공간이면 멤버와 함께 봐요)</span><select name="space">${books.map(s =>
        `<option value="${esc(s.id)}" ${s.kind === 'personal' ? 'selected' : ''}>${s.kind === 'team' ? '👥 ' : '👤 '}${esc(s.name)}</option>`).join('')}</select></label>` : ''}
      <label class="field"><span>현지 시간대</span><select name="timezone">${options(ZONES, t.timezone)}</select></label>
      <label class="field"><span>현지 통화</span><select name="currency">${options(CURRENCIES, t.currency)}</select></label>
      <label class="field full tp-rate"><span>환율 (직접 입력, 경비 원화 환산에 써요)</span>
        <span class="row"><span class="muted small" data-unit></span> = <input type="text" name="rate" inputmode="decimal"
          value="${t.rateToKrw ? +(t.rateToKrw * per(t.currency)).toFixed(4) : ''}" placeholder="예: 905"> 원</span></label>
      <label class="field full"><span>메모</span><textarea name="memo" rows="2" maxlength="1000">${esc(t.memo)}</textarea></label>
    </div>
    <div class="dlg-acts">
      ${isNew ? '' : '<button type="button" class="danger" data-act="del">여행 삭제</button>'}
      <span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button>
      <button type="submit">${isNew ? '만들기' : '저장'}</button>
    </div>
  </form>`;
  const form = $('form', dlg);
  const f = form.elements;
  const syncUnit = () => { $('[data-unit]', form).textContent = unitLabel(f.currency.value); $('.tp-rate', form).classList.toggle('hidden', f.currency.value === 'KRW'); };
  syncUnit();
  f.currency.addEventListener('change', syncUnit);
  f.startDate.addEventListener('change', () => { if (f.endDate.value < f.startDate.value) f.endDate.value = f.startDate.value; });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const body = { title: f.title.value.trim(), destination: f.destination.value.trim(), startDate: f.startDate.value, endDate: f.endDate.value,
      timezone: f.timezone.value, currency: f.currency.value, memo: f.memo.value.trim(), version: t.version };
    const rate = parseFloat(String(f.rate.value).replace(/,/g, ''));
    body.rateToKrw = body.currency !== 'KRW' && rate > 0 ? rate / per(body.currency) : null;
    if (!body.title) { f.title.focus(); return; }
    if (body.endDate < body.startDate) { f.endDate.focus(); return; }
    if (daysBetween(body.startDate, body.endDate) + 1 > 60) { setStatus('여행은 60일까지 만들 수 있어요', true); return; }
    if (!isNew) {
      const n = daysBetween(body.startDate, body.endDate) + 1;
      const over = T.data.places.filter(p => p.dayNo > n).length + T.data.expenses.filter(e => e.dayNo > n).length + T.data.tickets.filter(k => k.dayNo > n).length;
      if (over && !confirm(`여행이 ${n}일로 줄어서 ${n + 1}일차 이후 항목 ${over}개가 ${n}일차로 옮겨져요. 계속할까요?`)) return;
    }
    const sid = isNew ? f.space.value : T.sid;
    dlg.close();
    try {
      setStatus('저장 중…');
      await request('PUT', api(sid, t.id), body);
      savedNow();
      if (isNew) { open(sid, t.id); return; }
    } catch (err) { showError(err); }
    await loadTrip().catch(() => {});
  });
  on(form, 'click', '[data-act]', async el => {
    if (el.dataset.act === 'cancel') dlg.close();
    if (el.dataset.act === 'del' && confirm(`"${t.title}" 여행을 지울까요? 일정·티켓(파일 포함)·준비물·경비가 모두 지워지고 되돌릴 수 없어요.`)) {
      dlg.close();
      try {
        await request('DELETE', api());
        await clearOffline();
        savedNow('지움');
        open(null, null);
      } catch (err) { showError(err); }
    }
  });
  dlg.showModal();
  if (isNew) f.title.focus();
}

/** ⋯ : 오프라인 저장본 다시 저장·지우기 */
function moreDialog() {
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog">
    <h3>오프라인 저장</h3>
    <div class="small">저장해 둔 여행은 인터넷이 없을 때도 일정·티켓을 볼 수 있어요 (고치기는 온라인에서만). 한 번 저장하면 열 때마다 최신으로 바꿔 저장하고, 지운 티켓 파일은 이 기기에서도 지워요.</div>
    <div class="muted small">${T.savedAt ? `마지막 저장 ${fmtTime(T.savedAt)} · 티켓 파일 ${T.fileCount ?? allFileIds(T.data).length}개` : '아직 저장하지 않았어요.'}</div>
    <div class="muted small">아이폰은 홈 화면에 추가한 앱으로 쓰면 저장이 오래 남아요. 몇 주 동안 열지 않으면 iOS 가 지울 수 있으니 출발 전에 한 번 열어 두세요.</div>
    <div class="dlg-acts">
      ${T.savedAt && !T.offline ? '<button type="button" class="danger" data-act="clear">저장 해제</button>' : ''}
      <span class="grow"></span>
      ${T.offline ? '' : `<button type="button" class="ghost" data-act="save">${T.savedAt ? '지금 다시 저장' : '📥 오프라인 저장'}</button>`}
      <button type="button" data-act="close">닫기</button>
    </div>
  </form>`;
  on(dlg, 'click', '[data-act]', async el => {
    const act = el.dataset.act;
    dlg.close();
    if (act === 'clear') { await clearOffline(); setStatus('이 기기의 저장본을 지웠어요'); renderSavedNote(); }
    if (act === 'save') await saveNow();
  });
  dlg.showModal();
}

// ───────── 시작 ─────────
function bindTools() {
  try { T.visitedOnly = localStorage.getItem('tripVisitedOnly') === '1'; } catch (e) { /* 저장소 차단 */ }
  $('#btn-list').addEventListener('click', () => open(null, null));
  // 컴퓨터: '/' 를 누르면 여행 안 검색 칸으로 (입력 중일 때는 그대로)
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    const input = $('#trip-search');
    if (input) { e.preventDefault(); input.focus(); }
  });
  $('#btn-theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) { /* 저장소 차단 */ }
  });
  $('#btn-logout').addEventListener('click', async () => {
    try { await request('POST', '/api/logout'); } catch (e) { /* 이미 만료 */ }
    location.replace('/login.html');
  });
  window.addEventListener('popstate', () => {
    const q = new URLSearchParams(location.search);
    open(q.get('space'), q.get('id'), false);
  });
  // 다른 사람의 변경: 이 탭으로 돌아오면 다시 받는다 (입력 중이거나 창이 열려 있으면 건너뜀)
  document.addEventListener('visibilitychange', () => {
    const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (document.visibilityState !== 'visible' || $('#dlg').open || $('#viewer').open || typing) return;
    (T.tid ? loadTrip() : reloadList()).catch(() => {});
  });
  window.addEventListener('online', () => { if (T.offline) (T.tid ? loadTrip() : reloadList()).catch(() => {}); });
}

async function init() {
  bindTools();
  try {
    const meta = await loadMeta();
    T.me = meta.me;
    T.spaces = meta.spaces;
    T.trips = meta.trips;
  } catch (e) {
    if (e.status === 401) { location.replace('/login.html'); return; }
    if (e.status === 403) { location.replace('/board'); return; } // 승인 대기 등: 하루한판이 안내한다
    $('#main').innerHTML = '<div class="empty">서버에 연결할 수 없습니다. 잠시 후 새로고침하세요.</div>';
    return;
  }
  const q = new URLSearchParams(location.search);
  const sid = q.get('space');
  const tid = q.get('id');
  if (sid && tid && T.spaces.some(s => s.id === sid)) open(sid, tid, false);
  else { if (tid) history.replaceState(null, '', '/trip'); render(); }
}

init();
