/* Rema 오늘 한 장 (12-15 대표 결재) — 보기 전용
 * 숫자는 봇이 보낸 링크의 '#d=' 뒤(zlib + base64url)에만 있다. 서버로 보내지 않고(조각은 요청에 안 실림),
 * 어디에도 연결하지 않으며(CSP connect-src 'none'), 화면에는 textContent로만 넣는다(HTML로 해석 안 함).
 * 글은 봇(today_page.py)이 다 만들고, 이 페이지는 순서대로 그린다. 버튼은 봇 대화로 돌아가는 링크뿐.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var LV = { x: ['정리', 'x'], b: ['살 때', 'b'], c: ['주의', 'c'], w: ['기다릴 때', 'w'] };
  var FIRST = 4;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function str(v, n) { return typeof v === 'string' ? v.slice(0, n || 160) : ''; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function list(v, n) { return Array.isArray(v) ? v.slice(0, n) : []; }

  function b64urlBytes(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function readPayload() {
    var m = (location.hash || '').match(/(?:^#|[#&])d=([A-Za-z0-9_-]+)/);
    var token = m ? m[1] : null;
    if (!token || token.length > 6000) return Promise.resolve(null);
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('old'));
    var stream = new Blob([b64urlBytes(token)]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Response(stream).text().then(function (t) {
      if (t.length > 100000) return null;
      var p = JSON.parse(t);
      return (p && typeof p === 'object' && p.v === 1 && p.o && typeof p.o === 'object') ? p : null;
    });
  }

  var bot = '';
  // 봇 대화로 돌아가는 링크만 만든다(봇 이름·시작 값 모양을 확인)
  function botHref(param) {
    if (!/^[A-Za-z0-9_]{3,40}$/.test(bot) || !/^(ch|td|go)_[A-Za-z0-9_-]{1,60}$/.test(param)) return null;
    return 'https://t.me/' + bot + '?start=' + param;
  }
  function anchor(a, param) {
    var h = botHref(param);
    if (h) { a.href = h; a.hidden = false; }
    return !!h;
  }

  function meta(card, c) {
    // 판단 카드 규격(12-22): 근거 등급 · 유효 · 다음 점검, 그리고 검증 수준 한 줄
    if (!c.g) return;
    card.appendChild(el('p', 'td-meta', str(c.g, 20) + ' · 유효 ' + str(c.u, 60) + ' · 다음 점검 ' + str(c.q, 40)));
    if (c.v) card.appendChild(el('p', 'td-meta', str(c.v, 120)));
  }
  function renderCards(o) {
    list(o.hd, 2).forEach(function (c) {
      if (!c || typeof c !== 'object') return;
      var card = el('div', 'card td-todo td-hold');
      card.appendChild(el('h2', '', str(c.t, 80)));
      card.appendChild(el('p', 'td-p', str(c.x, 240)));
      meta(card, c);
      $('cards').appendChild(card);
    });
    list(o.c, 3).forEach(function (c) {
      if (!c || typeof c !== 'object') return;
      var card = el('div', 'card td-todo');
      card.appendChild(el('h2', '', str(c.t, 80)));
      card.appendChild(el('p', 'td-p', str(c.x, 240)));
      if (c.f) card.appendChild(el('p', 'td-meta', str(c.f, 200)));
      meta(card, c);
      if (c.w) card.appendChild(el('p', 'td-meta', str(c.w, 120)));
      var yes = botHref(str(c.y, 64)), no = botHref(str(c.n, 64));
      if (yes && no) {
        var sw = /^td_y_w_/.test(c.y), row = el('div', 'td-two');
        var a = el('a', 'td-btn gold', sw ? '바꿨어요' : '샀어요'), b = el('a', 'td-btn', sw ? '아직 안 했어요' : '이번엔 안 살래요');
        a.href = yes; b.href = no;
        row.appendChild(a); row.appendChild(b); card.appendChild(row);
      }
      $('cards').appendChild(card);
    });
    var extra = (num(o.nc) || 0) - list(o.c, 3).length;
    if (extra > 0) { $('more').textContent = '이 밖에 ' + extra + '개가 더 있습니다. 봇에서 /cash 를 보내면 모두 보입니다.'; $('more').hidden = false; }
    var nx = list(o.nx, 2);
    if (!list(o.c, 3).length && nx.length === 2) {
      $('nx-t').textContent = str(nx[0], 60); $('nx-d').textContent = str(nx[1], 20); $('next').hidden = false;
    }
  }

  function renderMoney(m) {
    if (!m || num(m.v) === null) { $('nomoney').hidden = false; anchor($('go-hold'), 'go_holding'); return; }
    $('money').hidden = false;
    $('won').textContent = Math.round(m.v).toLocaleString('ko-KR') + '원';
    var p = num(m.p);
    $('pl').textContent = p === null ? '' : '산 값보다 ' + (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p).toFixed(1) + '%';
    var aria = [];
    list(m.sl, 3).forEach(function (r, i) {
      if (!Array.isArray(r) || num(r[1]) === null) return;
      var v = Math.max(0, Math.min(100, r[1])), seg = el('i', 'td-c' + i), lg = el('span');
      seg.style.width = v + '%'; $('bar').appendChild(seg);
      lg.appendChild(el('i', 'td-c' + i)); lg.appendChild(el('span', '', str(r[0], 20) + ' ' + v + '%'));
      $('leg').appendChild(lg); aria.push(str(r[0], 20) + ' ' + v + '퍼센트');
    });
    $('bar').setAttribute('aria-label', aria.join(', '));
  }

  function renderStocks(o) {
    var rows = list(o.w, 60).filter(Array.isArray), total = num(o.wn) || rows.length;
    $('st-h').textContent = '내 종목 ' + total + '개';
    $('st-c').textContent = str(o.wh, 60);
    if (!rows.length) { $('rows').appendChild(el('p', 'note', '아직 담은 종목이 없습니다. 봇 대화에 종목 이름을 보내면 담을 수 있어요.')); return; }
    var rest = [];
    rows.forEach(function (r, i) {
      var lv = LV[r[2]] || LV.w, h = botHref(str(r[3], 64)), a = el(h ? 'a' : 'div', 'td-row');
      if (h) a.href = h;
      a.appendChild(el('span', 'td-name', str(r[0], 20)));
      a.appendChild(el('span', 'td-why', str(r[1], 20)));
      a.appendChild(el('span', 'td-st ' + lv[1], lv[0]));
      if (i >= FIRST) { a.hidden = true; rest.push(a); }
      $('rows').appendChild(a);
    });
    function cut() {
      if (total > rows.length) { $('cut').textContent = total + '개 중 ' + rows.length + '개만 담겼습니다. 나머지는 봇에서 /plan 으로 보세요.'; $('cut').hidden = false; }
    }
    if (!rest.length) { cut(); return; }
    var b = $('all');
    b.textContent = '나머지 ' + rest.length + '개 보기'; b.hidden = false;
    b.addEventListener('click', function () { rest.forEach(function (x) { x.hidden = false; }); b.hidden = true; cut(); });
  }

  function renderRest(o) {
    var k = o.k, p = o.p;
    if (k && typeof k === 'object') {
      $('market').hidden = false;
      $('mk-h').textContent = str(k.h, 40); $('mk-x').textContent = str(k.x, 120);
      list(k.e, 2).forEach(function (e) { $('market').appendChild(el('p', 'td-meta', '🗓 ' + str(e, 80) + ' (사실 — 영향 예측 아님)')); });
      list(k.r, 3).filter(Array.isArray).forEach(function (r) {
        var d = el('div', 'td-cell'); d.appendChild(el('span', 'small', str(r[0], 16))); d.appendChild(el('b', 'mono', str(r[1], 12))); $('mk').appendChild(d);
      });
    }
    if (p && typeof p === 'object') { $('perf').hidden = false; $('pf-h').textContent = str(p.h, 40); $('pf-x').textContent = str(p.x, 200); }
    var ok = anchor($('nv-div'), 'go_dividend') && anchor($('nv-app'), 'go_app') && anchor($('nv-month'), 'go_month');
    $('nav').hidden = !ok;
  }

  function empty(msg) {
    $('page').hidden = true;
    $('view-empty').hidden = false;
    if (msg) $('view-empty').querySelector('.note').textContent = msg;
  }

  var inTelegram = /[#&]tgWebAppVersion=/.test(location.hash || '');
  readPayload().then(function (p) {
    if (!p) { empty(); return; }
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* 주소창에서 숫자 지우기 */ }
    if (!inTelegram) $('outside').hidden = false;
    bot = str(p.b, 40);
    var o = p.o, t = str(p.t, 20);
    $('asof').textContent = t ? t.slice(5) + ' 기준 · 확정된 종가' : '—';
    var ts = Date.parse(t.replace(' ', 'T') + ':00+09:00');
    if (isFinite(ts) && Date.now() - ts > 24 * 3600 * 1000) $('stale').hidden = false;
    $('title').textContent = str(o.h, 60) || '오늘 한 장';
    $('subt').textContent = str(o.s, 120);
    renderCards(o); renderMoney(o.m); renderStocks(o); renderRest(o);
  }).catch(function () {
    empty('이 화면을 열 수 없습니다 — 텔레그램 앱을 최신으로 업데이트한 뒤 /today 를 다시 보내 주세요.');
  });
})();
