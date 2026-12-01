'use strict';
/* 휴대폰 상단 바 ☰ 메뉴 (홈·하루한판·하루가계부 공용).
 * 상단 .tools 안에서 data-m 이 붙은 버튼은 휴대폰 폭에서 숨기고(style.css), ☰ 를 누르면 목록으로 보여 준다.
 * 목록을 누르면 원래 버튼을 대신 눌러 준다 (기능은 각 화면의 원래 버튼 코드 그대로).
 *   data-m="이름"       메뉴에 보일 이름
 *   data-m-text         이름 뒤에 버튼 글자를 붙인다 (내 계정 · 홍길동)
 *   data-m-info         누를 수 없는 안내 줄 (로그인한 이름)
 */
(function () {
  const tools = document.querySelector('.tools');
  if (!tools) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'icon menu-btn';
  btn.textContent = '☰';
  btn.title = '메뉴';
  btn.setAttribute('aria-label', '메뉴');
  tools.appendChild(btn);

  const dlg = document.createElement('dialog');
  dlg.className = 'menu-sheet';
  document.body.appendChild(dlg);
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); // 바깥을 누르면 닫기

  btn.addEventListener('click', () => {
    const items = [...tools.querySelectorAll('[data-m], [data-m-info]')].filter(el => !el.classList.contains('hidden'));
    dlg.innerHTML = '<div class="menu-list"></div>';
    const list = dlg.firstChild;
    for (const el of items) {
      if (el.hasAttribute('data-m-info')) {
        if (!el.textContent.trim()) continue;
        const info = document.createElement('div');
        info.className = 'menu-info';
        info.textContent = el.textContent;
        list.appendChild(info);
        continue;
      }
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'menu-item';
      item.textContent = el.dataset.m + (el.hasAttribute('data-m-text') && el.textContent.trim() ? ' · ' + el.textContent.trim() : '');
      item.addEventListener('click', () => { dlg.close(); el.click(); });
      list.appendChild(item);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'menu-item muted';
    close.textContent = '닫기';
    close.addEventListener('click', () => dlg.close());
    list.appendChild(close);
    dlg.showModal();
  });
})();

/* 상단 앱 전환 메뉴 (홈·하루한판·하루가계부·하루여행 공용).
 * 상단 바의 앱 이름(.brand)을 누르면 다른 앱 목록이 펼쳐진다. 하루한판처럼 상단에 앱 이름이 없으면 맨 앞에 작은 버튼을 붙인다.
 * 하루가계부는 권한이 있는 사람만 (GET /api/session 의 ledger). 같은 공간으로 가는 버튼(#btn-ledger · #btn-dashboard)이
 * 화면에 있으면 그 버튼을 대신 눌러 공간을 이어 준다.
 */
(function () {
  const bar = document.querySelector('.topbar-inner');
  if (!bar) return;
  const here = location.pathname === '/' ? 'home' : location.pathname.replace(/^\/|\/$/g, '');
  const APPS = [
    { id: 'home', icon: '🏠', name: '홈', href: '/' },
    { id: 'board', icon: '📋', name: '하루한판', href: '/board', via: '#btn-dashboard' },
    { id: 'ledger', icon: '💰', name: '하루가계부', href: '/ledger', via: '#btn-ledger', needs: 'ledger' },
    { id: 'trip', icon: '🧳', name: '하루여행', href: '/trip' },
  ];
  let ledger = here === 'ledger';
  fetch('/api/session', { credentials: 'same-origin' }).then(r => r.json()).then(s => { ledger = ledger || !!s.ledger; }).catch(() => {});

  const old = bar.querySelector(':scope > .brand');
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = old ? 'brand app-switch' : 'icon app-switch app-switch-icon';
  trigger.innerHTML = old ? old.innerHTML + ' <span class="app-caret">▾</span>' : '▦';
  trigger.title = '다른 앱으로';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  if (old) old.replaceWith(trigger); else bar.prepend(trigger);

  const menu = document.createElement('div');
  menu.className = 'app-menu hidden';
  menu.setAttribute('role', 'menu');
  document.body.appendChild(menu);

  const close = () => { menu.classList.add('hidden'); trigger.setAttribute('aria-expanded', 'false'); };
  const open = () => {
    menu.innerHTML = '';
    for (const a of APPS) {
      if (a.needs === 'ledger' && !ledger) continue;
      const item = document.createElement(a.id === here ? 'div' : 'a');
      item.className = 'app-menu-item' + (a.id === here ? ' on' : '');
      item.setAttribute('role', 'menuitem');
      item.innerHTML = `<span>${a.icon}</span><span>${a.name}</span>${a.id === here ? '<span class="app-here">지금</span>' : ''}`;
      if (a.id !== here) {
        item.href = a.href;
        const via = a.via && document.querySelector(a.via);
        if (via) item.addEventListener('click', e => { e.preventDefault(); close(); via.click(); }); // 같은 공간으로
      }
      menu.appendChild(item);
    }
    const r = trigger.getBoundingClientRect();
    menu.style.top = `${r.bottom + window.scrollY + 6}px`;
    menu.style.left = `${Math.max(8, r.left + window.scrollX)}px`;
    menu.classList.remove('hidden');
    trigger.setAttribute('aria-expanded', 'true');
  };
  trigger.addEventListener('click', e => { e.stopPropagation(); menu.classList.contains('hidden') ? open() : close(); });
  document.addEventListener('click', e => { if (!menu.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', close);
})();
