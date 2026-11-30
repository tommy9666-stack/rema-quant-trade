/* Rema 움직이는 차트 (11-19) — 보기 전용
 * 숫자는 봇이 보낸 링크의 '#d=' 뒤(zlib + base64url)에만 있다(chart_app.py가 만듦). 서버로 보내지 않고,
 * 어디에도 연결하지 않으며(CSP connect-src 'none'), 화면 글은 textContent로만 넣는다.
 * 차트는 같은 사이트 vendor/의 Lightweight Charts 5.3.0이 캔버스에 그린다.
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var MAX_BARS = 300, MAX_STR = 80;
  var TF = { '1d': '일봉', '4h': '4시간봉' };
  // 분석 선 색(DESIGN.md 차트 토큰 — 손절 = chart-stop = cs.DOWN, 무효 기준(전환) = cs.MUTED 회색, 11-29)
  var COLOR = { stop: '#F23645', invalid: '#787B86', entry: '#0F6E5A', target: '#2962FF', down: '#E65100', fib: '#9CA3AF' };

  function str(v, n) { return typeof v === 'string' ? v.slice(0, n || MAX_STR) : ''; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function ints(v) { return Array.isArray(v) && v.length <= MAX_BARS ? v : null; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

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
      return (p && typeof p === 'object' && p.v === 1) ? p : null;
    });
  }

  // 차이로 적은 배열 → 값 (null은 그대로)
  function undelta(xs) {
    var out = [], cur = null;
    (xs || []).forEach(function (x) {
      var n = num(x);
      if (n === null) { out.push(null); return; }
      cur = cur === null ? n : cur + n;
      out.push(cur);
    });
    return out;
  }

  function decodeBars(p) {
    var s = num(p.s), t0 = num(p.t0), u = num(p.u), vs = num(p.vs) || 1, mq = num(p.mq) || 1;
    var dt = ints(p.dt), c = ints(p.c), o = ints(p.o), h = ints(p.h), l = ints(p.l), vo = ints(p.vo);
    if (!s || s <= 0 || t0 === null || !u || !dt || !c || !o || !h || !l || !vo) return null;
    var n = c.length;
    if ([dt, o, h, l, vo].some(function (a) { return a.length !== n; })) return null;
    var close = undelta(c), t = t0, bars = [], vol = [];
    for (var i = 0; i < n; i++) {
      var dti = num(dt[i]), oi = num(o[i]), hi = num(h[i]), li = num(l[i]), vi = num(vo[i]);
      if (dti === null || oi === null || hi === null || li === null || close[i] === null) return null;
      t += dti * u;
      var cl = close[i] / s, op = (close[i] + oi) / s;
      bars.push({ time: t, open: op, high: (close[i] + hi) / s, low: (close[i] + li) / s, close: cl });
      vol.push({ time: t, value: (vi || 0) * vs, color: cl >= op ? 'rgba(8,153,129,.25)' : 'rgba(242,54,69,.25)' });
    }
    var ma = (Array.isArray(p.ma) ? p.ma.slice(0, 2) : []).map(function (m) {
      var vals = ints(m) ? undelta(m) : [];
      var out = [];
      vals.forEach(function (v, i) { if (v !== null && bars[i]) out.push({ time: bars[i].time, value: v * mq / s }); });
      return out;
    });
    var rv = ints(p.r) ? undelta(p.r) : [], rsi = [];
    rv.forEach(function (v, i) { if (v !== null && bars[i]) rsi.push({ time: bars[i].time, value: v }); });
    return { bars: bars, vol: vol, ma: ma, rsi: rsi, s: s };
  }

  // ── 지표 계산(11-29) — 링크에 든 종가만으로 이 기기에서 계산. 식은 technique_view.py와 같음
  //    (EMA = pandas ewm(adjust=False): 첫 값에서 시작, 볼린저 = 20일 평균 ± 2 × 표준편차(ddof=0)).
  //    tests/test_chart_app.py가 같은 종가로 pandas 결과와 맞는지 확인한다.
  function ema(xs, span) {
    var a = 2 / (span + 1), out = [], cur = null;
    xs.forEach(function (x) { cur = cur === null ? x : a * x + (1 - a) * cur; out.push(cur); });
    return out;
  }
  function macd(closes) {
    var f = ema(closes, 12), s = ema(closes, 26);
    var m = f.map(function (v, i) { return v - s[i]; }), sig = ema(m, 9);
    return { macd: m, signal: sig, hist: m.map(function (v, i) { return v - sig[i]; }) };
  }
  function boll(closes, n, k) {
    var mid = [], up = [], lo = [];
    closes.forEach(function (_, i) {
      if (i < n - 1) { mid.push(null); up.push(null); lo.push(null); return; }
      var w = closes.slice(i - n + 1, i + 1), m = w.reduce(function (a, b) { return a + b; }, 0) / n;
      var sd = Math.sqrt(w.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / n);
      mid.push(m); up.push(m + k * sd); lo.push(m - k * sd);
    });
    return { mid: mid, up: up, lo: lo };
  }
  var FIB_LV = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  // 피보나치 되돌림: 두 번째 점 = 0, 첫 번째 점 = 1 (트레이딩뷰와 같은 방향)
  function fibLevels(p1, p2) { return FIB_LV.map(function (r) { return [r, p2 + (p1 - p2) * r]; }); }
  window.RemaChartTA = Object.freeze({ ema: ema, macd: macd, boll: boll, fibLevels: fibLevels });
  var MACD_WARM = 33;   // 26 + 9 − 2: 이 앞은 시작값 영향이 커서 그리지 않음

  // ── 내 선 저장(11-29) — 이 기기의 브라우저 저장소에만(서버로 가지 않음). 실패하면 저장 없이 그리기만
  var STORE_PREFIX = 'rema.draw.v1:', MAX_DRAW = 30, MAX_CHARTS = 40;
  function loadDraw(key) {
    try {
      var a = JSON.parse(localStorage.getItem(STORE_PREFIX + key) || '[]');
      if (!Array.isArray(a)) return [];
      return a.slice(0, MAX_DRAW).filter(function (d) {
        return d && (d.k === 'h' || d.k === 't' || d.k === 'f') && Array.isArray(d.p) &&
          d.p.length === (d.k === 'h' ? 1 : 2) &&
          d.p.every(function (q) { return Array.isArray(q) && num(q[0]) !== null && num(q[1]) !== null && q[1] > 0; });
      });
    } catch (e) { return []; }
  }
  function saveDraw(key, list) {
    try {
      if (list.length) localStorage.setItem(STORE_PREFIX + key, JSON.stringify(list.slice(-MAX_DRAW)));
      else localStorage.removeItem(STORE_PREFIX + key);
      var idx = JSON.parse(localStorage.getItem(STORE_PREFIX + '_index') || '[]');   // 오래된 차트부터 지움
      idx = (Array.isArray(idx) ? idx : []).filter(function (k) { return k !== key && typeof k === 'string'; });
      if (list.length) idx.push(key);
      while (idx.length > MAX_CHARTS) localStorage.removeItem(STORE_PREFIX + idx.shift());
      localStorage.setItem(STORE_PREFIX + '_index', JSON.stringify(idx));
      return true;
    } catch (e) { return false; }
  }

  function fmt(market, v) {
    if (market === 'KR') return Math.round(v).toLocaleString('ko-KR');
    var a = Math.abs(v), d = a >= 1000 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6;
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function when(t, tf) {
    var d = new Date(t * 1000);   // 시장 시계를 UTC로 실었으므로 UTC로 읽음
    var s = two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate());
    return tf === '4h' ? s + ' ' + two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()) : s;
  }

  function render(p, D) {
    var LW = window.LightweightCharts;
    var market = str(p.m, 8), tf = TF[p.tf] ? p.tf : '1d';
    var f = function (v) { return fmt(market, v); };
    var last = D.bars[D.bars.length - 1], prev = D.bars.length > 1 ? D.bars[D.bars.length - 2] : last;
    var chg = (last.close / prev.close - 1) * 100;
    $('title').textContent = str(p.n, 20) || '차트';
    $('px').textContent = f(last.close);
    $('tf').textContent = TF[tf] + ' · ' + D.bars.length + '개 봉';
    $('chg').textContent = (chg >= 0 ? '+' : '') + chg.toFixed(2) + '%';
    $('chg').className = 'mono chg ' + (chg >= 0 ? 'up' : 'dn');

    var dark = document.documentElement.classList.contains('dark');   // 11-20: 텔레그램 다크 테마(tg.js)
    var C = dark ? { bg: '#111A2B', text: '#AEBBD0', line: '#24406A', grid: '#1A2740' }
                 : { bg: '#FFFFFF', text: '#4B5563', line: '#E5E9EE', grid: '#F1F3F6' };
    var chart = LW.createChart($('chart'), {
      autoSize: true,
      layout: { background: { color: C.bg }, textColor: C.text, fontSize: 11, attributionLogo: false,
                fontFamily: "system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif", panes: { separatorColor: C.line } },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      rightPriceScale: { borderColor: C.line },
      timeScale: { borderColor: C.line, rightOffset: 4, timeVisible: tf === '4h', secondsVisible: false },
      crosshair: { mode: LW.CrosshairMode.Normal },
      localization: { locale: 'ko-KR', priceFormatter: f,
                      timeFormatter: function (t) { var d = new Date(t * 1000); return d.getUTCFullYear() + '-' + when(t, tf); } }
    });
    var candle = chart.addSeries(LW.CandlestickSeries, { upColor: '#089981', downColor: '#F23645', borderVisible: false,
      wickUpColor: '#089981', wickDownColor: '#F23645' });
    candle.setData(D.bars);
    var vol = chart.addSeries(LW.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(D.vol);
    var maColors = ['#2962FF', '#7A5A12'], maS = D.ma.map(function (m, i) {
      var sr = chart.addSeries(LW.LineSeries, { color: maColors[i], lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      sr.setData(m); return sr;
    });
    var mal = Array.isArray(p.mal) ? p.mal.slice(0, 2).map(function (x) { return str(x, 10); }).join('·') : '';
    if (mal) $('ma-label').textContent = mal;
    if (D.rsi.length) {
      var rsi = chart.addSeries(LW.LineSeries, { color: '#7E57C2', lineWidth: 1, priceLineVisible: false }, 1);
      rsi.setData(D.rsi);
      [30, 70].forEach(function (y) { rsi.createPriceLine({ price: y, color: '#B0B7C3', lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false }); });
      try { chart.panes()[1].setHeight(90); } catch (e) { /* 칸 높이는 기본값 */ }
    }

    var lv = (p.lv && typeof p.lv === 'object') ? p.lv : {}, why = (p.why && typeof p.why === 'object') ? p.why : {};
    var px = function (k) { var n = num(lv[k]); return n === null ? null : n / D.s; };
    var L = { buy: [], down: [], fib: [] };
    function add(g, price, color, title, style, width) {
      if (price === null || !(price > 0)) return;
      L[g].push({ price: price, color: color, lineWidth: width || 1, lineStyle: style, axisLabelVisible: true, title: title });
    }
    var z = Array.isArray(lv.z) ? lv.z.map(num) : [];
    if (z.length === 2 && z[0] !== null && z[1] !== null) {
      add('buy', z[1] / D.s, COLOR.entry, '진입', LW.LineStyle.Solid, 2);
      add('buy', z[0] / D.s, COLOR.entry, '', LW.LineStyle.Solid, 2);
    }
    // 11-29 투자위원회: 🪜장투(p.lg)는 손절 선을 그리지 않고 하락 전환 기준만 회색 점선 '무효 기준(전환)'
    var longTerm = p.lg === 1;
    if (longTerm) add('buy', px('tr'), COLOR.invalid, '무효 기준(전환)', LW.LineStyle.Dotted, 1);
    else add('buy', px('st'), COLOR.stop, '손절', LW.LineStyle.Solid, 1);
    add('buy', px('t1'), COLOR.target, '목표1', LW.LineStyle.Dashed);
    add('buy', px('t2'), COLOR.target, '목표2', LW.LineStyle.Dashed);
    if (!longTerm && !(z.length === 2)) add('down', px('tr'), COLOR.down, '하락 기준', LW.LineStyle.Dotted);
    add('down', px('d1'), COLOR.down, '하락1', LW.LineStyle.Dashed, 2);
    add('down', px('d2'), COLOR.down, '하락2', LW.LineStyle.Dashed, 2);
    if ($('long-note')) $('long-note').hidden = !longTerm;
    (Array.isArray(p.fib) ? p.fib.slice(0, 6) : []).forEach(function (x) {
      if (Array.isArray(x) && num(x[1]) !== null) add('fib', x[1] / D.s, COLOR.fib, 'Fib ' + str(String(x[0]), 6), LW.LineStyle.Dotted);
    });
    var drawn = { buy: [], down: [], fib: [] };
    function show(g, on) {
      drawn[g].forEach(function (pl) { candle.removePriceLine(pl); });
      drawn[g] = on ? L[g].map(function (o) { return candle.createPriceLine(o); }) : [];
    }
    var state = { buy: true, down: true, fib: false, ma: true };
    Object.keys(L).forEach(function (g) { show(g, state[g]); });
    Array.prototype.forEach.call(document.querySelectorAll('#layers button'), function (b) {
      var g = b.getAttribute('data-l');
      if (g !== 'ma' && !L[g].length) { b.hidden = true; return; }
      if (g === 'ma' && !maS.length) { b.hidden = true; return; }
      b.addEventListener('click', function () {
        state[g] = !state[g];
        b.setAttribute('aria-pressed', state[g] ? 'true' : 'false');
        if (g === 'ma') maS.forEach(function (sr) { sr.applyOptions({ visible: state.ma }); });
        else show(g, state[g]);
      });
    });
    chart.timeScale().fitContent();

    // ── 지표 고르기(11-29): 볼린저 20·2(가격 칸), MACD 12·26·9(맨 아래 칸) — 처음엔 꺼 둠
    var closes = D.bars.map(function (b) { return b.close; });
    var times = D.bars.map(function (b) { return b.time; });
    function pts(vals, from) {
      var out = [];
      vals.forEach(function (v, i) { if (i >= (from || 0) && v !== null && isFinite(v)) out.push({ time: times[i], value: v }); });
      return out;
    }
    var line = function (color, style, pane) {
      return chart.addSeries(LW.LineSeries, { color: color, lineWidth: 1, lineStyle: style || LW.LineStyle.Solid, lastValueVisible: false,
        priceLineVisible: false, crosshairMarkerVisible: false }, pane || 0);
    };
    var ind = { bb: null, macd: null };
    function paneNote() {
      $('panes').textContent = (D.rsi.length ? '아래 칸 = RSI 14(30·70 점선)' : '') +
        (ind.macd ? (D.rsi.length ? ' · ' : '') + '맨 아래 = MACD 12·26·9(막대 = MACD − 시그널)' : '');
      $('panes').hidden = !$('panes').textContent;
    }
    function showBB(on) {
      if (on && !ind.bb) {
        var b = boll(closes, 20, 2);
        ind.bb = [line('#8D6E63', LW.LineStyle.Dashed), line('#8D6E63'), line('#8D6E63', LW.LineStyle.Dashed)];
        ind.bb[0].setData(pts(b.up)); ind.bb[1].setData(pts(b.mid)); ind.bb[2].setData(pts(b.lo));
      } else if (!on && ind.bb) {
        ind.bb.forEach(function (sr) { chart.removeSeries(sr); });
        ind.bb = null;
      }
    }
    function showMACD(on) {
      if (on && !ind.macd && closes.length > MACD_WARM + 5) {
        var mc = macd(closes), pane = chart.panes().length;
        var hist = chart.addSeries(LW.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
        hist.setData(pts(mc.hist, MACD_WARM).map(function (q) {
          q.color = q.value >= 0 ? 'rgba(8,153,129,.45)' : 'rgba(242,54,69,.45)'; return q;
        }));
        var ml = line('#2962FF', null, pane), sl = line('#FF6D00', null, pane);
        ml.setData(pts(mc.macd, MACD_WARM)); sl.setData(pts(mc.signal, MACD_WARM));
        ind.macd = [hist, ml, sl];
        $('chart').classList.add('tall');   // MACD 칸만큼 차트를 키워 가격 칸이 줄지 않게
        try { chart.panes()[pane].setHeight(90); } catch (e) { /* 칸 높이는 기본값 */ }
      } else if (!on && ind.macd) {
        ind.macd.forEach(function (sr) { chart.removeSeries(sr); });
        ind.macd = null;
        $('chart').classList.remove('tall');
      }
      paneNote();
    }
    paneNote();
    Array.prototype.forEach.call(document.querySelectorAll('#inds button'), function (b) {
      var k = b.getAttribute('data-i');
      if (k === 'macd' && closes.length <= MACD_WARM + 5) { b.hidden = true; return; }
      b.addEventListener('click', function () {
        var on = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        if (k === 'bb') showBB(on); else showMACD(on);
      });
    });

    // ── 내 선 그리기(11-29): 추세선(두 점)·수평선(한 점)·피보나치 되돌림(두 점). 금색 = 내가 그린 것
    var GOLD = '#C9A55A';
    var drawKey = [market, str(p.n, 20), tf].join(':');
    var mine = loadDraw(drawKey), handles = [];
    var mode = null, first = null, clearArmed = null;
    var TOOL = { trend: '추세선', hline: '수평선', fib: '피보나치' };
    var IDLE = '내 선 그리기: 도구를 고르고 차트를 누르세요 · 그린 선은 이 기기에만 저장됩니다';
    function hint(t) { $('draw-hint').textContent = t; }
    function nearestTime(t) {   // 저장된 시각이 지금 봉에 없으면 가장 가까운 봉으로(봉이 바뀌어도 선은 남음)
      var best = times[0];
      times.forEach(function (x) { if (Math.abs(x - t) < Math.abs(best - t)) best = x; });
      return best;
    }
    function render1(d) {
      if (d.k === 'h') {
        var pl = candle.createPriceLine({ price: d.p[0][1], color: GOLD, lineWidth: 2, lineStyle: LW.LineStyle.Solid, axisLabelVisible: true, title: '' });
        return function () { candle.removePriceLine(pl); };
      }
      if (d.k === 't') {
        var a = { time: nearestTime(d.p[0][0]), value: d.p[0][1] }, b = { time: nearestTime(d.p[1][0]), value: d.p[1][1] };
        if (a.time === b.time) return function () {};
        var sr = chart.addSeries(LW.LineSeries, { color: GOLD, lineWidth: 2, lastValueVisible: false, priceLineVisible: false,
          crosshairMarkerVisible: false, pointMarkersVisible: true }, 0);
        sr.setData(a.time < b.time ? [a, b] : [b, a]);
        return function () { chart.removeSeries(sr); };
      }
      var pls = fibLevels(d.p[0][1], d.p[1][1]).map(function (lv) {
        return candle.createPriceLine({ price: lv[1], color: GOLD, lineWidth: 1, lineStyle: LW.LineStyle.Dotted,
          axisLabelVisible: lv[0] === 0.382 || lv[0] === 0.5 || lv[0] === 0.618, title: String(lv[0]) });
      });
      return function () { pls.forEach(function (pl) { candle.removePriceLine(pl); }); };
    }
    mine.forEach(function (d) { handles.push(render1(d)); });
    function commit(d) {
      if (mine.length >= MAX_DRAW) { hint('한 차트에 ' + MAX_DRAW + '개까지 그릴 수 있습니다 — 되돌리기로 지운 뒤 그려 주세요'); return; }
      mine.push(d); handles.push(render1(d));
      hint(saveDraw(drawKey, mine) ? TOOL[mode] + ' 그림 · 이 기기에 저장됨' : TOOL[mode] + ' 그림 · 이 기기에서는 저장되지 않아 창을 닫으면 사라집니다');
    }
    var drawBtns = document.querySelectorAll('#draw button');
    function setMode(m) {
      mode = m; first = null;
      Array.prototype.forEach.call(drawBtns, function (b) {
        var k = b.getAttribute('data-d');
        if (TOOL[k]) b.setAttribute('aria-pressed', k === m ? 'true' : 'false');
      });
      if (m) hint(TOOL[m] + ': ' + (m === 'hline' ? '선을 둘 가격을 누르세요' : '첫 점을 누르세요') + ' (도구를 다시 누르면 취소)');
    }
    // 누르기는 차트 칸에서 직접 받음(11-29): 라이브러리 클릭은 0.5초 안의 두 번째 누름을 '더블클릭'으로 묶어
    // 빨리 찍은 두 번째 점이 사라졌음(크롬 시험: 0.45초 간격 실패, 0.52초 성공)
    function onTap(x, y) {
      if (!mode) return;
      var main = chart.panes()[0], w = $('chart').clientWidth - chart.priceScale('right').width();
      if (x < 0 || x > w) return;                                     // 오른쪽 가격 눈금
      if (y > main.getHeight()) { hint(TOOL[mode] + ': 위쪽 가격 칸(캔들)을 눌러 주세요'); return; }   // RSI·MACD 칸
      var price = candle.coordinateToPrice(y), lg = chart.timeScale().coordinateToLogical(x);
      if (price === null || !(price > 0)) return;
      var i = num(lg) === null ? times.length - 1 : Math.max(0, Math.min(times.length - 1, Math.round(lg)));
      var pt = [times[i], price];
      if (mode === 'hline') { commit({ k: 'h', p: [pt] }); setMode(null); return; }
      if (!first) { first = pt; hint(TOOL[mode] + ': 두 번째 점을 누르세요'); return; }
      if (mode === 'trend' && first[0] === pt[0]) { hint('추세선: 다른 날짜의 봉을 눌러 주세요'); return; }
      commit({ k: mode === 'trend' ? 't' : 'f', p: [first, pt] });
      setMode(null);
    }
    var downs = {}, nDown = 0;
    $('chart').addEventListener('pointerdown', function (e) {
      nDown++;
      downs[e.pointerId] = { x: e.clientX, y: e.clientY, t: Date.now(), multi: nDown > 1 };
      if (nDown > 1) Object.keys(downs).forEach(function (k) { downs[k].multi = true; });   // 두 손가락 = 확대
    }, true);
    function up(e, cancel) {
      var d = downs[e.pointerId];
      delete downs[e.pointerId]; nDown = Math.max(0, nDown - 1);
      if (cancel || !d || d.multi || Date.now() - d.t > 700) return;
      if (Math.abs(e.clientX - d.x) > 8 || Math.abs(e.clientY - d.y) > 8) return;   // 끌기 = 이동
      var r = $('chart').getBoundingClientRect();
      onTap(e.clientX - r.left, e.clientY - r.top);
    }
    // 잡기 단계(true)로 받음: 라이브러리가 안쪽에서 전파를 막더라도 누르기를 놓치지 않게
    $('chart').addEventListener('pointerup', function (e) { up(e, false); }, true);
    $('chart').addEventListener('pointercancel', function (e) { up(e, true); }, true);
    Array.prototype.forEach.call(drawBtns, function (b) {
      var k = b.getAttribute('data-d');
      b.addEventListener('click', function () {
        if (TOOL[k]) { setMode(mode === k ? null : k); if (!mode) hint(IDLE); return; }
        setMode(null);
        if (k === 'undo') {
          if (!mine.length) { hint('지울 선이 없습니다'); return; }
          mine.pop(); (handles.pop())();
          saveDraw(drawKey, mine);
          hint('마지막 선을 지웠습니다 · 남은 선 ' + mine.length + '개');
          return;
        }
        if (!mine.length) { hint('지울 선이 없습니다'); return; }
        if (!clearArmed) {   // 확인 창(alert·confirm) 대신 한 번 더 누르기
          b.classList.add('armed'); b.textContent = '한 번 더 누르면 모두 지움';
          clearArmed = setTimeout(function () { clearArmed = null; b.classList.remove('armed'); b.textContent = '모두 지우기'; }, 4000);
          return;
        }
        clearTimeout(clearArmed); clearArmed = null; b.classList.remove('armed'); b.textContent = '모두 지우기';
        handles.forEach(function (rm) { rm(); });
        mine = []; handles = [];
        saveDraw(drawKey, mine);
        hint('이 차트의 내 선을 모두 지웠습니다');
      });
    });
    if (mine.length) hint('이 기기에 저장된 내 선 ' + mine.length + '개를 불러왔습니다 · ' + IDLE.split(' · ')[0]);

    function legend(bar) {
      $('legend').textContent = when(bar.time, tf) + ' 시' + f(bar.open) + ' 고' + f(bar.high) + ' 저' + f(bar.low) + ' 종' + f(bar.close);
    }
    legend(last);
    chart.subscribeCrosshairMove(function (e) {
      var bar = e && e.time ? e.seriesData.get(candle) : null;
      legend(bar || last);
    });

    // 숫자 정리
    var kv = $('kv');
    function row(tag, k, v, sub) {
      var it = el('div', 'item'), a = el('span', 'k');
      if (tag) a.appendChild(el('span', 'tag ' + tag[0], tag[1]));
      a.appendChild(document.createTextNode(k));
      var b = el('span', 'v mono', v);
      if (sub) b.appendChild(el('span', 'why', sub));
      it.appendChild(a); it.appendChild(b); kv.appendChild(it);
    }
    var pc = function (v) { return (v / last.close - 1) * 100; };
    var pcs = function (v) { var n = pc(v); return (n >= 0 ? '+' : '') + n.toFixed(1) + '%'; };
    var B = ['buy', '매수'], X = ['down', '하락'];
    if (z.length === 2 && z[0] !== null) row(B, '진입 구간', f(z[0] / D.s) + '~' + f(z[1] / D.s), '참고 타점 — 신호 아님');
    if (!longTerm && px('st') !== null) row(B, '손절', f(px('st')) + ' (' + pcs(px('st')) + ')', '구간 아래끝 − 일봉 ATR 0.5배');
    if (longTerm && px('tr') !== null) row(B, '무효 기준(전환)', f(px('tr')) + ' (' + pcs(px('tr')) + ')', '4시간봉 종가가 이 아래로 마감하면 · 장투는 손절하지 않음(분할로 위험을 나눔)');
    if (px('t1') !== null) row(B, '1·2차 목표', f(px('t1')) + (px('t2') !== null ? ' · ' + f(px('t2')) : ''), [str(why.t1, 28), str(why.t2, 28)].filter(Boolean).join(' · '));
    if (!longTerm && px('tr') !== null) row(X, '하락 전환 기준', f(px('tr')) + ' (' + pcs(px('tr')) + ')', '4시간봉 종가가 이 아래로 마감하면 · ' + str(why.tr, 28));
    if (px('d1') !== null) row(X, '1·2차 하락 목표', f(px('d1')) + ' (' + pcs(px('d1')) + ')' + (px('d2') !== null ? ' · ' + f(px('d2')) + ' (' + pcs(px('d2')) + ')' : ''),
      [str(why.d1, 28), str(why.d2, 28)].filter(Boolean).join(' · '));
    if (num(p.mv) !== null) row(X, '보통 흔들림(10거래일)', '±' + num(p.mv).toFixed(1) + '%',
      num(p.ph) !== null ? '1차 하락 목표까지 무작위로도 약 ' + Math.round(num(p.ph)) + '% 확률로 닿는 거리' : '');
    if (!kv.firstChild) kv.appendChild(el('p', 'note', '이 시간대엔 참고 타점·하락 시나리오가 없습니다'));
    var vd = str(p.vd, 60);
    $('verdict').textContent = vd ? '· ' + vd.split(' — ')[0] : '';
    var warn = Array.isArray(p.warn) ? p.warn.slice(0, 3).map(function (w) { return str(w, 24); }).filter(Boolean) : [];
    $('warn').textContent = (warn.length ? '경계 신호: ' + warn.join(', ') + ' · ' : '') +
      '참고 타점·하락 시나리오는 검증 전이라 매수·매도·공매도 신호가 아닙니다. 장투 종목은 떨어지면 다음 구간에서 나눠 삽니다.';
  }

  function empty(msg) {
    $('view-chart').hidden = true;
    $('empty').hidden = false;
    if (msg) $('empty-msg').textContent = msg;
  }

  var inTelegram = /tgWebAppVersion=/.test(location.hash || '');
  readPayload().then(function (p) {
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* 주소 정리 실패는 무시 */ }
    if (!p) { empty(); return; }
    var D = decodeBars(p);
    if (!D || D.bars.length < 2 || !window.LightweightCharts) { empty('차트 숫자를 읽지 못했습니다 — /chart 를 다시 보내 주세요.'); return; }
    $('asof').textContent = str(p.t, 16);
    if (!inTelegram) $('outside').hidden = false;
    var at = Date.parse(str(p.t, 16).replace(' ', 'T') + ':00+09:00');
    if (isFinite(at) && Date.now() - at > 24 * 3600 * 1000) $('stale').hidden = false;
    render(p, D);
  }).catch(function () {
    empty('이 텔레그램 버전에선 열 수 없습니다 — 앱을 업데이트해 주세요.');
  });
})();
