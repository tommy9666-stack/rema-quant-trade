/* Rema 버핏 점검 미니 앱 (12-06) — 보기 전용
 * 내용은 봇이 보낸 링크의 '#d=' 뒤(zlib + base64url)에만 있다. 서버로 보내지 않고, 어디에도 연결하지 않으며
 * (CSP connect-src 'none'), 화면에는 textContent로만 넣는다(HTML로 해석 안 함).
 * 답을 쓴 질문만 숫자 칸이 온다. 답은 봇 채팅에서 쓴다.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var SVG = 'http://www.w3.org/2000/svg';
  var LINK_OK = /^https:\/\/(www\.)?(berkshirehathaway\.com|sec\.gov)\//;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function str(v, n) { return typeof v === 'string' ? v.slice(0, n || 200) : ''; }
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
      return (p && typeof p === 'object' && p.v === 1 && p.k && Array.isArray(p.k.c) && (p.k.w || p.k.auto === 1)) ? p : null;
    });
  }

  function outLink(url, text) {
    if (!LINK_OK.test(url)) return el('span', 'note', text);
    var a = el('a', 'bs-link', text);
    a.href = url; a.rel = 'noreferrer';
    a.addEventListener('click', function (ev) {
      if (window.RemaTG && window.RemaTG.inTelegram) { ev.preventDefault(); window.RemaTG.post('web_app_open_link', { url: url }); }
    });
    return a;
  }

  function svgEl(tag, attrs, text) {
    var e = document.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, String(attrs[k])); });
    if (text !== undefined) e.textContent = text;
    return e;
  }
  // 막대그래프: 0선 기준(적자는 아래로), 첫·끝 해와 끝 값만 글자
  function bars(b) {
    if (!b || typeof b !== 'object') return null;
    var ys = list(b.y, 12), vs = list(b.v, 12).map(num);
    if (vs.length < 2 || ys.length !== vs.length || vs.indexOf(null) >= 0) return null;
    var W = 320, H = 96, TOP = 14, BOT = 16;
    var hi = Math.max.apply(null, vs.concat([0])), lo = Math.min.apply(null, vs.concat([0]));
    var span = hi - lo || 1;
    var y = function (v) { return TOP + (hi - v) / span * (H - TOP - BOT); };
    var step = W / vs.length, bw = step * 0.7;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img',
      'aria-label': str(b.l, 60) + ': ' + vs.map(function (v, i) { return ys[i] + '년 ' + v; }).join(', ') });
    vs.forEach(function (v, i) {
      svg.appendChild(svgEl('rect', { x: (i * step + (step - bw) / 2).toFixed(1), y: Math.min(y(v), y(0)).toFixed(1),
        width: bw.toFixed(1), height: Math.max(1, Math.abs(y(v) - y(0))).toFixed(1),
        'class': i === vs.length - 1 ? 'bs-last' : (v < 0 ? 'bs-neg' : 'bs-bar') }));
    });
    svg.appendChild(svgEl('line', { x1: 0, x2: W, y1: y(0).toFixed(1), y2: y(0).toFixed(1), 'class': 'bs-axis' }));
    svg.appendChild(svgEl('text', { x: 2, y: H - 3, 'class': 'bs-t' }, String(ys[0])));
    svg.appendChild(svgEl('text', { x: W - 2, y: H - 3, 'text-anchor': 'end', 'class': 'bs-t' }, String(ys[ys.length - 1])));
    svg.appendChild(svgEl('text', { x: W - 2, y: 10, 'text-anchor': 'end', 'class': 'bs-t' },
      '최근 ' + vs[vs.length - 1].toLocaleString('ko-KR')));
    var box = el('div', 'bs-chart');
    box.appendChild(el('span', 'note', str(b.l, 60)));
    box.appendChild(svg);
    return box;
  }

  function talk(card, answer, follow) {
    if (answer) {
      var a = el('div', 'bs-a'); a.appendChild(el('span', 'bs-who', '내 답')); a.appendChild(el('span', null, answer));
      card.appendChild(a);
    }
    if (follow) {
      var q = el('div', 'bs-q'); q.appendChild(el('span', 'bs-who', 'AI가 되묻기')); q.appendChild(el('span', 'bs-pre', follow));
      card.appendChild(q);
    }
  }
  function head(card, title, state, done) {
    var r = el('div', 'row base');
    r.appendChild(el('h2', null, title));
    r.appendChild(el('span', 'kc-tag' + (done ? ' rec' : ''), state));
    card.appendChild(r);
  }

  // k.auto: 종목 카드에서 연 자동 점검 — 답·잠금 없이 숫자만
  function renderCheck(k) {
    var box = $('view-c'), auto = k.auto === 1;
    list(k.c, 6).forEach(function (c, i) {
      if (!Array.isArray(c)) return;
      var done = c[1] === 1, card = el('div', 'card' + (done ? '' : ' bs-locked'));
      var b = done && c[4] && typeof c[4] === 'object' ? c[4] : null;
      if (auto) card.appendChild(el('h2', null, (i + 1) + '. ' + str(c[0], 40)));
      else head(card, (i + 1) + '. ' + str(c[0], 40), done ? '답함 · 숫자 열림' : '답 쓰면 열림', done);
      if (!done) { card.appendChild(el('p', 'note', str(c[5], 120))); box.appendChild(card); return; }
      talk(card, str(c[2], 200), str(c[3], 260));
      if (b) {
        var g = bars(b.bars); if (g) card.appendChild(g);
        var kv = el('div', 'kv');
        list(b.kv, 6).filter(Array.isArray).forEach(function (r) {
          var d = el('div'); d.appendChild(el('span', 'k', str(r[0], 40))); d.appendChild(el('span', 'v mono', str(r[1], 40)));
          kv.appendChild(d);
        });
        card.appendChild(kv);
        card.appendChild(el('p', 'note', str(b.note, 160)));
      } else {
        card.appendChild(el('p', 'note', '숫자 자료 없음'));
      }
      if (auto && i === 0) card.appendChild(el('p', 'note', '무엇으로 돈을 버는지 내가 설명할 수 있는지는 직접 판단'));
      if (i === 0 && str(k.tenk)) card.appendChild(outLink(str(k.tenk, 200), '알파벳 연차보고서(10-K) 찾기'));
      box.appendChild(card);
    });
    box.appendChild(el('p', 'note kc-foot', '자료: ' + (str(k.src, 60) || 'SEC 연차보고서') + ' · 사고파는 의견이 아닙니다'));
    if (auto) box.appendChild(el('p', 'note kc-foot', '점수 없음 · 은행·보험사는 부채·FCF의 뜻이 달라 그대로 비교하면 안 됨 · 결산이 달력과 다른 회사는 연도 표시가 한 해 어긋날 수 있음'));
  }

  function renderWeek(w) {
    var box = $('view-w');
    var n = num(w.n) || 1, of = Math.min(num(w.of) || 8, 12);
    var top = el('div', 'card');
    var r = el('div', 'row base');
    r.appendChild(el('h2', null, n + '주차 / ' + of + '주 · ' + str(w.title, 40)));
    r.appendChild(el('span', 'note mono', str(w.range, 20)));
    top.appendChild(r);
    var prog = el('div', 'bs-prog'); prog.setAttribute('role', 'img'); prog.setAttribute('aria-label', of + '주 중 ' + n + '주차');
    for (var i = 1; i <= of; i++) prog.appendChild(el('i', i <= n ? 'on' : ''));
    top.appendChild(prog);
    top.appendChild(el('span', 'note', '읽기'));
    list(w.read, 4).filter(Array.isArray).forEach(function (x) { top.appendChild(outLink(str(x[1], 200), str(x[0], 60) + ' — 원문 열기')); });
    if (str(w.extra)) top.appendChild(el('span', 'note', '같이 읽기: ' + str(w.extra, 80)));
    box.appendChild(top);
    list(w.q, 3).filter(Array.isArray).forEach(function (q, i) {
      var done = q[1] === 1, card = el('div', 'card' + (done ? '' : ' bs-locked'));
      head(card, (i + 1) + '번 질문', done ? '답함' : '아직', done);
      card.appendChild(el('p', 'bs-ask', str(q[0], 160)));
      talk(card, str(q[2], 300), str(q[3], 260));
      box.appendChild(card);
    });
    box.appendChild(el('p', 'note kc-foot', '정답 대신 질문을 드립니다 · 긴 답은 줄여 보이고 전문은 봇에 저장됩니다'));
  }

  function empty(msg) {
    $('view-c').hidden = true; $('view-w').hidden = true; $('tabs').hidden = true; $('bar').hidden = true;
    $('view-empty').hidden = false;
    if (msg) $('view-empty').querySelector('.note').textContent = msg;
  }

  var inTelegram = /[#&]tgWebAppVersion=/.test(location.hash || '');
  readPayload().then(function (p) {
    if (!p) { empty(); return; }
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* 주소창에서 내용 지우기 */ }
    if (!inTelegram) $('outside').hidden = false;
    var k = p.k, w = k.w, t = str(k.t, 20);
    var auto = k.auto === 1;
    $('asof').textContent = t ? t.slice(5) + ' 기준' : '—';
    var ts = Date.parse(t.replace(' ', 'T') + ':00+09:00');
    if (isFinite(ts) && Date.now() - ts > 24 * 3600 * 1000) {
      if (auto) $('stale').textContent = '이 화면은 오래됐습니다 — 텔레그램에서 /card 를 다시 눌러 주세요';
      $('stale').hidden = false;
    }
    $('title').textContent = '버핏 점검 · ' + (str(k.co, 30) || '회사');
    renderCheck(k);
    if (auto) { $('kicker').textContent = 'REMA QUANT TRADE · 버핏 관점 점검'; $('view-c').hidden = false; return; }
    renderWeek(w);
    var bot = k.b;
    function nextOpen(tab) {
      if (tab === 'c') {
        for (var i = 0; i < k.c.length && i < 6; i++) if (Array.isArray(k.c[i]) && k.c[i][1] !== 1) return { n: i + 1, p: 'stu_c' + (i + 1) };
        return null;
      }
      var q = list(w.q, 3), wn = num(w.n) || 1;
      for (var j = 0; j < q.length; j++) if (Array.isArray(q[j]) && q[j][1] !== 1) return { n: j + 1, p: 'stu_w' + wn + '_' + (j + 1) };
      return null;
    }
    function show(tab) {
      ['c', 'w'].forEach(function (x) {
        $('view-' + x).hidden = x !== tab;
        if (x === tab) $('tab-' + x).setAttribute('aria-current', 'page'); else $('tab-' + x).removeAttribute('aria-current');
      });
      var nx = nextOpen(tab);
      if (nx && typeof bot === 'string' && /^[A-Za-z0-9_]{3,40}$/.test(bot)) {
        $('go').textContent = nx.n + '번 답 쓰기 (봇 채팅)';
        $('go').href = 'https://t.me/' + bot + '?start=' + nx.p;
        $('bar').hidden = false;
      } else {
        $('bar').hidden = true;
      }
      window.scrollTo(0, 0);
    }
    $('tabs').hidden = false;
    $('tab-c').addEventListener('click', function () { show('c'); });
    $('tab-w').addEventListener('click', function () { show('w'); });
    show(k.tab === 'c' ? 'c' : 'w');
  }).catch(function () {
    empty('이 화면을 열 수 없습니다 — 텔레그램 앱을 최신으로 업데이트한 뒤 /study 를 다시 보내 주세요.');
  });
})();
