'use strict';
/* 하루가계부 "계획" 화면. ledger.js 보다 먼저 불러오고, 공통 함수(L, request, esc, won …)는 ledger.js 것을 쓴다.
 * 계획은 해마다 따로: 월 예산(span month) · 1년 목표(span year) · 메모. 실제 금액은 서버가 내역에서 계산한다.
 * 내역 하나는 가장 잘 맞는 항목 하나에만 들어간다 (LedgerPlanService.match).
 * 메모 종류: todo(한 줄에 "[ ] 할 일") · table(한 줄에 한 행, 칸은 탭, 첫 줄은 제목 줄) · text(글 그대로).
 */

const PLAN_KIND = { income: '수입', saving: '저축', expense: '지출' };
const NOTE_TYPE = { todo: '할 일', table: '표', text: '글' };

/**
 * fit: 화면을 처음 열 때. 보던 해에 계획이 없으면 계획이 있는 가장 가까운 해(같으면 다음 해)를 연다.
 * 월간으로 돌아갈 때 보던 달로 되돌리려고 원래 달을 L.planBack 에 남긴다 (setMode)
 */
async function loadPlan(fit = false) {
  L.pdata = await request('GET', `${api(L.sid)}/plan?month=${L.month}`);
  const { year, years } = L.pdata;
  if (fit && years.length && !years.includes(year)) {
    const y = [...years].sort((a, b) => Math.abs(a - year) - Math.abs(b - year) || b - a)[0];
    const to = `${y}-${y > year ? '01' : '12'}`;
    L.planBack = { from: L.month, to };
    L.month = to;
    return loadPlan();
  }
  render();
}

// ───────── 화면 ─────────
function renderPlan(fresh) {
  const p = L.pdata;
  const [y, m] = p.month.split('-');
  const sum = (span, kind) => p.items.filter(i => i.span === span && i.kind === kind).reduce((a, i) => a + i.amount, 0);
  const goal = kind => sum('month', kind);
  const vs = kind => goal(kind) ? `계획 ${won(goal(kind))}` : '계획 없음';
  const left = goal('expense') - p.actual.expense;
  const yearSaving = goal('saving') * 12 + sum('year', 'saving');
  const has = p.items.length || p.notes.length;

  fresh.innerHTML = `
  <div class="ledger-head">
    ${modeSeg()}
    <button class="icon" data-act="prev" title="지난달" aria-label="지난달">◀</button>
    <h2>${y}년 ${Number(m)}월</h2>
    <button class="icon" data-act="next" title="다음 달" aria-label="다음 달">▶</button>
    <span class="muted small">${fmtDate(p.from)} ~ ${fmtDate(p.to)}</span>
    <button class="ghost small" data-act="thisMonth">이번 달</button>
    <span class="grow"></span>
    ${canEdit() ? '' : '<span class="badge lang">보기 전용</span>'}
    <button class="ghost small" data-act="settings" title="분류·설정">⚙<span class="label-text"> 분류·설정</span></button>
  </div>
  ${has ? '' : planStart(p)}
  <div class="stats ledger-stats">
    ${stat('수입', won(p.actual.income), vs('income'), 'income')}
    ${stat('저축', won(p.actual.saving), vs('saving'), 'saving')}
    ${stat('지출', won(p.actual.expense), vs('expense'))}
    ${stat(left < 0 ? '지출 초과' : '남은 예산', goal('expense') ? won(Math.abs(left)) : '-', '지출 계획 − 지출', left < 0 ? 'neg' : '')}
    ${stat(`${y}년 저축 계획`, won(yearSaving), '매달 × 12 + 1년 목표', 'saving')}
  </div>
  ${p.items.length ? `<div class="ledger-grid pl-grid">
    <section class="panel"><div class="panel-head"><h2>매달 나누기</h2><span class="grow"></span>${planSplitNote(p)}</div>${planSplit(p)}</section>
    <section class="panel"><div class="panel-head"><h2>${y}년에 모을 돈</h2><span class="grow"></span><span class="muted small">매달 × 12 + 1년 목표</span></div>${planSaving(p)}</section>
  </div>` : ''}
  <div class="ledger-grid pl-grid">
    <div class="stack">
      <section class="panel">
        <div class="panel-head"><h2>매달 예산</h2><span class="muted small">${y}년 매달 같은 금액 · 지금은 ${Number(m)}월 기록과 비교</span><span class="grow"></span>
          ${canEdit() ? '<button class="ghost small" data-new="month">＋ 항목</button>' : ''}</div>
        ${planMonth(p)}
      </section>
      <section class="panel">
        <div class="panel-head"><h2>${y}년 1년 목표</h2><span class="grow"></span>
          ${canEdit() ? '<button class="ghost small" data-new="year">＋ 목표</button>' : ''}</div>
        ${p.items.filter(i => i.span === 'year').map(i => planRow(i, i.yearSpent)).join('')
          || '<div class="empty">보너스로 넣을 연금저축처럼 1년 동안 채울 목표를 적어 두세요</div>'}
      </section>
    </div>
    <div class="stack">
      ${p.notes.map(planNote).join('')}
      ${canEdit() ? `<section class="panel"><div class="panel-head"><h2>계획 메모 추가</h2></div>
        <div class="row">${Object.entries(NOTE_TYPE).map(([k, l]) => `<button type="button" class="ghost" data-note-new="${k}">＋ ${l}</button>`).join('')}</div>
        ${p.notes.length ? '' : '<p class="muted small">할 일은 체크하며 쓰고, 표는 투자 매수표나 자산 목록에, 글은 우리집 규칙에 쓰면 좋습니다</p>'}</section>` : ''}
    </div>
  </div>`;

  on(fresh, 'click', '[data-act]', el => {
    const act = el.dataset.act;
    if (act === 'prev' || act === 'next') { L.month = addMonth(L.month, act === 'prev' ? -1 : 1); loadPlan().catch(showError); }
    if (act === 'thisMonth') { L.month = today().slice(0, 7); loadPlan().catch(showError); }
    if (act === 'settings') settingsDialog(p);
    if (act === 'copy') planCopy(Number(el.dataset.year)).catch(err => alert('복사하지 못했습니다: ' + err.message));
  });
  on(fresh, 'click', '[data-goto]', el => { L.month = el.dataset.goto; loadPlan().catch(showError); });
  on(fresh, 'click', '[data-new]', el => planItemForm(null, el.dataset.new));
  on(fresh, 'click', '.pl-row[data-id]', el => { if (canEdit()) planItemForm(p.items.find(i => i.id === el.dataset.id)); });
  on(fresh, 'click', '[data-note]', el => planNoteForm(p.notes.find(n => n.id === el.dataset.note)));
  on(fresh, 'click', '[data-note-new]', el => planNoteForm(null, el.dataset.noteNew));
  bindTodoAdd(fresh, p);
  on(fresh, 'change', '.pl-check input', el => planCheck(p.notes.find(n => n.id === el.dataset.n), Number(el.dataset.line), el.checked));
}

/** 이 해에 계획이 아직 없을 때: 다른 해 계획으로 가기·복사, 12월이면 다음 해 계획부터 만들도록 */
function planStart(p) {
  const next = p.year + 1;
  const copy = [...p.years].reverse().find(y => y < p.year);
  const go = p.years.filter(y => y !== p.year);
  if (p.month.endsWith('-12') && !go.includes(next)) go.push(next);
  if (!go.length) return '';
  return `<section class="panel pl-start"><span class="muted">${p.year}년 계획이 아직 없습니다</span><span class="grow"></span>
    ${canEdit() && copy ? `<button type="button" data-act="copy" data-year="${copy}">${copy}년 계획 복사</button>` : ''}
    ${go.map(y => `<button type="button" class="ghost" data-goto="${y}-${y > p.year ? '01' : '12'}">${y}년 계획 ${p.years.includes(y) ? '보기' : '만들기'}</button>`).join('')}
  </section>`;
}

// ───────── 원형 그래프 ─────────
/** 이름이 같은 항목(부부 각자 ISA 등)은 합친다. 큰 것 7개만 색을 주고 나머지는 "기타" */
function planSlices(rows) {
  const sums = new Map();
  rows.forEach(([name, amount]) => sums.set(name, (sums.get(name) || 0) + amount));
  const all = [...sums];
  const top = new Set([...all].sort((a, b) => b[1] - a[1]).slice(0, MAX_SLICES).map(([k]) => k));
  const out = all.filter(([k]) => top.has(k)).map(([label, amount], i) => ({ label, amount, color: `var(--s${i + 1})` }));
  const rest = all.filter(([k]) => !top.has(k));
  if (rest.length) out.push({ label: `기타 ${rest.length}개`, amount: rest.reduce((a, [, v]) => a + v, 0), color: 'var(--s-other)' });
  return out;
}
const planSum = rows => rows.reduce((a, i) => a + i.amount, 0);
const planOut = p => p.items.filter(i => i.span === 'month' && i.kind !== 'income');
const planIn = p => planSum(p.items.filter(i => i.span === 'month' && i.kind === 'income'));

/** 매달 수입 계획을 지출·저축 항목으로 나눈 모습. 남는 돈은 회색 */
function planSplit(p) {
  const rows = planSlices(planOut(p).map(i => [i.name, i.amount]));
  const used = planSum(planOut(p));
  const left = planIn(p) - used;
  if (left > 0 && used) rows.push({ label: '아직 안 정한 돈', amount: left, color: 'var(--line-strong)' });
  return used ? donut(rows, Math.max(planIn(p), used), '매달') : '<div class="empty">매달 저축·지출 항목을 추가하면 그래프가 나옵니다</div>';
}
function planSplitNote(p) {
  const over = planSum(planOut(p)) - planIn(p);
  return planIn(p) && over > 0 ? `<b class="small pl-over">수입보다 ${won(over)} 많음</b>` : '';
}
function planSaving(p) {
  const rows = p.items.filter(i => i.kind === 'saving').map(i => [i.name, i.amount * (i.span === 'month' ? 12 : 1)]);
  return rows.length ? donut(planSlices(rows), rows.reduce((a, [, v]) => a + v, 0), '1년') : '<div class="empty">저축 항목을 추가하면 그래프가 나옵니다</div>';
}

function planMonth(p) {
  const groups = Object.keys(PLAN_KIND).map(kind => {
    const rows = p.items.filter(i => i.span === 'month' && i.kind === kind);
    // 이 달에 쓴 돈 중 1년 목표로 들어간 것은 여기서 빼고, 어느 항목에도 안 맞는 것만 "계획에 없는"으로
    const extra = p.unplanned[kind];
    if (!rows.length && !extra) return '';
    const total = rows.reduce((a, i) => a + i.amount, 0);
    return `<div class="pl-group"><div class="pl-group-head"><span class="lg-kind ${kind}">${PLAN_KIND[kind]}</span>
        <span class="muted small">계획 ${won(total)}</span></div>
      ${rows.map(i => planRow(i, i.spent)).join('')}
      ${extra ? `<div class="pl-row none"><div class="rank-label"><span class="muted">계획에 없는 ${PLAN_KIND[kind]}</span><b>${won(extra)}</b></div></div>` : ''}
    </div>`;
  }).join('');
  return groups || '<div class="empty">월급 나누기, 생활비, 적금처럼 매달 정해 둔 금액을 추가하세요</div>';
}

const planCats = i => i.categories.length
  ? i.categories.map(c => c.minor ? `${c.major} › ${c.minor}` : c.major).join(', ') : `나머지 ${PLAN_KIND[i.kind]} 전부`;

function planRow(i, spent) {
  const ratio = spent / i.amount;
  const over = i.kind === 'expense' && spent > i.amount;
  const done = i.kind !== 'expense' && spent >= i.amount;
  const gap = Math.abs(i.amount - spent);
  const state = over ? `<b class="pl-over">${won(gap)} 초과</b>` : done ? '<b class="pl-done">달성</b>'
    : gap ? `${won(gap)} 남음` : '계획대로';
  const who = isTeam() && i.personId ? userName(i.personId) : '';
  return `<div class="pl-row ${canEdit() ? 'link' : ''}" data-id="${esc(i.id)}" ${canEdit() ? 'title="눌러서 수정"' : ''}>
    <span class="pl-ring ${over ? 'over' : i.kind}" style="--p:${Math.min(100, ratio * 100)}"><b>${Math.round(ratio * 100)}%</b></span>
    <div class="pl-main">
      <div class="rank-label"><span>${esc(i.name)}${who ? ` <span class="tag">${esc(who)}</span>` : ''}</span>
        <span class="pl-num"><b>${won(spent)}</b> <span class="muted">/ ${won(i.amount)}</span></span></div>
      <div class="pl-sub muted small"><span>${esc(i.memo || planCats(i))}</span><span>${state}</span></div>
    </div>
  </div>`;
}

// ───────── 메모 ─────────
function planNote(n) {
  return `<section class="panel pl-note"><div class="panel-head"><h2>${esc(n.title)}</h2><span class="grow"></span>
    ${canEdit() ? `<button class="ghost small" data-note="${esc(n.id)}">수정</button>` : ''}</div>${planBody(n)}</section>`;
}

const todoRows = body => body.split('\n').filter(x => x.trim()).map(x => ({ on: x.startsWith('[x]'), text: x.replace(/^\[[ x]\] ?/, '') }));
const todoBody = rows => rows.filter(r => r.text.trim()).map(r => `[${r.on ? 'x' : ' '}] ${r.text.trim()}`).join('\n');
/** 표: 모든 행의 칸 수를 맞춘다 */
function tableRows(body) {
  const rows = body.split('\n').map(x => x.split('\t'));
  const n = Math.max(...rows.map(r => r.length));
  return rows.map(r => [...r, ...Array(n - r.length).fill('')]);
}
/** 숫자·금액 칸은 오른쪽 맞춤 ("3,000만", "월 185만", "1억 6,120만", "50%") */
const isNum = c => /^(월 ?)?-?[\d,.]+ ?(만|억( ?[\d,]+만?)?)? ?(원|%)?$/.test(c.trim());

function planBody(n) {
  if (n.type === 'todo') {
    const rows = todoRows(n.body);
    return rows.map((r, i) => `<label class="pl-check ${r.on ? 'on' : ''}"><input type="checkbox" data-n="${esc(n.id)}" data-line="${i}" ${r.on ? 'checked' : ''} ${canEdit() ? '' : 'disabled'}><span>${esc(r.text)}</span></label>`).join('')
      + (canEdit() ? `<form class="pl-todo-add" data-n="${esc(n.id)}" autocomplete="off"><input type="text" name="text" maxlength="300" placeholder="할 일을 적고 Enter" aria-label="${esc(n.title)}에 할 일 추가"><button type="submit" class="ghost small">추가</button></form>`
        : rows.length ? '' : '<div class="empty">할 일이 없습니다</div>');
  }
  if (n.type === 'table') {
    const [head, ...rows] = tableRows(n.body);
    const right = head.map((_, k) => rows.some(r => isNum(r[k])) && rows.every(r => !r[k].trim() || r[k].trim() === '-' || isNum(r[k])));
    const tr = (r, t) => `<tr>${r.map((c, k) => `<${t} class="${right[k] ? 'n' : ''}">${esc(c)}</${t}>`).join('')}</tr>`;
    return `<div class="lg-mt-wrap"><table class="lg-table pl-table"><thead>${tr(head, 'th')}</thead><tbody>${rows.map(r => tr(r, 'td')).join('')}</tbody></table></div>`;
  }
  return n.body.trim() ? `<div class="pl-text">${esc(n.body)}</div>` : '<div class="empty">내용이 없습니다</div>';
}

const noteSave = (n, body) => planSave('PUT', `notes/${encodeURIComponent(n.id)}`,
  { year: L.pdata.year, type: n.type, title: n.title, body, sort: n.sort, version: n.version });

function planCheck(n, line, checked) {
  const rows = todoRows(n.body);
  rows[line].on = checked;
  return noteSave(n, todoBody(rows));
}

/** 할 일 카드 아래 입력칸: Enter 로 바로 추가하고 이어서 적는다 */
function bindTodoAdd(root, p) {
  on(root, 'submit', '.pl-todo-add', async (form, e) => {
    e.preventDefault();
    const text = form.elements.text.value.trim();
    if (!text) return;
    const n = p.notes.find(x => x.id === form.dataset.n);
    if (await noteSave(n, todoBody([...todoRows(n.body), { on: false, text }]))) {
      const again = document.querySelector(`.pl-todo-add[data-n="${CSS.escape(n.id)}"] input`);
      if (again) again.focus();
    }
  });
}

/** 저장·삭제 후 다시 받는다. 충돌이면 최신 내용으로 바꾸고 알린다 */
async function planSave(method, path, body) {
  let failed = null;
  try {
    setStatus('저장 중…');
    await request(method, `${api(L.sid)}/plan/${path}`, body);
    savedNow();
  } catch (err) {
    if (err.status === 400) { setStatus(''); alert('저장하지 못했습니다: ' + err.message); return false; }
    failed = err;
  }
  await loadPlan().catch(err => { failed = failed || err; });
  if (failed) showError(failed);
  return !failed || failed.status === 409;
}

/** 메모 만들기·수정. 할 일은 한 줄씩, 표는 칸마다 입력한다 */
function planNoteForm(n, type) {
  const t = n ? n.type : type;
  let todo = t === 'todo' ? [...(n ? todoRows(n.body) : []), { on: false, text: '' }] : null;
  let table = t === 'table' ? (n ? tableRows(n.body) : [['항목', '금액'], ['', ''], ['', '']]) : null;
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog" autocomplete="off" class="lg-wide">
    <h3>${NOTE_TYPE[t]} ${n ? '수정' : '추가'}</h3>
    <label class="field"><span>제목</span><input type="text" name="title" value="${esc(n ? n.title : '')}" maxlength="100" placeholder="${{ todo: '예: 1월에 할 일', table: '예: 계좌별 매수표', text: '예: 점검 규칙' }[t]}" required></label>
    <div class="pl-edit"></div>
    <div class="dlg-acts">${n ? '<button type="button" class="danger" data-act="del">삭제</button>' : ''}<span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button><button type="submit">저장</button></div>
  </form>`;
  const form = $('form', dlg);
  const f = form.elements;
  const box = $('.pl-edit', form);
  const draw = () => {
    if (todo) box.innerHTML = todo.map((r, i) => `<div class="pl-edit-row"><input type="checkbox" data-on="${i}" ${r.on ? 'checked' : ''} aria-label="했음">
        <input type="text" data-t="${i}" value="${esc(r.text)}" maxlength="300" placeholder="할 일" aria-label="할 일 ${i + 1}">
        <button type="button" class="icon" data-del="${i}" title="이 줄 빼기" aria-label="이 줄 빼기">✕</button></div>`).join('')
      + '<button type="button" class="ghost small" data-act="row">＋ 줄 추가</button>';
    else if (table) box.innerHTML = `<div class="lg-mt-wrap"><table class="pl-edit-table"><tbody>
        ${table.map((r, i) => `<tr>${r.map((c, k) => `<td><input type="text" data-r="${i}" data-c="${k}" value="${esc(c)}" maxlength="200" class="${i ? '' : 'head'}" placeholder="${i ? '' : '제목'}" aria-label="${i ? i + '번째 줄' : '제목 줄'} ${k + 1}번째 칸"></td>`).join('')}
          <td>${i ? `<button type="button" class="icon" data-del="${i}" title="이 줄 빼기" aria-label="이 줄 빼기">✕</button>` : ''}</td></tr>`).join('')}
        ${table[0].length > 1 ? `<tr>${table[0].map((_, k) => `<td class="pl-col-del"><button type="button" class="icon small" data-delc="${k}" title="이 칸(세로줄) 빼기" aria-label="${k + 1}번째 세로줄 빼기">✕</button></td>`).join('')}<td></td></tr>` : ''}
      </tbody></table></div><div class="row"><button type="button" class="ghost small" data-act="row">＋ 줄 추가</button>
        ${table[0].length < 8 ? '<button type="button" class="ghost small" data-act="col">＋ 칸 추가</button>' : ''}<span class="muted small">첫 줄은 표의 제목 줄입니다</span></div>`;
    else box.innerHTML = `<label class="field"><span>내용</span><textarea name="body" rows="12" maxlength="20000">${esc(n ? n.body : '')}</textarea></label>`;
  };
  draw();
  const addRow = () => {
    if (todo) todo.push({ on: false, text: '' }); else table.push(table[0].map(() => ''));
    draw();
    const last = todo ? $(`[data-t="${todo.length - 1}"]`, box) : $(`[data-r="${table.length - 1}"]`, box);
    last.focus();
  };
  box.addEventListener('input', e => {
    const d = e.target.dataset;
    if (d.t) todo[d.t].text = e.target.value;
    if (d.on) todo[d.on].on = e.target.checked;
    if (d.r) table[d.r][d.c] = e.target.value;
  });
  // Enter: 저장이 아니라 다음 줄로 (한글 조합 중 Enter 는 무시)
  box.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    if (e.isComposing) return;
    const d = e.target.dataset;
    const next = d.t ? $(`[data-t="${Number(d.t) + 1}"]`, box) : $(`[data-r="${Number(d.r) + 1}"][data-c="${d.c}"]`, box);
    if (next) next.focus(); else addRow();
  });
  on(form, 'click', '[data-del]', el => { (todo || table).splice(Number(el.dataset.del), 1); draw(); });
  on(form, 'click', '[data-delc]', el => {
    const k = Number(el.dataset.delc);
    if (table.some(r => r[k].trim()) && !confirm('이 세로줄의 내용을 모두 지울까요?')) return;
    table.forEach(r => r.splice(k, 1));
    draw();
  });
  on(form, 'click', '[data-act]', async el => {
    const act = el.dataset.act;
    if (act === 'cancel') dlg.close();
    if (act === 'row') addRow();
    if (act === 'col') { table.forEach(r => r.push('')); draw(); }
    if (act === 'del' && confirm(`"${n.title}" 을(를) 삭제할까요?`) && await planSave('DELETE', `notes/${encodeURIComponent(n.id)}`)) dlg.close();
  });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!f.title.value.trim()) { f.title.focus(); return; }
    const body = todo ? todoBody(todo)
      : table ? table.filter((r, i) => !i || r.some(c => c.trim())).map(r => r.map(c => c.replace(/\t/g, ' ').trim()).join('\t')).join('\n')
        : f.body.value;
    const sort = n ? n.sort : Math.max(-1, ...L.pdata.notes.map(x => x.sort)) + 1;
    if (await planSave('PUT', `notes/${n ? encodeURIComponent(n.id) : uid()}`,
      { year: L.pdata.year, type: t, title: f.title.value, body, sort, version: n ? n.version : 0 })) dlg.close();
  });
  dlg.showModal();
  f.title.focus();
}

// ───────── 항목 ─────────
function planItemForm(i, span = 'month', kind = span === 'year' ? 'saving' : 'expense') {
  const v = i || { span, kind, name: '', categories: [], personId: '', amount: 0, memo: '' };
  let cats = [...v.categories];
  const dlg = $('#dlg');
  dlg.innerHTML = `<form method="dialog" autocomplete="off">
    <h3>계획 항목 ${i ? '수정' : '추가'}</h3>
    <div class="fields">
      <label class="field"><span>이름</span><input type="text" name="name" value="${esc(v.name)}" maxlength="100" placeholder="예: 생활비" required></label>
      <label class="field"><span>금액</span><input type="text" name="amount" inputmode="numeric" value="${v.amount ? num(v.amount) : ''}" placeholder="금액" required></label>
      <label class="field"><span>기간</span><select name="span"><option value="month">매달</option><option value="year">1년</option></select></label>
      <label class="field"><span>구분</span><select name="kind">${Object.entries(PLAN_KIND).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="field full"><span>이 항목에 넣을 분류</span><select name="cat"></select></label>
      <div class="field full pl-cats"></div>
      ${isTeam() ? `<label class="field"><span>사람</span><select name="personId">${personOptions(v.personId).replace('>공동<', '>모두<')}</select></label>` : ''}
      <label class="field ${isTeam() ? '' : 'full'}"><span>설명 (선택)</span><input type="text" name="memo" value="${esc(v.memo)}" maxlength="300"></label>
    </div>
    <div class="dlg-acts">${i ? '<button type="button" class="danger" data-act="del">삭제</button>' : ''}<span class="grow"></span>
      <button type="button" class="ghost" data-act="cancel">취소</button>
      ${i ? '' : '<button type="button" class="ghost" data-act="more">저장하고 하나 더</button>'}<button type="submit">저장</button></div>
  </form>`;
  const form = $('form', dlg);
  const f = form.elements;
  f.span.value = v.span;
  f.kind.value = v.kind;
  const draw = () => {
    f.cat.innerHTML = '<option value="">＋ 분류 고르기…</option>' + L.pdata.categories[f.kind.value].map((c, a) =>
      `<option value="${a}">${esc(c.major)} 전체</option>` + c.minors.map((x, b) => `<option value="${a}.${b}">　${esc(c.major)} › ${esc(x)}</option>`).join('') + `<option value="${a}.new">　＋ ${esc(c.major)}에 새 소분류…</option>`).join('')
      + '<option value="new">＋ 새 대분류…</option>';
    $('.pl-cats', form).innerHTML = cats.length
      ? `<div class="row">${cats.map((c, k) => `<button type="button" class="chip" data-cat="${k}" title="빼기">${esc(c.minor ? `${c.major} › ${c.minor}` : c.major)} ✕</button>`).join('')}</div>`
      : `<span>고르지 않으면 다른 항목에 안 들어간 나머지 ${PLAN_KIND[f.kind.value]} 전부</span>`;
  };
  draw();
  f.kind.addEventListener('change', () => { cats = []; draw(); });
  f.cat.addEventListener('change', async () => {
    const v2 = f.cat.value;
    if (!v2) return;
    const k = f.kind.value;
    const [a, b] = v2.split('.');
    let major = a === 'new' ? '' : L.pdata.categories[k][a].major;
    let minor = b === undefined || b === 'new' ? '' : L.pdata.categories[k][a].minors[b];
    // 새 분류를 저장하는 동안 항목이 분류 없이 저장되지 않게 버튼을 잠근다
    const buttons = [...form.querySelectorAll('button[type=submit], [data-act=more]')];
    buttons.forEach(x => { x.disabled = true; });
    try {
      if (a === 'new') major = await askCategory(k, null, L.pdata);
      if (b === 'new') minor = await askCategory(k, major, L.pdata);
    } finally { buttons.forEach(x => { x.disabled = false; }); }
    if (major && minor !== null && !cats.some(x => x.major === major && x.minor === minor)) cats.push({ major, minor });
    draw();
  });
  on(form, 'click', '[data-cat]', el => { cats.splice(Number(el.dataset.cat), 1); draw(); });
  f.amount.addEventListener('input', () => { const n = digits(f.amount.value); f.amount.value = n ? num(n) : ''; });
  on(form, 'click', '[data-act=cancel]', () => dlg.close());
  on(form, 'click', '[data-act=del]', async () => {
    if (confirm(`"${i.name}" 계획을 삭제할까요? 적은 내역은 그대로 남습니다.`)
      && await planSave('DELETE', `items/${encodeURIComponent(i.id)}`)) dlg.close();
  });
  let more = false; // Enter 는 저장만, "하나 더" 버튼은 저장 후 빈 창
  on(form, 'click', '[data-act=more]', () => { more = true; form.requestSubmit(); more = false; });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const again = more;
    const amount = Number(digits(f.amount.value));
    if (!f.name.value.trim()) { f.name.focus(); return; }
    if (!amount) { f.amount.focus(); return; }
    const sort = i ? i.sort : Math.max(-1, ...L.pdata.items.map(x => x.sort)) + 1;
    if (await planSave('PUT', `items/${i ? encodeURIComponent(i.id) : uid()}`, { year: L.pdata.year, span: f.span.value,
      kind: f.kind.value, name: f.name.value, amount, categories: cats, personId: f.personId ? f.personId.value : '',
      memo: f.memo.value, sort, version: i ? i.version : 0 })) {
      const next = [f.span.value, f.kind.value];
      dlg.close();
      if (again) planItemForm(null, ...next);
    }
  });
  dlg.showModal();
  f.name.focus();
}

/** 다른 해 계획을 지금 보는 해로 복사 (할 일은 안 한 상태로) */
async function planCopy(from) {
  await request('POST', `${api(L.sid)}/plan/copy`, { from, to: L.pdata.year });
  savedNow();
  await loadPlan();
}
