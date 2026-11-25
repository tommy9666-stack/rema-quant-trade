/* Rema 종목 카드 미니 앱 (11-25 대표 결재) — 보기 전용
 * 숫자는 봇이 보낸 링크의 '#d=' 뒤(zlib + base64url)에만 있다. 서버로 보내지 않고(조각은 요청에 안 실림),
 * 어디에도 연결하지 않으며(CSP connect-src 'none'), 화면에는 textContent로만 넣는다(HTML로 해석 안 함).
 * 글은 봇(card_app.py)이 다 만들고, 이 페이지는 [이름, 값, 색] 줄과 매수점 칸·그림만 그린다. 종합 점수 없음.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var SVG = 'http://www.w3.org/2000/svg';
  var LV = { x: ['🔴', '정리'], c: ['🟠', '주의'], b: ['🟢', '살 때'], w: ['⚪', '기다릴 때'] };
  var KIND = { z: '진입 구간', d: '1차 지지', f: '바닥 후보', t: '목표', x: '무효·손절', b: '🔔 장투 규칙 다음 구간' };
  var COLOR = { z: '#0F6E5A', d: '#2962FF', f: '#6B7280', t: '#2962FF', x: '#C0392B', b: '#7A5A12' };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function str(v, n) { return typeof v === 'string' ? v.slice(0, n || 120) : ''; }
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
      return (p && typeof p === 'object' && p.v === 1 && p.k && typeof p.k === 'object') ? p : null;
    });
  }

  // ── 그림: 6개월 종가 + 매수점 가격대 ──
  function svgEl(tag, attrs) {
    var e = document.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, String(attrs[k])); });
    return e;
  }
  function renderChart(ch) {
    var box = $('chart');
    if (!ch || typeof ch !== 'object') { box.hidden = true; return; }
    var s = num(ch.s) || 1;
    var c = list(ch.c, 200).map(function (v) { return (num(v) || 0) / s; }).filter(function (v) { return v > 0; });
    if (c.length < 2) { box.hidden = true; return; }
    var last = c[c.length - 1];
    var lv = list(ch.lv, 12).filter(Array.isArray).map(function (r) {
      return { k: str(r[0], 2), lo: (num(r[1]) || 0) / s, hi: (num(r[2]) || 0) / s };
    }).filter(function (x) { return COLOR[x.k] && x.lo > 0 && x.lo > last * 0.7 && x.hi < last * 1.3; });
    var all = c.concat(lv.map(function (x) { return x.lo; }), lv.map(function (x) { return x.hi; }));
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.06 || last * 0.02;
    lo -= pad; hi += pad;
    var W = 340, H = 180, y = function (v) { return 6 + (hi - v) / (hi - lo) * (H - 12); };
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    lv.forEach(function (x) {
      if (x.k === 'z') {
        svg.appendChild(svgEl('rect', { x: 0, y: y(x.hi), width: W, height: Math.max(3, y(x.lo) - y(x.hi)), fill: COLOR.z, 'fill-opacity': 0.16 }));
      } else {
        svg.appendChild(svgEl('line', { x1: 0, x2: W, y1: y(x.lo), y2: y(x.lo), stroke: COLOR[x.k], 'stroke-width': x.k === 'x' ? 1.4 : 1.1,
          'stroke-dasharray': x.k === 'b' ? '2 3' : x.k === 'f' ? '6 3' : '4 3' }));
      }
    });
    var pts = c.map(function (v, i) { return (i * (W - 6) / (c.length - 1)).toFixed(1) + ',' + y(v).toFixed(1); }).join(' ');
    svg.appendChild(svgEl('polyline', { points: pts, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }));
    svg.appendChild(svgEl('circle', { cx: W - 6, cy: y(last).toFixed(1), r: 3.5, fill: 'currentColor' }));
    box.appendChild(svg);
    var seen = {};
    lv.forEach(function (x) {
      if (seen[x.k]) return; seen[x.k] = true;
      var s1 = el('span'), sw = el('i', 'kc-sw k-' + x.k); sw.setAttribute('aria-hidden', 'true');
      s1.appendChild(sw); s1.appendChild(document.createTextNode(KIND[x.k])); $('legend').appendChild(s1);
    });
    box.setAttribute('aria-label', '6개월 일봉 가격선과 ' + Object.keys(seen).map(function (k) { return KIND[k]; }).join(', '));
  }

  function renderBuy(buy, st) {
    var box = $('buy'), rows = list(buy, 6).filter(Array.isArray);
    if (!rows.length) {
      box.appendChild(el('p', 'note', '차트 계산을 못 했거나 현재가 가까이에 겹치는 지지가 없습니다 — 봇에서 /chart 종목 으로 자세히'));
    }
    rows.forEach(function (b) {
      var k = COLOR[str(b[0], 2)] ? str(b[0], 2) : 'd';
      var d = el('div', 'kc-b k-' + k), top = el('div', 'row base');
      top.appendChild(el('b', 'kc-bt', str(b[1], 40)));
      top.appendChild(el('span', 'mono kc-bv', str(b[2], 60)));
      d.appendChild(top);
      if (str(b[3])) d.appendChild(el('span', 'kc-bs', str(b[3])));
      if (str(b[4])) d.appendChild(el('span', 'kc-bw', str(b[4])));
      box.appendChild(d);
    });
    $('bst').textContent = str(st, 160);
    $('bst').hidden = !str(st);
  }

  function renderRows(id, rows) {
    var box = $(id);
    rows = list(rows, 10).filter(Array.isArray);
    if (!rows.length) { box.appendChild(el('p', 'note', '자료를 받지 못했습니다')); return; }
    rows.forEach(function (r) {
      var d = el('div', 'kc-r');
      d.appendChild(el('span', 'k', str(r[0], 70)));
      var tone = ({ u: 'up', d: 'dn', m: 'mu' })[str(r[2], 2)] || '';
      d.appendChild(el('span', 'v mono ' + tone, str(r[1], 70)));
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
    if (isFinite(ts) && Date.now() - ts > 24 * 3600 * 1000) $('stale').hidden = false;
    $('title').textContent = str(k.n, 40) || '종목 카드';
    $('tk').textContent = str(k.tk, 20) + ' · ' + (k.st === 'l' ? '🪜 장투' : '⚡ 단타') + (str(k.dt, 10) ? ' · ' + str(k.dt, 10) + ' 종가' : '');
    $('px').textContent = str(k.px, 30) || '—';
    $('psub').textContent = str(k.sub, 60);
    if (Array.isArray(k.sig) || str(k.rule)) {
      var lv = Array.isArray(k.sig) && LV[str(k.sig[0], 2)] ? str(k.sig[0], 2) : null;
      $('sig-t').textContent = lv ? LV[lv][0] + ' 규칙 신호판 · ' + str(k.sig[1], 120) : '';
      $('rule').textContent = str(k.rule, 100);
      $('sig').hidden = false;
    }
    renderChart(k.ch);
    renderBuy(k.buy, k.bst);
    renderRows('mac', k.mac); renderRows('qnt', k.qnt); renderRows('fin', k.fin); renderRows('etc', k.etc);
    var bot = p.b, cp = str(k.cp, 64);
    if (typeof bot === 'string' && /^[A-Za-z0-9_]{3,40}$/.test(bot) && /^ch_[A-Za-z0-9_]{1,60}$/.test(cp)) {
      $('go-chart').href = 'https://t.me/' + bot + '?start=' + cp;
      $('bar').hidden = false;
    }
  }).catch(function () {
    empty('이 화면을 열 수 없습니다 — 텔레그램 앱을 최신으로 업데이트한 뒤 /card 를 다시 보내 주세요.');
  });
})();
