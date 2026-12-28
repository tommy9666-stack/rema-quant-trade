/* Rema Market Desk 지표 계산(12-28 대표 결재 P8-2) — 봇과 같은 식(시험: tests/test_market_desk.py가 node로 파이썬과 대조)
   EMA = pandas ewm(span, adjust=False) · RSI 14 / ATR 14 = Wilder(ewm alpha 1/14, adjust=False, min_periods 14) —
   chart_mtf.prep·technique_view.rsi_series와 같음 · MACD 12·26·9 = technique_view.macd_series · 볼린저 20·2 = 모표준편차(ddof 0)
   값이 없는 자리는 null. 네트워크·저장소 접근 없음(계산만). */
(function (root) {
  'use strict';

  function ema(xs, span) {
    var a = 2 / (span + 1), out = [], prev = null;
    for (var i = 0; i < xs.length; i++) {
      var v = xs[i];
      if (v === null || v === undefined || isNaN(v)) { out.push(prev); continue; }
      prev = prev === null ? v : a * v + (1 - a) * prev;
      out.push(prev);
    }
    return out;
  }

  // pandas ewm(alpha, adjust=False, min_periods=n): 처음 숫자부터 쌓고, 숫자가 n개 모이기 전엔 null
  function wilder(xs, n) {
    var a = 1 / n, out = [], prev = null, seen = 0;
    for (var i = 0; i < xs.length; i++) {
      var v = xs[i];
      if (v === null || isNaN(v)) { out.push(seen >= n ? prev : null); continue; }
      prev = prev === null ? v : a * v + (1 - a) * prev;
      seen += 1;
      out.push(seen >= n ? prev : null);
    }
    return out;
  }

  function rsi(closes, n) {
    n = n || 14;
    var gain = [null], loss = [null];
    for (var i = 1; i < closes.length; i++) {
      var d = closes[i] - closes[i - 1];
      gain.push(d > 0 ? d : 0);
      loss.push(d < 0 ? -d : 0);
    }
    var g = wilder(gain, n), l = wilder(loss, n);
    return g.map(function (gv, i) {
      var lv = l[i];
      if (gv === null || lv === null) return null;
      return lv > 0 ? 100 - 100 / (1 + gv / lv) : 100;
    });
  }

  function macd(closes) {
    var f = ema(closes, 12), s = ema(closes, 26);
    var m = f.map(function (v, i) { return v - s[i]; }), sig = ema(m, 9);
    return { macd: m, signal: sig, hist: m.map(function (v, i) { return v - sig[i]; }) };
  }

  function boll(closes, n, k) {
    n = n || 20; k = k || 2;
    var mid = [], up = [], lo = [];
    for (var i = 0; i < closes.length; i++) {
      if (i < n - 1) { mid.push(null); up.push(null); lo.push(null); continue; }
      var w = closes.slice(i - n + 1, i + 1), m = 0, v = 0, j;
      for (j = 0; j < n; j++) m += w[j];
      m /= n;
      for (j = 0; j < n; j++) v += (w[j] - m) * (w[j] - m);
      var sd = Math.sqrt(v / n);
      mid.push(m); up.push(m + k * sd); lo.push(m - k * sd);
    }
    return { mid: mid, up: up, lo: lo };
  }

  function atr(highs, lows, closes, n) {
    n = n || 14;
    var tr = [];
    for (var i = 0; i < closes.length; i++) {
      var hl = highs[i] - lows[i];
      tr.push(i === 0 ? hl : Math.max(hl, Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1])));
    }
    return wilder(tr, n);
  }

  // 전일 고저(UTC 0시 기준 날짜) — 마지막 봉 날짜의 바로 앞 날짜. 봉 목록은 [{timestamp, high, low}]
  function prevDay(bars) {
    if (!bars.length) return null;
    var day = function (t) { return Math.floor(t / 86400000); };
    var today = day(bars[bars.length - 1].timestamp), hi = -Infinity, lo = Infinity, any = false;
    for (var i = 0; i < bars.length; i++) {
      if (day(bars[i].timestamp) === today - 1) { any = true; hi = Math.max(hi, bars[i].high); lo = Math.min(lo, bars[i].low); }
    }
    return any ? { high: hi, low: lo } : null;
  }

  // 장중 수급 칸(12-28 결재 1-가) — 공개 API 원값을 사람이 읽는 숫자로만 바꿈(판단·신호 없음)
  function fundingAnnual(rate, hours) {            // 한 번 정산 비율 → 연환산 %(단순 곱, 복리 아님)
    if (rate === null || rate === undefined || !isFinite(rate) || !hours) return null;
    return rate * (24 / hours) * 365 * 100;
  }
  function pct(a, b) { return (isFinite(a) && isFinite(b) && b) ? (a / b - 1) * 100 : null; }
  function oiChange(hist) {                         // [{timestamp, sumOpenInterest}] → 처음 대비 마지막 %
    if (!hist || hist.length < 2) return null;
    var s = hist.slice().sort(function (x, y) { return x.timestamp - y.timestamp; });
    return pct(+s[s.length - 1].sumOpenInterest, +s[0].sumOpenInterest);
  }

  var api = { ema: ema, rsi: rsi, macd: macd, boll: boll, atr: atr, prevDay: prevDay, fundingAnnual: fundingAnnual, pct: pct, oiChange: oiChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RemaDeskTA = Object.freeze(api);
})(this);
