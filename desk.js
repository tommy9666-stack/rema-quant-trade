/* Rema Market Desk 최소판(12-28 대표 결재 P8-2) — 공개 시세만 보는 화면
   · 시세: 하이퍼리퀴드 info(candleSnapshot, 최근 5,000봉) 먼저, 안 되면 바이낸스 선물 공개 캔들(1,000봉). 실시간은 하이퍼리퀴드 웹소켓,
     바이낸스로 받았으면 10초마다 마지막 봉만 다시 받음. 이 브라우저가 직접 연결 — 서버·개인 자료 없음
   · 지표: desk_ind.js(봇과 같은 식). 전일 고저: UTC 0시 기준 앞날
   · 그린 선: 텔레그램 CloudStorage(종목마다 키 하나 'd_BTC', 값 4,096자 안 — 넘치면 오래된 선부터 뺌). 텔레그램 밖이면 이 기기 localStorage
   · 글은 textContent만 */
(function () {
  'use strict';
  var K = window.klinecharts, TA = window.RemaDeskTA, TG = window.RemaTG || {};
  var $ = function (id) { return document.getElementById(id); };
  var HL = 'https://api.hyperliquid.xyz/info', HL_WS = 'wss://api.hyperliquid.xyz/ws', BN = 'https://fapi.binance.com/fapi/v1/klines';
  var TF = { '1m': ['minute', 1, 6e4], '3m': ['minute', 3, 18e4], '5m': ['minute', 5, 3e5], '15m': ['minute', 15, 9e5],
             '1h': ['hour', 1, 36e5], '4h': ['hour', 4, 144e5], '1d': ['day', 1, 864e5] };
  var SYMS = ['BTC', 'ETH', 'SOL', 'XRP', 'ZEC'];
  var PREC = { BTC: 1, ETH: 2, SOL: 3, XRP: 4, ZEC: 2 };   // 가격 소수 자리 — 고정(받을 때마다 바꾸면 차트가 다시 불러옴)
  var PREF = 'rema.desk.v1', DRAW_LOCAL = 'rema.desk.draw.v1:', MAX_LINES = 20, MAX_VALUE = 4096;
  var st = { sym: 'BTC', tf: '1h', ind: { ema: true, boll: false, rsi: true, macd: false, atr: false }, src: '', live: '', last: null };

  try { var p = JSON.parse(localStorage.getItem(PREF) || 'null'); if (p) { if (SYMS.indexOf(p.sym) >= 0) st.sym = p.sym; if (TF[p.tf]) st.tf = p.tf; if (p.ind) Object.keys(st.ind).forEach(function (k) { if (typeof p.ind[k] === 'boolean') st.ind[k] = p.ind[k]; }); } } catch (e) { /* 저장 안 되는 브라우저 */ }
  function savePref() { try { localStorage.setItem(PREF, JSON.stringify({ sym: st.sym, tf: st.tf, ind: st.ind })); } catch (e) { /* 무시 */ } }

  function status() { $('status').textContent = [st.live, st.last ? new Date(st.last).toLocaleTimeString('ko-KR', { hour12: false }) : ''].filter(Boolean).join(' · '); $('src').textContent = st.src ? '시세: ' + st.src + ' · ' + st.sym + ' 무기한' : ''; }
  function prec() { return PREC[st.sym]; }
  function num(x) { return Number(x); }

  // ── 시세 ─────────────────────────────────────────────
  function hlBars(sym, tf) {
    var now = Date.now();
    return fetch(HL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'candleSnapshot', req: { coin: sym, interval: tf, startTime: now - TF[tf][2] * 5000, endTime: now } }) })
      .then(function (r) { if (!r.ok) throw new Error('HL ' + r.status); return r.json(); })
      .then(function (a) { if (!Array.isArray(a) || !a.length) throw new Error('HL 빈 응답'); return a.map(function (x) { return { timestamp: x.t, open: num(x.o), high: num(x.h), low: num(x.l), close: num(x.c), volume: num(x.v) }; }); });
  }
  function bnBars(sym, tf, limit) {
    return fetch(BN + '?symbol=' + sym + 'USDT&interval=' + tf + '&limit=' + (limit || 1000))
      .then(function (r) { if (!r.ok) throw new Error('BN ' + r.status); return r.json(); })
      .then(function (a) { return a.map(function (x) { return { timestamp: x[0], open: num(x[1]), high: num(x[2]), low: num(x[3]), close: num(x[4]), volume: num(x[5]) }; }); });
  }

  var ws = null, poll = null, wsRetry = null;
  function stopLive() { if (ws) { ws.onclose = null; try { ws.close(); } catch (e) { /* 무시 */ } ws = null; } clearInterval(poll); clearTimeout(wsRetry); }
  function startLive(sym, tf, cb) {
    stopLive();
    if (st.src === '바이낸스') {
      st.live = '10초마다';
      poll = setInterval(function () { bnBars(sym, tf, 2).then(function (a) { a.forEach(cb); st.last = Date.now(); status(); }).catch(function () { st.live = '갱신 실패'; status(); }); }, 10000);
      status();
      return;
    }
    try { ws = new WebSocket(HL_WS); } catch (e) { st.live = '실시간 끊김'; status(); return; }
    var ping = null;
    ws.onopen = function () { ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'candle', coin: sym, interval: tf } })); st.live = '실시간'; status(); ping = setInterval(function () { try { ws.send('{"method":"ping"}'); } catch (e) { /* 무시 */ } }, 50000); };
    ws.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.channel !== 'candle' || !m.data || m.data.s !== sym || m.data.i !== tf) return;
      var x = m.data; cb({ timestamp: x.t, open: num(x.o), high: num(x.h), low: num(x.l), close: num(x.c), volume: num(x.v) });
      st.last = Date.now(); header(); status();
    };
    ws.onclose = function () { clearInterval(ping); st.live = '실시간 끊김 — 다시 연결 중'; status(); wsRetry = setTimeout(function () { startLive(sym, tf, cb); }, 5000); };
  }

  // ── 지표 ─────────────────────────────────────────────
  function col(list, k) { return list.map(function (b) { return b[k]; }); }
  function rows(n, cols) { var out = []; for (var i = 0; i < n; i++) { var o = {}; Object.keys(cols).forEach(function (k) { var v = cols[k][i]; if (v !== null && v !== undefined && isFinite(v)) o[k] = v; }); out.push(o); } return out; }
  var IND = {
    ema: { name: 'R_EMA', shortName: 'EMA', series: 'price', figures: [{ key: 'e20', title: '20: ', type: 'line' }, { key: 'e50', title: '50: ', type: 'line' }],
           calc: function (l) { var c = col(l, 'close'); return rows(l.length, { e20: TA.ema(c, 20), e50: TA.ema(c, 50) }); }, pane: 'candle_pane' },
    boll: { name: 'R_BOLL', shortName: 'BOLL 20·2', series: 'price', figures: [{ key: 'up', title: '위: ', type: 'line' }, { key: 'mid', title: '가운데: ', type: 'line' }, { key: 'lo', title: '아래: ', type: 'line' }],
            calc: function (l) { var b = TA.boll(col(l, 'close'), 20, 2); return rows(l.length, b); }, pane: 'candle_pane' },
    rsi: { name: 'R_RSI', shortName: 'RSI 14', minValue: 0, maxValue: 100, figures: [{ key: 'rsi', title: 'RSI: ', type: 'line' }],
           calc: function (l) { return rows(l.length, { rsi: TA.rsi(col(l, 'close'), 14) }); }, pane: 'p_rsi' },
    macd: { name: 'R_MACD', shortName: 'MACD 12·26·9', figures: [{ key: 'macd', title: 'MACD: ', type: 'line' }, { key: 'signal', title: '시그널: ', type: 'line' }, { key: 'hist', title: '막대: ', type: 'bar', baseValue: 0 }],
            calc: function (l) { return rows(l.length, TA.macd(col(l, 'close'))); }, pane: 'p_macd' },
    atr: { name: 'R_ATR', shortName: 'ATR 14', figures: [{ key: 'atr', title: 'ATR: ', type: 'line' }],
           calc: function (l) { return rows(l.length, { atr: TA.atr(col(l, 'high'), col(l, 'low'), col(l, 'close'), 14) }); }, pane: 'p_atr' }
  };
  Object.keys(IND).forEach(function (k) { var d = IND[k]; K.registerIndicator({ name: d.name, shortName: d.shortName, series: d.series || 'normal', minValue: d.minValue, maxValue: d.maxValue, precision: 2, figures: d.figures, calc: d.calc }); });

  // ── 차트 ─────────────────────────────────────────────
  var chart = K.init('chart');
  if (!chart) { $('status').textContent = '차트를 그릴 수 없는 브라우저입니다'; return; }
  function theme() {
    chart.setStyles(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
    if (window.innerWidth < 600) chart.setStyles({ candle: { tooltip: { showRule: 'follow_cross' } }, indicator: { tooltip: { showRule: 'follow_cross' } } });   // 휴대폰: 숫자 칸은 누를 때만(봉을 가리지 않게)
  }
  theme();
  if (TG.on) TG.on('theme_changed', function () { setTimeout(theme, 0); });
  chart.createIndicator({ name: 'VOL', paneId: 'p_vol' });
  function applyInd() {
    Object.keys(IND).forEach(function (k) {
      chart.removeIndicator({ name: IND[k].name });
      if (st.ind[k]) chart.createIndicator({ name: IND[k].name, paneId: IND[k].pane }, IND[k].pane === 'candle_pane');
    });
    pressed('inds', 'i', function (v) { return st.ind[v]; });
  }

  function header() {
    var l = chart.getDataList(); if (!l.length) return;
    var last = l[l.length - 1], first = l[0];
    $('title').textContent = st.sym; $('px').textContent = last.close.toFixed(prec());
    var ch = (last.close / first.close - 1) * 100;
    $('chg').textContent = (ch >= 0 ? '+' : '') + ch.toFixed(2) + '% (화면 첫 봉부터)';
    $('chg').className = 'mono chg ' + (ch >= 0 ? 'up' : 'dn');
  }
  function prevDayLines() {
    chart.removeOverlay({ groupId: 'pd' });
    var l = chart.getDataList(), pd = TA.prevDay(l);
    if (!pd || st.tf === '1d') { $('pd').textContent = st.tf === '1d' ? '' : '전일 고저: 이 봉으로는 하루가 다 들어오지 않음'; return; }
    var t = l[l.length - 1].timestamp, pr = prec();
    [pd.high, pd.low].forEach(function (v) { chart.createOverlay({ name: 'horizontalStraightLine', groupId: 'pd', lock: true, points: [{ timestamp: t, value: v }], styles: { line: { style: 'dashed', color: '#7A5A12' } } }); });
    $('pd').textContent = '점선 = 전일 고가 ' + pd.high.toFixed(pr) + ' · 저가 ' + pd.low.toFixed(pr) + ' (UTC 0시 기준 앞날)';
  }

  function loadBars(cb) {
    st.src = ''; st.live = '불러오는 중'; status();
    hlBars(st.sym, st.tf).then(function (a) { st.src = '하이퍼리퀴드'; return a; })
      .catch(function () { return bnBars(st.sym, st.tf).then(function (a) { st.src = '바이낸스'; return a; }); })
      .then(function (a) {
        a.sort(function (x, y) { return x.timestamp - y.timestamp; });
        st.last = Date.now(); cb(a, false); header(); prevDayLines(); loadDrawings(); status();
      })
      .catch(function () { st.live = '시세를 받지 못함 — 인터넷 또는 거래소 응답 확인'; status(); cb([], false); });
  }
  chart.setDataLoader({
    getBars: function (p) { if (p.type !== 'init') { p.callback([], false); return; } loadBars(p.callback); },
    subscribeBar: function (p) { startLive(st.sym, st.tf, p.callback); },
    unsubscribeBar: function () { stopLive(); }
  });

  // ── 그린 선(CloudStorage) ──────────────────────────────
  var key = function () { return 'd_' + st.sym; };
  function mine() { return chart.getOverlays({ groupId: 'mine' }); }
  function pack(list) {
    var items = list.map(function (o) { return [o.name, o.points.map(function (p) { return [p.timestamp, +(+p.value).toPrecision(8)]; })]; }).slice(-MAX_LINES);
    var s = JSON.stringify(items);
    while (s.length > MAX_VALUE && items.length) { items.shift(); s = JSON.stringify(items); }
    return s;
  }
  function saveDrawings() {
    var s = pack(mine());
    if (TG.cloud && TG.inTelegram) TG.cloud.set(key(), s, function (err) { if (err) local(s); });
    else local(s);
  }
  function local(s) { try { localStorage.setItem(DRAW_LOCAL + key(), s); } catch (e) { /* 무시 */ } }
  function draw(items) {
    chart.removeOverlay({ groupId: 'mine' });
    (items || []).forEach(function (it) {
      if (!Array.isArray(it) || ['segment', 'horizontalStraightLine', 'fibonacciLine'].indexOf(it[0]) < 0) return;
      chart.createOverlay(ov(it[0], it[1].map(function (p) { return { timestamp: p[0], value: p[1] }; })));
    });
  }
  function parse(s) { try { return JSON.parse(s || '[]'); } catch (e) { return []; } }
  function loadDrawings() {
    var k = key();
    if (TG.cloud && TG.inTelegram) TG.cloud.get([k], function (err, res) { draw(parse(err ? localGet(k) : res && res[k])); });
    else draw(parse(localGet(k)));
  }
  function localGet(k) { try { return localStorage.getItem(DRAW_LOCAL + k); } catch (e) { return null; } }
  function ov(name, points) {
    var o = { name: name, groupId: 'mine', onDrawEnd: function () { saveDrawings(); armed(null); }, onPressedMoveEnd: function () { saveDrawings(); }, onRemoved: function () { saveDrawings(); } };
    if (points) o.points = points;
    return o;
  }
  function armed(name) { Array.prototype.forEach.call($('draw').querySelectorAll('button'), function (b) { b.classList.toggle('armed', b.getAttribute('data-d') === name); }); }

  // ── 장중 수급 칸(12-28 결재 1-가) ───────────────────────
  var CB = 'https://api.exchange.coinbase.com/products/', BN_FAPI = 'https://fapi.binance.com';
  function getJSON(url, opt) { return fetch(url, opt).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); }); }
  function f(v, d, unit) { return v === null || v === undefined || !isFinite(v) ? '—' : (v >= 0 && unit === '%' ? '+' : '') + Number(v).toFixed(d) + (unit || ''); }
  var flowTimer = null;
  function flowRow(box, k, v) {
    var a = document.createElement('div'), kk = document.createElement('span'), vv = document.createElement('span');
    a.className = 'item'; kk.className = 'k'; vv.className = 'v mono'; kk.textContent = k; vv.textContent = v; a.appendChild(kk); a.appendChild(vv); box.appendChild(a);
  }
  function flowPanel() {
    var sym = st.sym, pair = sym + 'USDT';
    Promise.allSettled([
      getJSON(HL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }) }),
      getJSON(BN_FAPI + '/fapi/v1/premiumIndex?symbol=' + pair),
      getJSON(BN_FAPI + '/futures/data/openInterestHist?symbol=' + pair + '&period=5m&limit=13'),
      getJSON(CB + sym + '-USD/ticker')
    ]).then(function (r) {
      if (sym !== st.sym) return;
      var box = $('flow'); while (box.firstChild) box.removeChild(box.firstChild);
      var hl = null;
      if (r[0].status === 'fulfilled' && Array.isArray(r[0].value)) {
        var uni = (r[0].value[0] || {}).universe || [], i = uni.findIndex(function (u) { return u.name === sym; });
        hl = i >= 0 ? r[0].value[1][i] : null;
      }
      var bn = r[1].status === 'fulfilled' ? r[1].value : null, oi = r[2].status === 'fulfilled' ? r[2].value : null;
      var cb = r[3].status === 'fulfilled' ? r[3].value : null;
      flowRow(box, '펀딩 하이퍼리퀴드(1시간, 연환산)', hl ? f(+hl.funding * 100, 4, '%') + ' (' + f(TA.fundingAnnual(+hl.funding, 1), 1, '%') + ')' : '받지 못함');
      flowRow(box, '펀딩 바이낸스(직전, 8시간 기준 연환산)', bn ? f(+bn.lastFundingRate * 100, 4, '%') + ' (' + f(TA.fundingAnnual(+bn.lastFundingRate, 8), 1, '%') + ')' : '받지 못함');
      flowRow(box, '미결제약정 하이퍼리퀴드(' + sym + ')', hl ? Number(hl.openInterest).toLocaleString('ko-KR', { maximumFractionDigits: 0 }) : '받지 못함');
      flowRow(box, '미결제약정 바이낸스 1시간 변화', oi ? f(TA.oiChange(oi), 2, '%') : '받지 못함');
      flowRow(box, '마크−지수 괴리 바이낸스', bn ? f(TA.pct(+bn.markPrice, +bn.indexPrice), 3, '%') : '받지 못함');
      flowRow(box, '마크−오라클 괴리 하이퍼리퀴드', hl ? f(TA.pct(+hl.markPx, +hl.oraclePx), 3, '%') : '받지 못함');
      flowRow(box, '코인베이스 프리미엄(근사)', cb && bn ? f(TA.pct(+cb.price, +bn.indexPrice), 3, '%') : '받지 못함');
      $('flow-at').textContent = new Date().toLocaleTimeString('ko-KR', { hour12: false }) + ' 기준';
    });
  }
  function startFlow() { clearInterval(flowTimer); flowPanel(); flowTimer = setInterval(flowPanel, 30000); }

  // ── 버튼 ─────────────────────────────────────────────
  function pressed(id, attr, fn) { Array.prototype.forEach.call($(id).querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', fn(b.getAttribute('data-' + attr)) ? 'true' : 'false'); }); }
  function marks() { savePref(); pressed('syms', 's', function (v) { return v === st.sym; }); pressed('tfs', 't', function (v) { return v === st.tf; }); }
  function setPeriod() { marks(); chart.setPeriod({ type: TF[st.tf][0], span: TF[st.tf][1] }); }
  $('syms').addEventListener('click', function (e) { var v = e.target.getAttribute && e.target.getAttribute('data-s'); if (v && v !== st.sym) { st.sym = v; marks(); chart.setSymbol({ ticker: v, pricePrecision: PREC[v], volumePrecision: 2 }); startFlow(); } });
  $('tfs').addEventListener('click', function (e) { var v = e.target.getAttribute && e.target.getAttribute('data-t'); if (v && v !== st.tf) { st.tf = v; setPeriod(); } });
  $('inds').addEventListener('click', function (e) { var v = e.target.getAttribute && e.target.getAttribute('data-i'); if (v) { st.ind[v] = !st.ind[v]; savePref(); applyInd(); } });
  $('draw').addEventListener('click', function (e) {
    var v = e.target.getAttribute && e.target.getAttribute('data-d'); if (!v) return;
    if (v === 'undo') { var l = mine(); if (l.length) chart.removeOverlay({ id: l[l.length - 1].id }); saveDrawings(); return; }
    if (v === 'clear') { chart.removeOverlay({ groupId: 'mine' }); saveDrawings(); return; }
    if (v === 'png') {
      var url = chart.getConvertPictureUrl(true, 'png', document.documentElement.classList.contains('dark') ? '#0B1220' : '#FFFFFF');
      $('shot').src = url; $('shot-link').href = url; $('shot-link').download = 'rema-desk-' + st.sym + '-' + st.tf + '.png'; $('shot-card').hidden = false; return;
    }
    armed(v); chart.createOverlay(ov(v));
  });
  $('shot-close').addEventListener('click', function () { $('shot-card').hidden = true; });

  chart.setSymbol({ ticker: st.sym, pricePrecision: PREC[st.sym], volumePrecision: 2 });
  applyInd();
  setPeriod();
  startFlow();
  window.addEventListener('resize', function () { chart.resize(); });
})();
