/* Rema 매수 심사 한 장 (12-07 대표 결재) — 보기 전용
 * 숫자는 봇이 보낸 링크의 '#d=' 뒤(zlib + base64url)에만 있다. 서버로 보내지 않고(조각은 요청에 안 실림),
 * 어디에도 연결하지 않으며(CSP connect-src 'none'), 화면에는 textContent로만 넣는다(HTML로 해석 안 함).
 * 글은 봇(check_sheet.py)이 다 만들고, 이 페이지는 판정·표·목록을 그대로 그린다.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var VD = { p: '통과', c: '조건부', f: '위반', n: '확인 불가' };
  var ST = { ok: '정상', over: '초과', info: '참고' };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function str(v, n) { return typeof v === 'string' ? v.slice(0, n || 120) : ''; }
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
      return (p && typeof p === 'object' && p.v === 1 && p.k && typeof p.k === 'object') ? p : null;
    });
  }

  function renderTable(rows) {
    var box = $('tbl');
    rows = list(rows, 6).filter(Array.isArray);
    if (!rows.length) { box.appendChild(el('p', 'note', '성향·투자금이 없어 표를 만들지 못했습니다 — 봇에서 /profile')); return; }
    ['항목', '지금', '산 뒤', '한도', ''].forEach(function (h) { box.appendChild(el('span', 'h' + (h === '항목' ? '' : ' n'), h)); });
    rows.forEach(function (r) {
      var st = ST[str(r[4], 6)] ? str(r[4], 6) : 'info';
      box.appendChild(el('span', 'k', str(r[0], 24)));
      box.appendChild(el('span', 'n mono', str(r[1], 12)));
      box.appendChild(el('span', 'n mono', str(r[2], 12)));
      box.appendChild(el('span', 'n mono', str(r[3], 12)));
      box.appendChild(el('span', 's ' + st, ST[st]));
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
    if (isFinite(ts) && Date.now() - ts > 24 * 3600 * 1000) $('stale').hidden = false;
    $('title').textContent = str(k.n, 40) || '매수 심사';
    $('tk').textContent = str(k.tk, 20) + ' · ' + (k.st === 'l' ? '🪜 장투' : '⚡ 단타') +
      (str(k.px, 30) ? ' · ' + str(k.px, 30) : '') + (str(k.dt, 10) ? ' (' + str(k.dt, 10) + ' 종가)' : '');
    var vd = VD[str(k.vd, 2)] ? str(k.vd, 2) : 'n';
    $('vd').textContent = '원칙 대조 · ' + VD[vd];
    $('vd').className = 'ck-vd ' + vd;
    $('why').textContent = str(k.why, 120);
    renderTable(k.rows);
    $('fit').hidden = k.fit !== 1;
    $('noaft').hidden = !(k.st === 'l' && k.aft !== 1 && list(k.rows, 6).length);
    list(k.hab, 3).filter(Array.isArray).forEach(function (h) {
      $('hab').appendChild(el('p', 'ck-hab' + (str(h[1], 2) === 'd' ? ' d' : ''), str(h[0], 120)));
    });
    list(k.fail, 3).forEach(function (f) { $('fail').appendChild(el('li', '', str(f, 120))); });
    list(k.q, 2).forEach(function (q) { $('q').appendChild(el('p', 'ck-q', str(q, 120))); });
    var bot = p.b, cp = str(k.cp, 64);
    if (typeof bot === 'string' && /^[A-Za-z0-9_]{3,40}$/.test(bot) && /^ch_[A-Za-z0-9_]{1,60}$/.test(cp)) {
      $('go-chart').href = 'https://t.me/' + bot + '?start=' + cp;
      $('bar').hidden = false;
    }
  }).catch(function () {
    empty('이 화면을 열 수 없습니다 — 텔레그램 앱을 최신으로 업데이트한 뒤 /check 를 다시 보내 주세요.');
  });
})();
