/* Rema 업종 한 장 (12-07 대표 결재) — 보기 전용
 * 숫자는 봇이 보낸 링크의 '#d=' 뒤(zlib + base64url)에만 있다. 서버로 보내지 않고(조각은 요청에 안 실림),
 * 어디에도 연결하지 않으며(CSP connect-src 'none'), 화면에는 textContent로만 넣는다(HTML로 해석 안 함).
 * 줄: [업종, 종목 수, 3개월, 6개월, 200일선 위 %, 매출 %, 영업이익 %, 내부자 매수, 내부자 매도, 리포트 긍정, 리포트 부정]
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function str(v, n) { return typeof v === 'string' ? v.slice(0, n || 120) : ''; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function list(v, n) { return Array.isArray(v) ? v.slice(0, n) : []; }
  function pp(v, d) { v = num(v); return v === null ? '—' : (v > 0 ? '+' : '') + v.toFixed(d === undefined ? 1 : d); }
  function tone(v) { v = num(v); return v === null || v === 0 ? '' : (v > 0 ? 'up' : 'dn'); }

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
      return (p && typeof p === 'object' && p.v === 1 && p.k && typeof p.k === 'object') ? p : null;
    });
  }

  function chip(box, label, value, cls) {
    var s = el('span');
    s.appendChild(document.createTextNode(label + ' '));
    s.appendChild(el('b', cls || '', value));
    box.appendChild(s);
  }

  function renderRows(rows) {
    var box = $('rows');
    rows = list(rows, 60).filter(Array.isArray);
    if (!rows.length) { box.appendChild(el('p', 'note', '자료를 받지 못했습니다')); return; }
    rows.forEach(function (r) {
      var d = el('div', 'sc-r'), h = el('div', 'sc-h');
      h.appendChild(el('span', '', str(r[0], 20)));
      h.appendChild(el('span', 'n mono', (num(r[1]) || 0) + '종목'));
      d.appendChild(h);
      var c = el('div', 'sc-c mono');
      chip(c, '3M', pp(r[2]), tone(r[2]));
      chip(c, '6M', pp(r[3]), tone(r[3]));
      chip(c, '200일선 위', num(r[4]) === null ? '—' : num(r[4]).toFixed(0) + '%');
      if (num(r[5]) !== null || num(r[6]) !== null) {
        chip(c, '매출', pp(r[5], 0) + '%', tone(r[5]));
        chip(c, '영업이익', pp(r[6], 0) + '%', tone(r[6]));
      }
      if (num(r[7]) !== null) chip(c, '내부자', '매수 ' + num(r[7]) + (num(r[8]) !== null ? ' · 매도 ' + num(r[8]) : ''));
      if (num(r[9]) !== null && (num(r[9]) || num(r[10]))) chip(c, '리포트', '+' + num(r[9]) + ' / −' + (num(r[10]) || 0));
      d.appendChild(c);
      box.appendChild(d);
    });
  }

  function empty(msg) {
    $('main').querySelector('section').hidden = true;
    $('view-empty').hidden = false;
    if (msg) $('view-empty').querySelector('.note').textContent = msg;
  }

  var inTelegram = /[#&]tgWebAppVersion=/.test(location.hash || '');
  readPayload().then(function (p) {
    if (!p) { empty(); return; }
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* 주소창에서 숫자 지우기 */ }
    if (!inTelegram) $('outside').hidden = false;
    var k = p.k, t = str(p.t, 20);
    $('asof').textContent = t ? t.slice(5) + ' 기준' : '—';
    var ts = Date.parse(t.replace(' ', 'T') + ':00+09:00');
    if (isFinite(ts) && Date.now() - ts > 3 * 24 * 3600 * 1000) $('stale').hidden = false;
    $('title').textContent = '업종 한 장 · ' + (k.mk === 'US' ? '미국' : '국내');
    $('sub').textContent = str(k.nm, 40) + (str(k.dt, 10) ? ' · ' + str(k.dt, 10) + ' 종가' : '');
    var u = list(k.u, 3);
    $('u3').textContent = pp(u[0]) + '%';
    $('u6').textContent = pp(u[1]) + '%';
    $('ub').textContent = num(u[2]) === null ? '—' : num(u[2]).toFixed(0) + '%';
    if (str(k.hv, 160)) { $('hv').textContent = str(k.hv, 160); $('hv').hidden = false; }
    $('sd').textContent = str(k.sd, 10) ? '실적·내부자' + (k.ad === 1 ? '·리포트' : '') + '는 ' + str(k.sd, 10) + ' 기록' : '실적·내부자는 그달 첫 기록 뒤부터';
    renderRows(k.rows);
  }).catch(function () {
    empty('이 화면을 열 수 없습니다 — 텔레그램 앱을 최신으로 업데이트한 뒤 /sector 를 다시 보내 주세요.');
  });
})();
