/* Frontier Kings Markets: read-only prices, news and buy/sell pressure.
   Sources: Tencent quote feed (stocks, forex), Binance public market data (crypto),
   DexScreener (pump.fun coins), GDELT (news). No trading, no wallets, no accounts. */
'use strict';

const VERSION = 12;

/* ---------- small helpers ---------- */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem('fkm_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('fkm_' + k, JSON.stringify(v)); } catch {} },
};
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fmtPrice(n, opts = {}) {
  if (n == null) return '—';
  const a = Math.abs(n);
  if (opts.fx) return n.toFixed(a >= 20 ? 3 : 5);
  if (a >= 1000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (a >= 1) return n.toFixed(2);
  if (a === 0) return '0';
  if (a >= 0.01) return n.toFixed(4);
  // tiny coin prices: 0.0₅1234
  const s = a.toFixed(20);
  const m = s.match(/^0\.(0+)(\d{4})/);
  if (m && m[1].length >= 4) {
    const sub = String(m[1].length).split('').map((d) => '₀₁₂₃₄₅₆₇₈₉'[d]).join('');
    return (n < 0 ? '-' : '') + '0.0' + sub + m[2];
  }
  return n.toPrecision(4);
}
function fmtBig(n) {
  if (n == null) return '—';
  const a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (a >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return n.toFixed(0);
}
function fmtPct(p) {
  if (p == null) return '—';
  return (p > 0 ? '+' : '') + p.toFixed(2) + '%';
}
const dirClass = (p) => (p == null || Math.abs(p) < 0.005 ? 'flat' : p > 0 ? 'up' : 'down');
function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
const clockTime = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

async function getJSON(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Loads a script that defines global variables (the Tencent feed works this way).
function loadScript(url, charset) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    let done = false;
    const end = (ok) => { if (done) return; done = true; s.remove(); ok ? resolve() : reject(new Error('feed did not load')); };
    s.src = url;
    if (charset) s.charset = charset;
    s.onload = () => end(true);
    s.onerror = () => end(false);
    setTimeout(() => end(false), 15000);
    document.head.appendChild(s);
  });
}

/* ---------- buy / sell signal ---------- */
// share = fraction (0..1) of buying. basis says what it was measured from.
function sigClass(share) {
  if (share == null) return 'none';
  if (share >= 0.55) return 'buy';
  if (share <= 0.45) return 'sell';
  return 'mixed';
}
function sigLabel(share, basis) {
  if (share == null) return 'No signal';
  const c = sigClass(share);
  if (basis === 'price') return c === 'buy' ? 'Buyers ahead' : c === 'sell' ? 'Sellers ahead' : 'Even';
  if (c === 'buy') return 'Buying ' + Math.round(share * 100) + '%';
  if (c === 'sell') return 'Selling ' + Math.round((1 - share) * 100) + '%';
  return 'Mixed ' + Math.round(share * 100) + '/' + Math.round((1 - share) * 100);
}
function sigHTML(sig) {
  if (!sig || sig.share == null) return `<span class="sig none">${sig && sig.loading ? '…' : 'No signal'}</span>`;
  const c = sigClass(sig.share);
  const icon = c === 'buy' ? '▲' : c === 'sell' ? '▼' : '◆';
  return `<span class="sig ${c}">${icon} ${esc(sigLabel(sig.share, sig.basis))}</span>`;
}
function bigBar(share, leftLabel = 'Buying', rightLabel = 'Selling') {
  const b = Math.round(share * 100);
  return `<div class="bigbar"><i style="width:${b}%"></i></div>
    <div class="bb-legend"><span class="up">${leftLabel} ${b}%</span><span class="down">${rightLabel} ${100 - b}%</span></div>`;
}

/* ---------- sparkline ---------- */
function sparkSVG(values, up) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 2) return '';
  const min = Math.min(...v), max = Math.max(...v);
  const span = max - min || 1;
  const W = 300, H = 120, P = 6;
  const pts = v.map((y, i) => [P + (i * (W - 2 * P)) / (v.length - 1), P + (H - 2 * P) * (1 - (y - min) / span)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const col = up ? '#22c55e' : '#ef4444';
  const area = d + ` L${pts[pts.length - 1][0].toFixed(1)} ${H} L${pts[0][0].toFixed(1)} ${H} Z`;
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".25"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#g)"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

/* ---------- news (GDELT, one request every 5+ seconds) ---------- */
const NEWS_Q = {
  stocks: '("stock market" OR "Wall Street" OR Nasdaq OR "S&P 500" OR "Dow Jones" OR earnings) sourcelang:english',
  crypto: '(bitcoin OR ethereum OR cryptocurrency OR crypto) sourcelang:english',
  pump: '("pump fun" OR pumpfun OR memecoin OR "meme coin" OR memecoins) sourcelang:english',
  forex: '(forex OR "exchange rate" OR "US dollar" OR "currency market" OR "dollar index") sourcelang:english',
};
let gdeltChain = Promise.resolve();
let gdeltLast = 0;
const newsMem = {};
function gdelt(query, timespan = '2d') {
  const key = query + '|' + timespan;
  const hit = newsMem[key] || store.get('news_' + key, null);
  if (hit && Date.now() - hit.t < 15 * 60 * 1000) return Promise.resolve(hit.items);
  const job = gdeltChain.then(async () => {
    const wait = 5300 - (Date.now() - gdeltLast);
    if (wait > 0) await sleep(wait);
    gdeltLast = Date.now();
    const url = 'https://api.gdeltproject.org/api/v2/doc/doc?query=' + encodeURIComponent(query) +
      '&mode=artlist&format=json&maxrecords=40&sort=hybridrel&timespan=' + timespan;
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 10000);
    let text;
    try { const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); text = await r.text(); } finally { clearTimeout(to); }
    let data;
    try { data = JSON.parse(text); } catch {
      try { data = JSON.parse(text.replace(/\\(?!["\\/bfnrtu])/g, '\\\\')); } catch { throw new Error(text.slice(0, 80) || 'news feed error'); }
    }
    const seen = new Set();
    const items = (data.articles || []).filter((a) => a && a.title && /^\d{8}T\d{6}Z$/.test(a.seendate || '')).filter((a) => {
      const k = (a.title || '').toLowerCase().replace(/\W+/g, ' ').trim().slice(0, 60);
      if (!k || seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 15).map((a) => ({
      title: a.title, url: a.url, domain: a.domain, img: a.socialimage,
      t: Date.UTC(+a.seendate.slice(0, 4), +a.seendate.slice(4, 6) - 1, +a.seendate.slice(6, 8), +a.seendate.slice(9, 11), +a.seendate.slice(11, 13)),
    }));
    const rec = { t: Date.now(), items };
    newsMem[key] = rec; store.set('news_' + key, rec);
    return items;
  });
  gdeltChain = job.catch(() => {});
  return job;
}
/* QuoteLinks: free stock news with CORS. Crypto and forex news come through the
   tickers of crypto and currency funds (IBIT, ETHA, UUP, FXE...), filtered by topic. */
const QL = 'https://api.quotelinks.com/v1/news/';
const qlMem = {};
let newsFresh = false;
async function qlNews(sym) {
  const key = 'ql_' + sym;
  const hit = qlMem[key] || store.get(key, null);
  if (!newsFresh && hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.items;
  const d = await getJSON(QL + encodeURIComponent(sym));
  const items = (d.items || []).filter((a) => a && a.title && /^https?:\/\//.test(a.url || '')).map((a) => ({
    title: a.title, url: a.url, domain: (a.publisher && (a.publisher.name || a.publisher.domain)) || '',
    img: a.image_url, t: Date.parse(a.published) || Date.now(), sent: a.sentiment && a.sentiment.label,
  }));
  const rec = { t: Date.now(), items };
  qlMem[key] = rec; store.set(key, rec);
  return items;
}
function mergeNews(lists, re, limit = 20) {
  const seen = new Set();
  return lists.flat().filter((n) => {
    if (!n || !n.title || (re && !re.test(n.title))) return false;
    const k = n.title.toLowerCase().replace(/\W+/g, ' ').trim().slice(0, 60);
    if (seen.has(k)) return false;
    seen.add(k); return true;
  }).sort((a, b) => b.t - a.t).slice(0, limit);
}
async function qlPool(syms, re) {
  const r = await Promise.allSettled(syms.map((x) => qlNews(x)));
  // at most 8 stories from each feed so one company doesn't fill the list
  const lists = r.filter((x) => x.status === 'fulfilled').map((x) => x.value.filter((n) => !re || re.test(n.title)).slice(0, 8));
  const all = mergeNews(lists, null);
  const recent = all.filter((n) => Date.now() - n.t < 21 * 86400000);
  return recent.length >= 5 ? recent : all;
}
async function withGdelt(items, query) {
  if (items.length >= 4) return items;
  try { return mergeNews([items, await gdelt(query, '2d')]); } catch (e) { if (items.length) return items; throw e; }
}
const CRYPTO_RE = /bitcoin|crypto|ether|solana|\bxrp\b|token|altcoin|blockchain|stablecoin|doge|\bbtc\b|\beth\b|defi|binance|coinbase|memecoin|tether/i;
const FX_RE = /dollar|\beuro\b|\byen\b|currenc|forex|\bpound\b|sterling|yuan|peso|franc|federal reserve|\bfed\b|rate cut|rate hike|treasur|exchange rate|\becb\b|bank of japan|bank of england|inflation|interest rate/i;
const PUMP_RE = /meme ?coin|pump\.?fun|pumpfun|solana|\bsol\b|bonk|dogwifhat/i;
const NEWS = {
  stocks: async () => withGdelt(mergeNews([await qlNews('latest')]), NEWS_Q.stocks),
  crypto: async () => withGdelt(await qlPool(['latest', 'IBIT', 'ETHA', 'COIN', 'MSTR'], CRYPTO_RE), NEWS_Q.crypto),
  forex: async () => withGdelt(await qlPool(['latest', 'UUP', 'FXE', 'FXY', 'TLT', 'SPY'], FX_RE), NEWS_Q.forex),
  pump: async () => {
    let items = [];
    try { items = await withGdelt(await qlPool(['BSOL', 'GSOL', 'IBIT', 'COIN', 'ETHA'], PUMP_RE), NEWS_Q.pump); } catch {}
    if (items.length >= 3) return items;
    return { items: mergeNews([items, await NEWS.crypto()]), note: 'There isn\'t much pump.fun news right now, so this includes the latest crypto news.' };
  },
};
// Stories about one thing, picked out of a wider pool. Falls back to the pool with a note.
async function pickNews(poolFn, re, what) {
  const r = await poolFn();
  const pool = Array.isArray(r) ? r : r.items;
  const mine = pool.filter((n) => re.test(n.title));
  if (mine.length >= 2) return mine;
  return { items: pool, note: `No recent stories name ${what}, so here is the latest from this market.` };
}

function newsHTML(res, emptyMsg = 'No recent stories found.') {
  const items = Array.isArray(res) ? res : res && res.items;
  const note = !Array.isArray(res) && res && res.note ? `<div class="hint" style="margin:0 2px 4px">${esc(res.note)}</div>` : '';
  if (!items || !items.length) return `<div class="empty">${esc(emptyMsg)}</div>`;
  return note + items.map((n) => {
    const img = n.img && /^https:\/\//.test(n.img) ? `<img src="${esc(n.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
    const href = /^https?:\/\//.test(n.url) ? n.url : '#';
    return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="${img ? '' : 'noimg'}">
      <div><div class="n-title">${esc(n.title)}</div><div class="n-meta">${esc(n.domain)} · ${ago(n.t)}${n.sent === 'positive' ? ' · <span class="up">positive</span>' : n.sent === 'negative' ? ' · <span class="down">negative</span>' : ''}</div></div>${img}</a>`;
  }).join('');
}

/* ---------- US market clock (New York time) ---------- */
const NY = 'America/New_York';
function nyParts(d = new Date()) {
  const o = {};
  new Intl.DateTimeFormat('en-US', { timeZone: NY, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' })
    .formatToParts(d).forEach((p) => { o[p.type] = p.value; });
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second, wd: o.weekday, ymd: `${o.year}-${o.month}-${o.day}` };
}
// "2026-12-23 16:00:01" in New York time -> epoch ms
function nyToMs(str) {
  const m = String(str).match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const p = nyParts(new Date(guess));
  const asNy = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
  return guess - (asNy - guess);
}
const NYSE_CLOSED = { '2026-01-01': "New Year's Day", '2026-01-19': 'Martin Luther King Jr. Day', '2026-02-16': "Presidents' Day", '2026-04-03': 'Good Friday', '2026-05-25': 'Memorial Day', '2026-06-19': 'Juneteenth', '2026-07-03': 'Independence Day', '2026-09-07': 'Labor Day', '2026-11-26': 'Thanksgiving', '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day", '2027-01-18': 'Martin Luther King Jr. Day', '2027-02-15': "Presidents' Day", '2027-03-26': 'Good Friday', '2027-05-31': 'Memorial Day', '2027-06-18': 'Juneteenth', '2027-07-05': 'Independence Day', '2027-09-06': 'Labor Day', '2027-11-25': 'Thanksgiving', '2027-12-24': 'Christmas Day' };
const NYSE_EARLY = { '2026-11-27': 1, '2026-12-24': 1, '2027-11-26': 1 }; // regular session ends 1:00 PM
// state: open | pre | after | overnight | closed
function marketState(d = new Date()) {
  const p = nyParts(d);
  const t = p.h * 60 + p.mi;
  const holiday = NYSE_CLOSED[p.ymd];
  const early = NYSE_EARLY[p.ymd];
  const weekend = p.wd === 'Sat' || (p.wd === 'Sun' && t < 20 * 60) || (p.wd === 'Fri' && t >= 20 * 60);
  if (weekend) return { state: 'closed', label: 'Market closed for the weekend' };
  if (holiday && t < 20 * 60) return { state: 'closed', label: 'Market closed for ' + holiday };
  if (t >= 20 * 60) {
    const next = nyParts(new Date(d.getTime() + 6 * 3600 * 1000));
    if (NYSE_CLOSED[next.ymd]) return { state: 'closed', label: 'Market closed for ' + NYSE_CLOSED[next.ymd] };
  }
  const close = early ? 13 * 60 : 16 * 60, afterEnd = early ? 17 * 60 : 20 * 60;
  if (t >= 9 * 60 + 30 && t < close && !holiday) return { state: 'open', label: early ? 'Market open, closes early at 1:00 PM ET' : 'Market open' };
  if (t >= 4 * 60 && t < 9 * 60 + 30) return { state: 'pre', label: 'Pre-market trading' + (early ? ' (closes early at 1:00 PM ET today)' : '') };
  if (t >= close && t < afterEnd) return { state: 'after', label: 'After-hours trading' };
  if (t >= afterEnd && t < 20 * 60) {
    const next = nyParts(new Date(d.getTime() + 8 * 3600 * 1000));
    return { state: 'closed', label: NYSE_CLOSED[next.ymd] ? 'Market closed for ' + NYSE_CLOSED[next.ymd] : 'Market closed until 8:00 PM ET' };
  }
  return { state: 'overnight', label: 'Overnight trading' };
}

/* ---------- STOCKS (Tencent quote feed) ---------- */
const STOCK_DEFAULT = ['INX', 'IXIC', 'DJI', 'AAPL', 'NVDA', 'MSFT', 'TSLA', 'AMZN', 'GOOGL', 'META', 'AMD', 'PLTR'];
const INDEX_NAMES = { INX: 'S&P 500', IXIC: 'Nasdaq Composite', DJI: 'Dow Jones' };
const tencentVar = (code) => 'v_' + code.replace(/\./g, '_');

async function tencentQuotes(codes) {
  codes.forEach((c) => { window[tencentVar(c)] = undefined; });
  await loadScript('https://qt.gtimg.cn/q=' + codes.join(',') + '&_=' + Date.now(), 'gbk');
  const out = {};
  codes.forEach((c) => {
    const raw = window[tencentVar(c)];
    if (typeof raw === 'string' && raw.split('~').length > 20) out[c] = raw.split('~');
  });
  return out;
}

function parseStock(sym, f) {
  const price = num(f[3]), prev = num(f[4]);
  return {
    sym, isIndex: !!INDEX_NAMES[sym],
    name: INDEX_NAMES[sym] || f[46] || f[1] || sym,
    code: f[2] || sym, price, prev, open: num(f[5]), vol: num(f[6]),
    chg: num(f[31]), pct: num(f[32]), high: num(f[33]), low: num(f[34]),
    time: f[30] || '', mcap: num(f[45]) != null ? num(f[45]) * 1e8 : null,
    hi52: num(f[48]), lo52: num(f[49]), pe: num(f[39]),
  };
}

// Today's minute bars: "HHMM price cumulativeVolume"
let tjSeq = 0;
async function tencentJSON(base) {
  try { return await getJSON(base + '&_=' + Date.now(), 12000); } catch {
    const varName = 'fkm_tj_' + (++tjSeq);
    window[varName] = undefined;
    await loadScript(base + '&_var=' + varName + '&r=' + Date.now());
    const v = window[varName];
    try { delete window[varName]; } catch {}
    return v;
  }
}
async function tencentMinutes(code) {
  const qcode = 'us' + code;
  const data = await tencentJSON('https://web.ifzq.gtimg.cn/appstock/app/UsMinute/query?code=' + encodeURIComponent(qcode));
  const node = data && data.data && (data.data[qcode] || Object.values(data.data)[0]);
  const rows = node && node.data && node.data.data;
  const pd = node && node.pandata;
  const pan = pd && num(pd.last) ? { price: num(pd.last), chg: num(pd.netchange), pct: num(pd.pct), time: pd.time || '', tag: pd.tag || '' } : null;
  if (!Array.isArray(rows) || rows.length < 2) return { rows: null, pan };
  return { date: node.data.date, rows: rows.map((r) => { const [t, p, v] = String(r).split(' '); return { t, p: num(p), v: num(v) }; }).filter((r) => r.p != null), pan };
}
function extLabel(pan) {
  if (!pan) return '';
  const h = +String(pan.time).slice(11, 13);
  if (pan.tag === 'pre' || (h >= 4 && h < 10)) return 'Pre-market';
  if (h >= 20 || h < 4) return 'Overnight';
  return 'After hours';
}

// Tick rule: volume in a minute that closed higher counts as buying, lower as selling,
// unchanged keeps the last direction.
function tickRule(mins) {
  let buy = 0, sell = 0, dir = 0, lastVol = 0, lastP = mins[0].p;
  for (let i = 0; i < mins.length; i++) {
    const m = mins[i];
    const vol = Math.max(0, (m.v ?? 0) - lastVol);
    lastVol = Math.max(lastVol, m.v ?? 0);
    // skip the opening bar and the 4:00 PM closing auction, whose big prints would swamp the rest
    if (i > 0 && !(m.t >= '1600')) {
      if (m.p > lastP) dir = 1; else if (m.p < lastP) dir = -1;
      if (dir > 0) buy += vol; else if (dir < 0) sell += vol; else { buy += vol / 2; sell += vol / 2; }
    }
    lastP = m.p;
  }
  const tot = buy + sell;
  return tot > 0 ? { share: buy / tot, buy, sell } : null;
}

const stocks = {
  key: 'stocks', title: 'My stocks', newsTitle: 'Stock market news', items: [], sig: {}, mins: {}, pan: {}, prev: {}, flash: {}, err: '', quickAdd: true,
  list() { return store.get('stocks', STOCK_DEFAULT); },
  async load() {
    const syms = this.list();
    const q = await tencentQuotes(syms.map((s) => 'us' + s));
    const items = syms.filter((s) => q['us' + s]).map((s) => parseStock(s, q['us' + s]));
    items.forEach((it) => {
      const old = this.prev[it.sym];
      if (old != null && it.price != null && old !== it.price) this.flash[it.sym] = { dir: it.price > old ? 'up' : 'down', t: Date.now() };
      this.prev[it.sym] = it.price;
    });
    this.items = items;
    this.lastLoad = Date.now();
    this.err = this.items.length ? '' : 'Stock prices did not load.';
    this.hint = '';
  },
  // minute bars (for buy/sell and the chart) plus the extended-hours price
  async loadOne(it) {
    const r = await tencentMinutes(it.code);
    if (r.pan) this.pan[it.sym] = r.pan;
    if (r.rows) {
      const tr = tickRule(r.rows);
      this.mins[it.sym] = { t: Date.now(), m: r.rows, date: r.date };
      this.sig[it.sym] = tr ? { share: tr.share, basis: 'volume', buy: tr.buy, sell: tr.sell } : null;
    } else this.mins[it.sym] = { t: Date.now(), m: this.mins[it.sym]?.m };
  },
  async loadSignals() {
    if (this.sigBusy) return;
    this.sigBusy = true;
    try {
      for (const it of this.items) {
        const cached = this.mins[it.sym];
        if (cached && Date.now() - cached.t < 60000) continue;
        try { await this.loadOne(it); } catch { this.sig[it.sym] = priceSignal(it.price, it.low, it.high, it.prev); this.mins[it.sym] = { t: Date.now(), m: null }; }
        if (tab === 'stocks') render(true);
      }
    } finally { this.sigBusy = false; }
  },
  // outside regular hours: refresh one stock's extended price per second, in turn
  rr: 0,
  async tickExtended() {
    const list = this.items.filter((i) => !i.isIndex);
    if (!list.length || this.extBusy) return;
    this.extBusy = true;
    const open = openId && openId.tab === 'stocks' && list.find((i) => i.sym === openId.id);
    const it = open && (CH.on || this.rr % 2 === 0) ? open : list[this.rr % list.length];
    this.rr++;
    try { await this.loadOne(it); } catch {} finally { this.extBusy = false; }
  },
  row(it) {
    const ms = marketState();
    const pan = this.pan[it.sym];
    const showExt = !it.isIndex && pan && ms.state !== 'open' && Date.now() - (nyToMs(pan.time) || 0) < 20 * 3600 * 1000;
    const f = this.flash[it.sym];
    return rowHTML({
      id: it.sym, logo: it.isIndex ? '◎' : it.sym.slice(0, 4), sym: it.isIndex ? it.name : it.sym,
      tag: it.isIndex ? 'Index' : '', name: it.isIndex ? it.sym : it.name,
      price: fmtPrice(it.price), pct: it.pct, sig: this.sig[it.sym] || { loading: true },
      ext: showExt ? `${extLabel(pan)} ${fmtPrice(pan.price)} <span class="${dirClass(pan.pct)}">${fmtPct(pan.pct)}</span>` : '',
      flash: f && Date.now() - f.t < 1200 ? f.dir : '',
    });
  },
  status() {
    const ms = marketState();
    const ago = this.lastLoad ? Math.round((Date.now() - this.lastLoad) / 1000) : null;
    const lt = this.items.find((i) => !i.isIndex);
    const lastTrade = lt ? nyToMs(lt.time) : null;
    let detail;
    if (ms.state === 'open') detail = 'Prices update every second' + (lastTrade ? ` · last trade ${new Date(lastTrade).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : '');
    else if (ms.state === 'closed') detail = 'Showing the last prices' + (lt ? ` from ${lt.time.slice(5, 16)} ET` : '');
    else detail = 'Big price = last close · small line = live ' + (ms.state === 'pre' ? 'pre-market' : ms.state === 'after' ? 'after-hours' : 'overnight') + ' price';
    const dot = ms.state === 'closed' ? 'off' : ms.state === 'open' ? 'on' : 'ext';
    return `<span class="live ${dot}"></span><b>${esc(ms.label)}</b> · ${esc(detail)}${ago != null && ago > 15 ? ` · <span class="down">no update for ${ago}s</span>` : ''}`;
  },
  detail(id) {
    const it = this.items.find((i) => i.sym === id); if (!it) return '';
    const s = this.sig[id];
    const mins = this.mins[id]?.m;
    const chart = '<div data-keep="chart" class="rh-slot"></div>';
    const sigBox = s && s.share != null
      ? (s.basis === 'volume'
        ? `<div class="box"><h3>${sigHTML(s)} Buying vs selling today</h3>${bigBar(s.share)}
            <p>${fmtBig(s.buy)} shares traded in minutes when the price ticked up, ${fmtBig(s.sell)} when it ticked down (regular hours, not counting the opening and closing auctions). This is an estimate from minute-by-minute price and volume, not real order data.</p></div>`
        : priceBox(s, it))
      : '<div class="box"><h3>Buying vs selling</h3><p>No trading data yet today.</p></div>';
    const yq = it.isIndex ? { INX: '%5EGSPC', IXIC: '%5EIXIC', DJI: '%5EDJI' }[it.sym] : encodeURIComponent(it.sym);
    return `<div class="d-head"><div class="logo">${esc(it.isIndex ? '◎' : it.sym.slice(0, 4))}</div>
        <div><div class="d-title">${esc(it.isIndex ? it.name : it.sym)}</div><div class="d-sub">${esc(it.isIndex ? 'Index' : it.name)}</div></div></div>
      <div class="d-price">${fmtPrice(it.price)} <span class="d-chg ${dirClass(it.pct)}">${it.chg != null ? (it.chg > 0 ? '+' : '') + it.chg.toFixed(2) : ''} (${fmtPct(it.pct)})</span></div>
      <div class="d-sub">Last trade ${esc(it.time.slice(5, 19))} New York time</div>
      ${!it.isIndex && this.pan[id] ? `<div class="box"><h3>${esc(extLabel(this.pan[id]))}: ${fmtPrice(this.pan[id].price)} <span class="${dirClass(this.pan[id].pct)}">${this.pan[id].chg != null ? (this.pan[id].chg > 0 ? '+' : '') + this.pan[id].chg.toFixed(2) : ''} (${fmtPct(this.pan[id].pct)})</span></h3><p>Trade at ${esc(String(this.pan[id].time).slice(5, 19))} New York time, compared with the last close. ${marketState().state === 'open' ? '' : 'While this sheet is open, it refreshes about every second.'}</p></div>` : ''}
      ${chart}${sigBox}
      <div class="stats">
        ${stat('Open', fmtPrice(it.open))}${stat('Previous close', fmtPrice(it.prev))}
        ${stat('Day high', fmtPrice(it.high))}${stat('Day low', fmtPrice(it.low))}
        ${it.isIndex ? '' : stat('Volume', fmtBig(it.vol)) + stat('Market cap', it.mcap ? '$' + fmtBig(it.mcap) : '—')}
        ${stat('52-week high', fmtPrice(it.hi52))}${stat('52-week low', fmtPrice(it.lo52))}
      </div>
      <div class="links"><a href="https://finance.yahoo.com/quote/${yq}" target="_blank" rel="noopener">Chart on Yahoo Finance ↗</a></div>
      ${newsSection(async () => {
        const items = await qlNews(it.isIndex ? { INX: 'SPY', IXIC: 'QQQ', DJI: 'DIA' }[it.sym] : it.sym);
        if (items.length) return mergeNews([items], null, 15);
        return gdelt(`"${cleanCompany(it.name)}" (stock OR shares) sourcelang:english`, '7d');
      })}`;
  },
  normalize(s) { return s.trim().toUpperCase().replace(/^\$/, '').replace(/[^A-Z0-9.\-]/g, ''); },
  async validate(sym) { const q = await tencentQuotes(['us' + sym]); return !!q['us' + sym]; },
};
function cleanCompany(n) {
  return String(n).replace(/,?\s+(Inc\.?|Corp\.?|Corporation|Incorporated|Ltd\.?|plc|N\.V\.|S\.A\.|Holdings?|Co\.?|Company|Class [A-C]|Platforms|Technologies)\b/gi, '').replace(/[",]/g, '').trim() || n;
}

// Price-only estimate: where the price sits in today's range, nudged by the day's direction.
function priceSignal(price, low, high, prev) {
  if (price == null || low == null || high == null || high <= low) return null;
  let pos = (price - low) / (high - low);
  if (prev) pos = pos * 0.7 + (price >= prev ? 0.3 : 0);
  return { share: Math.min(1, Math.max(0, pos)), basis: 'price', pos: (price - low) / (high - low) };
}
function priceBox(s, it) {
  const pos = Math.round((s.pos ?? s.share) * 100);
  return `<div class="box"><h3>${sigHTML(s)} Who's ahead today</h3>
    <div class="range"><i style="left:calc(${pos}% - 2px)"></i></div>
    <div class="bb-legend"><span>Low ${fmtPrice(it.low, it.fx ? { fx: true } : {})}</span><span>High ${fmtPrice(it.high, it.fx ? { fx: true } : {})}</span></div>
    <p>The price is ${pos}% of the way from today's low to today's high and ${it.price >= it.prev ? 'above' : 'below'} yesterday's close. ${it.fx ? 'Forex has no public buy/sell volume, so this' : 'This'} sign comes from price movement only.</p></div>`;
}
const reEsc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function ccyRe(a, b) {
  const word = { USD: 'dollar|fed\\b|federal reserve', EUR: 'euro|ecb', GBP: 'pound|sterling|bank of england', JPY: 'yen|bank of japan', CHF: 'franc|swiss', AUD: 'aussie|australia', CAD: 'loonie|canad', NZD: 'kiwi|new zealand', MXN: 'peso|mexic', CNY: 'yuan|china' };
  const parts = [a, b].map((c) => word[c] || reEsc(c));
  return new RegExp(parts.join('|'), 'i');
}
const stat = (label, val) => `<div class="stat"><b>${val}</b><span>${esc(label)}</span></div>`;

/* ---------- CRYPTO (Binance public market data) ---------- */
const CRYPTO_DEFAULT = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA', 'TRX', 'AVAX', 'LINK', 'SUI', 'LTC'];
const CRYPTO_NAMES = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP', BNB: 'BNB', DOGE: 'Dogecoin', ADA: 'Cardano', TRX: 'TRON', AVAX: 'Avalanche', LINK: 'Chainlink', SUI: 'Sui', LTC: 'Litecoin', DOT: 'Polkadot', SHIB: 'Shiba Inu', PEPE: 'Pepe', TON: 'Toncoin', BCH: 'Bitcoin Cash', XLM: 'Stellar', HBAR: 'Hedera', UNI: 'Uniswap', NEAR: 'NEAR', APT: 'Aptos', ARB: 'Arbitrum', OP: 'Optimism', BONK: 'Bonk', WIF: 'dogwifhat', TRUMP: 'Official Trump', PENGU: 'Pudgy Penguins', AAVE: 'Aave', ONDO: 'Ondo', ENA: 'Ethena', HYPE: 'Hyperliquid' };
const BN = 'https://data-api.binance.vision/api/v3';

const cryptoTab = {
  key: 'crypto', title: 'Crypto', newsTitle: 'Crypto news', items: [], sig: {}, kl: {}, err: '',
  list() { return store.get('crypto', CRYPTO_DEFAULT); },
  async load() {
    const syms = this.list();
    const pairs = syms.map((s) => s + 'USDT');
    try {
      const data = await getJSON(BN + '/ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(pairs)));
      const by = Object.fromEntries(data.map((d) => [d.symbol, d]));
      this.items = syms.filter((s) => by[s + 'USDT']).map((s) => {
        const d = by[s + 'USDT'];
        return { sym: s, name: CRYPTO_NAMES[s] || s, price: num(d.lastPrice), pct: num(d.priceChangePercent), chg: num(d.priceChange),
          high: num(d.highPrice), low: num(d.lowPrice), qvol: num(d.quoteVolume), trades: d.count, src: 'Binance' };
      });
      this.err = '';
      this.hint = 'Live prices in USD (Tether). Buy/sell is the share of the last 24 hours\' trading volume that came from buyers.';
    } catch (e) {
      // Backup: CoinGecko prices only.
      const ids = await getJSON('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&symbols=' + syms.join(',').toLowerCase() + '&price_change_percentage=24h');
      this.items = syms.map((s) => ids.find((c) => c.symbol.toUpperCase() === s)).filter(Boolean).map((c) => ({
        sym: c.symbol.toUpperCase(), name: c.name, price: c.current_price, pct: c.price_change_percentage_24h, chg: c.price_change_24h,
        high: c.high_24h, low: c.low_24h, qvol: c.total_volume, img: c.image, src: 'CoinGecko',
      }));
      this.hint = 'Prices from CoinGecko. The buy/sell feed is not reachable right now.';
    }
  },
  async loadSignals() {
    if (!this.items.length || this.items[0].src !== 'Binance') return;
    await Promise.all(this.items.map(async (it) => {
      const c = this.kl[it.sym];
      if (c && Date.now() - c.t < 60000) return;
      try {
        const k = await getJSON(BN + '/klines?symbol=' + it.sym + 'USDT&interval=1h&limit=24');
        let qv = 0, tb = 0;
        k.forEach((r) => { qv += +r[7]; tb += +r[10]; });
        const last = k[k.length - 1];
        this.kl[it.sym] = { t: Date.now(), closes: k.map((r) => +r[4]) };
        this.sig[it.sym] = qv > 0 ? { share: tb / qv, basis: 'volume', buyUsd: tb, sellUsd: qv - tb,
          hour: +last[7] > 0 ? +last[10] / +last[7] : null } : null;
      } catch { this.sig[it.sym] = null; }
    }));
  },
  row(it) {
    return rowHTML({ id: it.sym, logo: it.sym.slice(0, 4), img: it.img, sym: it.sym, name: it.name, price: '$' + fmtPrice(it.price), pct: it.pct, sig: this.sig[it.sym] || (it.src === 'Binance' ? { loading: true } : null) });
  },
  detail(id) {
    const it = this.items.find((i) => i.sym === id); if (!it) return '';
    const s = this.sig[id];
    const k = this.kl[id];
    return `<div class="d-head"><div class="logo">${esc(it.sym.slice(0, 4))}</div>
        <div><div class="d-title">${esc(it.name)}</div><div class="d-sub">${esc(it.sym)} · ${esc(it.src)}</div></div></div>
      <div class="d-price">$${fmtPrice(it.price)} <span class="d-chg ${dirClass(it.pct)}">${fmtPct(it.pct)}</span></div>
      <div class="d-sub">Change over the last 24 hours</div>
      <div data-keep="chart" class="rh-slot"></div>
      ${s && s.share != null ? `<div class="box"><h3>${sigHTML(s)} Buying vs selling, 24 hours</h3>${bigBar(s.share)}
        <p>$${fmtBig(s.buyUsd)} was bought by traders taking the asking price and $${fmtBig(s.sellUsd)} was sold into the bid on Binance.${s.hour != null ? ` In the last hour, buying was ${Math.round(s.hour * 100)}%.` : ''}</p></div>`
        : '<div class="box"><h3>Buying vs selling</h3><p>The buy/sell feed is not reachable right now.</p></div>'}
      <div class="stats">${stat('24h high', '$' + fmtPrice(it.high))}${stat('24h low', '$' + fmtPrice(it.low))}${stat('24h volume', '$' + fmtBig(it.qvol))}${stat('Trades (24h)', it.trades ? fmtBig(it.trades) : '—')}</div>
      <div class="links"><a href="https://www.coingecko.com/en/search?query=${encodeURIComponent(it.name)}" target="_blank" rel="noopener">More on CoinGecko ↗</a></div>
      ${newsSection(async () => {
        const etf = { BTC: 'IBIT', ETH: 'ETHA' }[it.sym];
        if (etf) { try { const n = mergeNews([await qlNews(etf)], CRYPTO_RE, 15); if (n.length >= 3) return n; } catch {} }
        return pickNews(NEWS.crypto, new RegExp('\\b(' + reEsc(it.name) + '|' + reEsc(it.sym) + ')\\b', 'i'), it.name);
      })}`;
  },
  normalize(s) { return s.trim().toUpperCase().replace(/^\$/, '').replace(/USDT$/, '').replace(/[^A-Z0-9]/g, ''); },
  async validate(sym) { try { await getJSON(BN + '/ticker/price?symbol=' + sym + 'USDT'); return true; } catch { return false; } },
};

/* ---------- PUMP.FUN (DexScreener) ---------- */
const DS = 'https://api.dexscreener.com';
const pump = {
  key: 'pump', title: 'Pump.fun coins', newsTitle: 'Pump.fun & meme coin news', items: [], err: '', sort: store.get('pumpSort', 'volume'),
  async load() {
    const pinned = store.get('pumpPinned', []);
    const lists = await Promise.allSettled([DS + '/token-boosts/top/v1', DS + '/token-boosts/latest/v1', DS + '/token-profiles/latest/v1'].map((u) => getJSON(u)));
    const addrs = [...pinned];
    lists.forEach((r) => {
      if (r.status !== 'fulfilled' || !Array.isArray(r.value)) return;
      r.value.forEach((t) => {
        if (t.chainId === 'solana' && /pump$/.test(t.tokenAddress || '') && !addrs.includes(t.tokenAddress)) addrs.push(t.tokenAddress);
      });
    });
    const picked = addrs.slice(0, 30);
    if (!picked.length) throw new Error('No pump.fun coins in the feed right now.');
    const pairs = await getJSON(DS + '/tokens/v1/solana/' + picked.join(','));
    const best = {};
    (Array.isArray(pairs) ? pairs : []).forEach((p) => {
      const a = p.baseToken && p.baseToken.address;
      if (!a || !picked.includes(a)) return;
      if (!best[a] || (p.liquidity?.usd || 0) > (best[a].liquidity?.usd || 0)) best[a] = p;
    });
    this.items = Object.values(best).map((p) => {
      const tx = p.txns || {};
      const h1 = tx.h1 || {}, h24 = tx.h24 || {};
      const use = (h1.buys || 0) + (h1.sells || 0) >= 10 ? { ...h1, span: '1 hour' } : { ...h24, span: '24 hours' };
      const tot = (use.buys || 0) + (use.sells || 0);
      return {
        id: p.baseToken.address, sym: p.baseToken.symbol, name: p.baseToken.name, img: p.info?.imageUrl,
        price: num(p.priceUsd), pct: p.priceChange?.h24 ?? null, pc: p.priceChange || {}, vol: p.volume || {}, tx,
        mcap: p.marketCap ?? p.fdv ?? null, liq: p.liquidity?.usd ?? null, created: p.pairCreatedAt, dex: p.dexId, url: p.url,
        pinned: pinned.includes(p.baseToken.address),
        sig: tot > 0 ? { share: use.buys / tot, basis: 'trades', buys: use.buys, sells: use.sells, span: use.span } : null,
      };
    });
    this.applySort();
    this.err = '';
    this.hint = 'Trending pump.fun coins on Solana from DexScreener. Buy/sell counts buy and sell trades in the last hour. Meme coins are very risky.';
  },
  applySort() {
    const by = { volume: (a, b) => (b.vol.h24 || 0) - (a.vol.h24 || 0), gainers: (a, b) => (b.pct ?? -1e9) - (a.pct ?? -1e9), newest: (a, b) => (b.created || 0) - (a.created || 0), buying: (a, b) => (b.sig?.share ?? -1) - (a.sig?.share ?? -1) };
    this.items.sort((a, b) => (b.pinned - a.pinned) || by[this.sort](a, b));
  },
  actions() {
    return ['volume', 'gainers', 'newest', 'buying'].map((s) => `<button type="button" class="chip ${this.sort === s ? 'on' : ''}" data-sort="${s}">${{ volume: 'Volume', gainers: 'Gainers', newest: 'Newest', buying: 'Most buying' }[s]}</button>`).join('');
  },
  row(it) {
    return rowHTML({ id: it.id, logo: (it.sym || '?').slice(0, 4), img: it.img, sym: it.sym, tag: it.pinned ? '★' : (it.dex === 'pumpfun' ? 'Bonding' : ''), name: it.name + ' · MC $' + fmtBig(it.mcap), price: '$' + fmtPrice(it.price), pct: it.pct, sig: it.sig });
  },
  detail(id) {
    const it = this.items.find((i) => i.id === id); if (!it) return '';
    const s = it.sig;
    const tf = (k, lab) => `<div><b class="${dirClass(it.pc[k])}">${fmtPct(it.pc[k] ?? null)}</b>${lab}</div>`;
    const txl = (k, lab) => { const t = it.tx[k] || {}; return `<div><b><span class="up">${fmtBig(t.buys ?? 0)}</span> / <span class="down">${fmtBig(t.sells ?? 0)}</span></b>${lab}</div>`; };
    const pinned = store.get('pumpPinned', []).includes(it.id);
    return `<div class="d-head"><div class="logo">${it.img ? `<img src="${esc(it.img)}" alt="" referrerpolicy="no-referrer">` : esc((it.sym || '').slice(0, 4))}</div>
        <div><div class="d-title">${esc(it.name)}</div><div class="d-sub">$${esc(it.sym)} · ${it.dex === 'pumpfun' ? 'still on the pump.fun bonding curve' : 'graduated, trading on ' + esc(it.dex)}</div></div></div>
      <div class="d-price">$${fmtPrice(it.price)} <span class="d-chg ${dirClass(it.pct)}">${fmtPct(it.pct)}</span></div>
      <div class="d-sub">24-hour change${it.created ? ' · pair made ' + ago(it.created) : ''}</div>
      <div class="box"><h3>Price change</h3><div class="tf">${tf('m5', '5 min')}${tf('h1', '1 hour')}${tf('h6', '6 hours')}${tf('h24', '24 hours')}</div></div>
      ${s ? `<div class="box"><h3>${sigHTML(s)} Buys vs sells, ${esc(s.span)}</h3>${bigBar(s.share, 'Buys', 'Sells')}
        <p>${s.buys.toLocaleString('en-US')} buy trades and ${s.sells.toLocaleString('en-US')} sell trades. This counts trades, not dollars, so a few big sells can outweigh many small buys.</p>
        <div class="tf">${txl('m5', '5 min')}${txl('h1', '1 hour')}${txl('h6', '6 hours')}${txl('h24', '24 hours')}</div></div>` : ''}
      <div class="stats">${stat('Market cap', '$' + fmtBig(it.mcap))}${stat('Liquidity', '$' + fmtBig(it.liq))}${stat('Volume 1h', '$' + fmtBig(it.vol.h1 ?? null))}${stat('Volume 24h', '$' + fmtBig(it.vol.h24 ?? null))}</div>
      <div class="links">
        ${/^https:\/\/dexscreener\.com\//.test(it.url || '') ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">Chart on DexScreener ↗</a>` : ''}
        <button type="button" class="btn" data-pin="${esc(it.id)}">${pinned ? '★ Unpin' : '☆ Pin to top'}</button>
      </div>
      <div class="d-sub" style="word-break:break-all">Coin address: ${esc(it.id)}</div>
      ${newsSection(async () => {
        const name = String(it.name).replace(/"/g, '');
        if (name.length < 4) return [];
        try { return await gdelt(`"${name}" (memecoin OR solana OR crypto) sourcelang:english`, '7d'); } catch { return []; }
      }, 'No news stories mention this coin. That is normal for most pump.fun coins.')}`;
  },
};

/* ---------- FOREX (Tencent quote feed) ---------- */
const FX_DEFAULT = ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'NZDUSD', 'EURJPY', 'GBPJPY'];
const CCY = { USD: 'US dollar', EUR: 'euro', GBP: 'British pound', JPY: 'Japanese yen', CHF: 'Swiss franc', AUD: 'Australian dollar', CAD: 'Canadian dollar', NZD: 'New Zealand dollar', MXN: 'Mexican peso', CNY: 'Chinese yuan', HKD: 'Hong Kong dollar', SGD: 'Singapore dollar', SEK: 'Swedish krona', NOK: 'Norwegian krone', ZAR: 'South African rand', TRY: 'Turkish lira', INR: 'Indian rupee', BRL: 'Brazilian real', KRW: 'Korean won' };
const FLAG = { USD: '🇺🇸', EUR: '🇪🇺', GBP: '🇬🇧', JPY: '🇯🇵', CHF: '🇨🇭', AUD: '🇦🇺', CAD: '🇨🇦', NZD: '🇳🇿', MXN: '🇲🇽', CNY: '🇨🇳', HKD: '🇭🇰', SGD: '🇸🇬', SEK: '🇸🇪', NOK: '🇳🇴', ZAR: '🇿🇦', TRY: '🇹🇷', INR: '🇮🇳', BRL: '🇧🇷', KRW: '🇰🇷' };

const forex = {
  key: 'forex', title: 'Forex', newsTitle: 'Forex news', items: [], err: '',
  list() { return store.get('forex', FX_DEFAULT); },
  async load() {
    const syms = this.list();
    const q = await tencentQuotes(syms.map((s) => 'fx' + s));
    this.items = syms.filter((s) => q['fx' + s]).map((s) => {
      const f = q['fx' + s];
      const it = { sym: s, fx: true, base: s.slice(0, 3), quote: s.slice(3), price: num(f[3]), prev: num(f[6]), open: num(f[7]), high: num(f[8]), low: num(f[9]),
        bid: num(f[10]), ask: num(f[11]), chg: num(f[12]), pct: num(f[13]), hi52: num(f[19]), lo52: num(f[20]), time: f[5] || '' };
      it.sig = priceSignal(it.price, it.low, it.high, it.prev);
      return it;
    });
    this.err = this.items.length ? '' : 'Forex prices did not load.';
    this.hint = 'Live rates. Forex trades over the counter, so there is no public buy/sell volume: the sign here comes from price movement only.';
  },
  row(it) {
    return rowHTML({ id: it.sym, logo: (FLAG[it.base] || '') + (FLAG[it.quote] || '') || it.sym.slice(0, 3), sym: it.base + '/' + it.quote, name: (CCY[it.base] || it.base) + ' to ' + (CCY[it.quote] || it.quote), price: fmtPrice(it.price, { fx: true }), pct: it.pct, sig: it.sig });
  },
  detail(id) {
    const it = this.items.find((i) => i.sym === id); if (!it) return '';
    const fx = { fx: true };
    return `<div class="d-head"><div class="logo">${(FLAG[it.base] || '') + (FLAG[it.quote] || '')}</div>
        <div><div class="d-title">${esc(it.base + '/' + it.quote)}</div><div class="d-sub">1 ${esc(CCY[it.base] || it.base)} in ${esc(CCY[it.quote] || it.quote)}</div></div></div>
      <div class="d-price">${fmtPrice(it.price, fx)} <span class="d-chg ${dirClass(it.pct)}">${fmtPct(it.pct)}</span></div>
      ${it.sig ? priceBox(it.sig, it) : ''}
      <div class="stats">${stat('Bid', fmtPrice(it.bid, fx))}${stat('Ask', fmtPrice(it.ask, fx))}${stat('Open', fmtPrice(it.open, fx))}${stat('Previous close', fmtPrice(it.prev, fx))}${stat('Day high', fmtPrice(it.high, fx))}${stat('Day low', fmtPrice(it.low, fx))}${stat('52-week high', fmtPrice(it.hi52, fx))}${stat('52-week low', fmtPrice(it.lo52, fx))}</div>
      ${newsSection(() => pickNews(NEWS.forex, ccyRe(it.base, it.quote), (CCY[it.base] || it.base) + ' or ' + (CCY[it.quote] || it.quote)))}`;
  },
  normalize(s) { return s.trim().toUpperCase().replace(/[^A-Z]/g, ''); },
  async validate(sym) { if (sym.length !== 6) return false; const q = await tencentQuotes(['fx' + sym]); return !!q['fx' + sym]; },
};

/* ---------- candlestick chart (stocks and crypto) ---------- */
const IVS = ['1s', '1m', '5m', '15m', '30m', '1h', '1D', '1W'];
const IV_MS = { '1s': 1000, '1m': 60000, '5m': 300000, '15m': 900000, '30m': 1800000, '1h': 3600000, '1D': 86400000, '1W': 604800000 };
const IV_NAME = { '1s': '1-second', '1m': '1-minute', '5m': '5-minute', '15m': '15-minute', '30m': '30-minute', '1h': '1-hour', '1D': 'daily', '1W': 'weekly' };
const CH = { on: false, kind: '', id: '', iv: '5m', c: [], hover: null, src: '', seq: 0, cache: {} };
const TICKS = {}; // every price the app has seen for a stock this session: { t, p }
function addTick(sym, t, p) {
  if (p == null || !t) return;
  const a = TICKS[sym] || (TICKS[sym] = []);
  const last = a[a.length - 1];
  if (last && last.t === t && last.p === p) return;
  if (last && t < last.t) return;
  a.push({ t, p });
  if (a.length > 1200) a.splice(0, a.length - 1200);
}
const nyStamp = (s) => nyToMs(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}:00`);
const dayMs = (d) => Date.parse(d.slice(0, 10) + 'T16:00:00-05:00');
const nyMin = (ymd, hhmm) => nyToMs(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)} ${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}:00`);

// group price points into candles of `ms`
function bucket(points, ms) {
  const out = [];
  points.forEach((x) => {
    const b = Math.floor(x.t / ms) * ms;
    const last = out[out.length - 1];
    if (last && last.t === b) { last.h = Math.max(last.h, x.h ?? x.p); last.l = Math.min(last.l, x.l ?? x.p); last.c = x.c ?? x.p; }
    else out.push({ t: b, o: x.o ?? (last ? last.c : x.p), h: Math.max(x.h ?? x.p, x.o ?? x.p), l: Math.min(x.l ?? x.p, x.o ?? x.p), c: x.c ?? x.p });
  });
  return out;
}

async function stockCandles(it, iv) {
  const code = 'us' + it.code;
  if (iv === '1s') {
    return { c: bucket(TICKS[it.sym] || [], 1000), src: 'Built from the live price, checked once a second while this chart is open, so it fills in as you watch. A flat candle means no new trade that second.' };
  }
  if (iv === '1D' || iv === '1W') {
    const k = iv === '1D' ? 'day' : 'week';
    const d = await tencentJSON(`https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get?param=${encodeURIComponent(code)},${k},,,320,qfq`);
    const node = d && d.data && (d.data[code] || Object.values(d.data)[0]);
    const arr = node && (node['qfq' + k] || node[k]);
    if (!Array.isArray(arr) || arr.length < 2) throw new Error('no data');
    return { c: arr.map((b) => ({ t: dayMs(b[0]), o: num(b[1]), c: num(b[2]), h: num(b[3]), l: num(b[4]) })).filter((x) => x.c != null), src: `${IV_NAME[iv][0].toUpperCase() + IV_NAME[iv].slice(1)} candles from Tencent's quote service.` };
  }
  // minute sizes: real bars when Tencent has them, otherwise built from minute prices
  const m = { '1m': 'm1', '5m': 'm5', '15m': 'm15', '30m': 'm30', '1h': 'm60' }[iv];
  try {
    const d = await tencentJSON(`https://web.ifzq.gtimg.cn/appstock/app/kline/mkline?param=${encodeURIComponent(code)},${m},,320`);
    const node = d && d.data && (d.data[code] || Object.values(d.data)[0]);
    const arr = node && node[m];
    if (Array.isArray(arr) && arr.length > 5) {
      return { c: arr.map((b) => ({ t: nyStamp(String(b[0])) - IV_MS[iv], o: num(b[1]), c: num(b[2]), h: num(b[3]), l: num(b[4]) })).filter((x) => x.c != null && x.t), src: `${IV_NAME[iv][0].toUpperCase() + IV_NAME[iv].slice(1)} candles from Tencent's quote service.` };
    }
  } catch {}
  const d = await tencentJSON('https://web.ifzq.gtimg.cn/appstock/app/dayus/query?code=' + encodeURIComponent(code));
  const node = d && d.data && (d.data[code] || Object.values(d.data)[0]);
  const days = (node && Array.isArray(node.data) ? node.data : []).slice().reverse();
  const pts = [];
  days.forEach((day) => (day.data || []).forEach((r) => { const [t, p] = String(r).split(' '); if (num(p) != null) pts.push({ t: nyMin(String(day.date), t), p: num(p) }); }));
  if (pts.length < 2) throw new Error('no data');
  return { c: bucket(pts, IV_MS[iv]), src: `Built from minute-by-minute prices over the last 5 trading days. The free feed has no true highs and lows inside each minute, so wicks can be a little short.` };
}
async function cryptoCandles(it, iv, limit = 120) {
  const bi = { '1D': '1d', '1W': '1w' }[iv] || iv;
  const k = await getJSON(`${BN}/klines?symbol=${it.sym}USDT&interval=${bi}&limit=${limit}`);
  if (!Array.isArray(k) || !k.length) throw new Error('no data');
  return { c: k.map((r) => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4] })), src: `${IV_NAME[iv][0].toUpperCase() + IV_NAME[iv].slice(1)} candles from Binance, live.` };
}

function chartItem() { const m = TABS[CH.kind]; return m && m.items.find((i) => (i.sym || i.id) === CH.id); }
function mountChart(kind, id) {
  if (kind !== 'stocks' && kind !== 'crypto') { CH.on = false; return; }
  Object.assign(CH, { on: true, kind, id, c: [], hover: null, iv: store.get('candleIv_' + kind, '5m') });
  const slot = document.querySelector('#sheetBody [data-keep="chart"]');
  if (!slot) return;
  slot.innerHTML = `<div class="rh">
    <div class="rh-top"><div class="rh-price" id="rhPrice">…</div><div class="rh-chg" id="rhChg"></div></div>
    <div class="rh-ranges" id="rhRanges">${IVS.map((r) => `<button type="button" data-r="${r}" class="${r === CH.iv ? 'on' : ''}">${r}</button>`).join('')}</div>
    <div class="rh-plot" id="rhPlot"><div class="loading">Loading chart…</div></div>
    <div class="rh-when" id="rhWhen"></div><div class="rh-src" id="rhSrc"></div></div>`;
  slot.querySelector('#rhRanges').addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]'); if (!b) return;
    CH.iv = b.dataset.r; store.set('candleIv_' + CH.kind, CH.iv);
    slot.querySelectorAll('#rhRanges button').forEach((x) => x.classList.toggle('on', x === b));
    loadChart();
  });
  const plot = slot.querySelector('#rhPlot');
  const move = (e) => {
    const vis = visibleCandles();
    if (!vis.length) return;
    const r = plot.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - r.left, 0), r.width - 1);
    const n = vis.length, slots = CH.iv === '1s' ? Math.max(n, 60) : n;
    const i = Math.floor(x / (Math.max(r.width - 52, 1) / slots)) - (slots - n);
    CH.hover = Math.min(Math.max(i, 0), n - 1);
    drawChart();
  };
  plot.addEventListener('pointerdown', move);
  plot.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons || e.pressure > 0) move(e); });
  const end = () => { CH.hover = null; drawChart(); };
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => plot.addEventListener(ev, end));
  loadChart();
}
async function loadChart() {
  const seq = ++CH.seq;
  const it = chartItem();
  if (!it) return;
  const key = CH.kind + CH.id + CH.iv;
  const plot = document.getElementById('rhPlot');
  const hit = CH.cache[key];
  if (CH.iv !== '1s' && hit && Date.now() - hit.t < 60000) Object.assign(CH, { c: hit.c.map((x) => ({ ...x })), src: hit.src });
  else {
    if (plot) plot.innerHTML = '<div class="loading">Loading chart…</div>';
    try {
      const r = CH.kind === 'stocks' ? await stockCandles(it, CH.iv) : await cryptoCandles(it, CH.iv);
      if (seq !== CH.seq) return;
      CH.cache[key] = { t: Date.now(), c: r.c.map((x) => ({ ...x })), src: r.src };
      Object.assign(CH, { c: r.c, src: r.src });
    } catch {
      if (seq === CH.seq && plot) plot.innerHTML = '<div class="empty">This chart did not load. Tap the size again to retry.</div>';
      return;
    }
  }
  CH.hover = null;
  chartLive(true);
}
// the newest price for the open chart
function livePoint() {
  const it = chartItem();
  if (!it) return null;
  if (CH.kind === 'stocks') {
    const st = marketState().state, pan = stocks.pan[it.sym];
    if (st === 'open') return { t: nyToMs(it.time) || Date.now(), p: it.price, label: 'Market open', live: true };
    if (pan && (st === 'pre' || st === 'after' || st === 'overnight')) return { t: nyToMs(pan.time) || Date.now(), p: pan.price, label: extLabel(pan), live: true };
    return { t: nyToMs(it.time) || Date.now(), p: it.price, label: 'Market closed', live: false };
  }
  return { t: Date.now(), p: it.price, label: '24/7 market', live: true };
}
let crLiveBusy = false, crLiveAt = 0;
function chartLive(force) {
  if (!CH.on || !document.getElementById('rhPlot')) return;
  const it = chartItem();
  const lp = livePoint();
  CH.lp = lp;
  if (lp && lp.p != null && CH.kind === 'stocks' && it) {
    if (lp.live) addTick(it.sym, Math.floor(Date.now() / 1000) * 1000, lp.p);
    if (CH.iv === '1s') CH.c = bucket(TICKS[it.sym] || [], 1000);
    else if (lp.live && CH.c.length && !((CH.iv === '1D' || CH.iv === '1W') && marketState().state !== 'open')) {
      const ms = IV_MS[CH.iv], last = CH.c[CH.c.length - 1];
      const b = CH.iv === '1D' || CH.iv === '1W' ? last.t : Math.floor(lp.t / ms) * ms;
      if (b > last.t) CH.c.push({ t: b, o: last.c, h: Math.max(last.c, lp.p), l: Math.min(last.c, lp.p), c: lp.p });
      else if (b === last.t) { last.c = lp.p; last.h = Math.max(last.h, lp.p); last.l = Math.min(last.l, lp.p); }
    }
  }
  // crypto: pull the newest candles (every second for small sizes, every 5 s otherwise)
  if (CH.kind === 'crypto' && it && !crLiveBusy && CH.c.length) {
    const every = CH.iv === '1s' || CH.iv === '1m' ? 1000 : 5000;
    if (Date.now() - crLiveAt >= every) {
      crLiveBusy = true; crLiveAt = Date.now();
      const iv = CH.iv, id = CH.id;
      cryptoCandles(it, iv, 3).then((r) => {
        if (CH.iv !== iv || CH.id !== id) return;
        r.c.forEach((nc) => {
          const i = CH.c.findIndex((x) => x.t === nc.t);
          if (i >= 0) CH.c[i] = nc; else if (nc.t > CH.c[CH.c.length - 1].t) CH.c.push(nc);
        });
        if (CH.c.length > 400) CH.c.splice(0, CH.c.length - 400);
        if (CH.hover == null) drawChart();
      }).catch(() => {}).finally(() => { crLiveBusy = false; });
    }
  }
  if (force || CH.hover == null) drawChart();
}
function visibleCandles() { return CH.c.slice(-(CH.iv === '1s' ? 120 : 80)); }
function fmtWhen(t, iv) {
  const d = new Date(t);
  if (iv === '1D' || iv === '1W') return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: iv === '1s' ? '2-digit' : undefined });
}
function drawChart() {
  const plot = document.getElementById('rhPlot');
  if (!plot) return;
  const pre = CH.kind === 'crypto' ? '$' : '';
  const src = document.getElementById('rhSrc');
  if (src) src.textContent = CH.src || '';
  const vis = visibleCandles();
  const pe = document.getElementById('rhPrice'), ce = document.getElementById('rhChg'), we = document.getElementById('rhWhen');
  if (vis.length < 2) {
    plot.innerHTML = `<div class="empty">${CH.iv === '1s' ? (CH.lp && CH.lp.live ? 'Collecting 1-second candles… they appear as prices come in.' : 'The market is closed, so there are no new prices for 1-second candles right now. Overnight and regular hours fill them in live.') : 'Not enough data for this size yet.'}</div>`;
    if (pe && CH.lp) pe.textContent = pre + fmtPrice(CH.lp.p);
    if (ce) { ce.className = 'rh-chg'; ce.textContent = ''; }
    if (we) we.textContent = '';
    return;
  }
  const W = Math.max(plot.clientWidth, 200), H = 220, P = 8, R = 52; // R: room for price labels
  let lo = Math.min(...vis.map((x) => x.l)), hi = Math.max(...vis.map((x) => x.h));
  const minSpan = Math.abs(hi) * 0.002; // keep tiny moves from looking huge
  if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const span = hi - lo || 1;
  const n = vis.length, slots = CH.iv === '1s' ? Math.max(n, 60) : n, off = slots - n; // 1s candles grow from the right
  const cw = (W - R) / slots, bw = Math.max(1, cw * 0.68);
  const Y = (v) => P + (H - 2 * P) * (1 - (v - lo) / span);
  let g = '';
  [hi, (hi + lo) / 2, lo].forEach((v) => { g += `<line x1="0" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="#243040" stroke-width="1"/><text x="${W - R + 4}" y="${(Y(v) + 4).toFixed(1)}" fill="#8a9aab" font-size="10">${pre}${fmtPrice(v)}</text>`; });
  vis.forEach((k, i) => {
    const x = (i + off) * cw + cw / 2, col = k.c >= k.o ? '#22c55e' : '#ef4444';
    const top = Y(Math.max(k.o, k.c)), bot = Y(Math.min(k.o, k.c));
    g += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${Y(k.h).toFixed(1)}" y2="${Y(k.l).toFixed(1)}" stroke="${col}" stroke-width="1"/>`;
    g += `<rect x="${(x - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, bot - top).toFixed(1)}" fill="${col}"/>`;
  });
  const lastK = vis[n - 1];
  g += `<line x1="0" x2="${W - R}" y1="${Y(lastK.c).toFixed(1)}" y2="${Y(lastK.c).toFixed(1)}" stroke="${lastK.c >= lastK.o ? '#22c55e' : '#ef4444'}" stroke-width="1" stroke-dasharray="3 3" opacity=".7"/>`;
  const hv = CH.hover != null ? Math.min(CH.hover, n - 1) : null;
  if (hv != null) g += `<line x1="${((hv + off) * cw + cw / 2).toFixed(1)}" x2="${((hv + off) * cw + cw / 2).toFixed(1)}" y1="0" y2="${H}" stroke="#e8eef5" stroke-width="1" opacity=".5"/>`;
  plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${g}</svg>`;
  const k = hv != null ? vis[hv] : lastK;
  if (pe) pe.textContent = pre + fmtPrice(hv != null ? k.c : (CH.lp && CH.lp.p != null ? CH.lp.p : k.c));
  if (ce) {
    if (hv != null) { ce.className = 'rh-chg rh-ohlc'; ce.textContent = `O ${fmtPrice(k.o)}  H ${fmtPrice(k.h)}  L ${fmtPrice(k.l)}  C ${fmtPrice(k.c)}`; }
    else {
      const first = vis[0].o, chg = (CH.lp && CH.lp.p != null ? CH.lp.p : k.c) - first, pct = first ? (chg / first) * 100 : 0;
      ce.className = 'rh-chg ' + dirClass(pct);
      ce.textContent = `${chg >= 0 ? '+' : '-'}${pre}${fmtPrice(Math.abs(chg))} (${fmtPct(pct)}) over these ${n} candles`;
    }
  }
  if (we) we.textContent = hv != null ? fmtWhen(k.t, CH.iv) : `${IV_NAME[CH.iv][0].toUpperCase() + IV_NAME[CH.iv].slice(1)} candles · ${CH.lp ? CH.lp.label + (CH.lp.live ? ' · live' : '') : ''}`;
}
window.addEventListener('resize', () => { if (CH.on) drawChart(); });

/* ---------- shared rendering ---------- */
const TABS = { stocks, crypto: cryptoTab, pump, forex };
let tab = store.get('tab', 'stocks');
if (!TABS[tab]) tab = 'stocks';
let openId = null;
let lastUpdate = null;

function rowHTML(o) {
  const logo = o.img && /^https:\/\//.test(o.img) ? `<img src="${esc(o.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.textContent='${esc(o.logo).replace(/'/g, '')}'">` : esc(o.logo);
  const bar = o.sig && o.sig.share != null && o.sig.basis !== 'price' ? `<div class="sigbar"><i style="width:${Math.round(o.sig.share * 100)}%"></i></div>` : '';
  return `<button type="button" class="row${o.flash ? ' flash-' + o.flash : ''}" data-id="${esc(o.id)}">
    <div class="logo">${logo}</div>
    <div class="r-main"><div class="r-sym">${esc(o.sym)}${o.tag ? ` <span class="tag">${esc(o.tag)}</span>` : ''}</div><div class="r-name">${esc(o.name)}</div></div>
    <div class="r-right"><div class="r-line"><span class="r-price">${esc(o.price)}</span><span class="chg ${dirClass(o.pct)}">${fmtPct(o.pct)}</span></div>
      ${o.ext ? `<div class="r-ext">${o.ext}</div>` : ''}<div class="r-line">${bar}${sigHTML(o.sig)}</div></div></button>`;
}

let newsBoxSeq = 0;
let quietNews = false; // true while re-drawing an open sheet, so news isn't fetched again
function newsSection(loader, emptyMsg) {
  if (quietNews) return '<div class="panel-head" style="margin-top:16px"><h2>News</h2></div><div class="news"></div>';
  const id = 'dn' + (++newsBoxSeq);
  setTimeout(() => {
    Promise.resolve().then(loader).then((items) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = newsHTML(items, emptyMsg);
    }).catch(() => { const el = document.getElementById(id); if (el) el.innerHTML = '<div class="empty">News did not load. Try again in a minute.</div>'; });
  }, 0);
  return `<div class="panel-head" style="margin-top:16px"><h2>News</h2></div><div class="news" id="${id}"><div class="loading">Loading news…</div></div>`;
}

function setHTML(el, html) { if (el._html !== html) { el.innerHTML = html; el._html = html; } }
// Replace only the rows whose content changed.
// patch an element in place so taps that are in progress are not lost
function morph(a, b) {
  if (!b) return;
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
  if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  if (a.nodeType !== 1) { a.replaceWith(b); return; }
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
  for (const at of [...b.attributes]) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  const ac = [...a.childNodes], bc = [...b.childNodes];
  if (ac.length !== bc.length) { a.replaceChildren(...bc); return; }
  ac.forEach((n, i) => morph(n, bc[i]));
}
function updateRows(el, rows) {
  const kids = el.children;
  const same = el._rows && el._rows.length === rows.length && kids.length === rows.length;
  if (!same) { el.innerHTML = rows.join(''); el._rows = rows; el._html = null; return; }
  rows.forEach((r, i) => {
    if (el._rows[i] !== r) { const t = document.createElement('div'); t.innerHTML = r; morph(kids[i], t.firstElementChild); }
  });
  el._rows = rows;
}
function render(onlyList) {
  const m = TABS[tab];
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#listTitle').textContent = m.title;
  setHTML($('#listHint'), m.status ? m.status() : esc(m.hint || ''));
  $('#quickAdd').style.display = m.quickAdd ? '' : 'none';
  setHTML($('#listActions'), (m.actions ? m.actions() : '') + (m.list ? '<button type="button" class="chip" id="btnEdit">Edit list</button>' : '<button type="button" class="chip" id="btnAddCoin">Add coin</button>'));
  if (m.err && !m.items.length) setHTML($('#list'), `<div class="err">${esc(m.err)}</div>`);
  else if (!m.items.length) setHTML($('#list'), '<div class="loading">Loading prices…</div>');
  else updateRows($('#list'), m.items.map((it) => m.row(it)));
  if (lastUpdate) $('#updated').textContent = 'Markets · updated ' + clockTime(lastUpdate);
  if (!onlyList) $('#newsTitle').textContent = m.newsTitle;
  // keep an open sheet current (but leave its news alone)
  if (openId && openId.tab === tab && $('#sheet').classList.contains('open')) {
    const s = document.querySelector('#sheetBody [data-live]');
    if (s) { quietNews = true; let html = ''; try { html = m.detail(openId.id); } finally { quietNews = false; } const tmp = document.createElement('div'); tmp.innerHTML = html; const key = html; if (s._key !== key) { s._key = key; const fresh = tmp.querySelector('.news'); const old = $('#sheetBody .news'); if (fresh && old) fresh.replaceWith(old); tmp.querySelectorAll('[data-keep]').forEach((n) => { const o = s.querySelector(`[data-keep="${n.dataset.keep}"]`); if (o) n.replaceWith(o); }); s.replaceChildren(...tmp.childNodes); } }
    chartLive();
  }
}

async function loadNews(force) {
  const t = tab;
  const m = TABS[t];
  $('#newsTitle').textContent = m.newsTitle;
  if (force) { const k = NEWS_Q[t] + '|2d'; delete newsMem[k]; store.set('news_' + k, null); newsFresh = true; }
  $('#news').innerHTML = '<div class="loading">Loading news…</div>';
  try {
    const items = await NEWS[t]();
    newsFresh = false;
    if (tab === t) $('#news').innerHTML = newsHTML(items);
  } catch (e) {
    newsFresh = false;
    if (tab === t) $('#news').innerHTML = '<div class="empty">News did not load. Tap Refresh to try again.</div>';
  }
}

let loading = {};
async function refresh(t = tab) {
  if (loading[t]) return;
  loading[t] = true;
  const m = TABS[t];
  try {
    await m.load();
    lastUpdate = new Date();
  } catch (e) {
    m.err = (t === 'stocks' || t === 'forex') ? 'Prices did not load. Check your connection and pull to refresh.' : String(e.message || e);
  }
  loading[t] = false;
  if (t === tab) render(true);
  if (m.loadSignals) {
    m.loadSignals().catch(() => {}).then(() => { if (t === tab) render(true); });
  }
}

/* ---------- sheet ---------- */
function openSheet(html, live) {
  $('#sheetBody').innerHTML = live ? `<div data-live>${html}</div>` : html;
  $('#sheet').scrollTop = 0;
  $('#sheet').classList.add('open');
  $('#sheetBackdrop').classList.add('open');
}
function closeSheet() {
  CH.on = false;
  $('#sheet').classList.remove('open');
  $('#sheetBackdrop').classList.remove('open');
  openId = null;
}

function editSheet() {
  const m = TABS[tab];
  const list = m.list();
  const label = { stocks: 'ticker, like AAPL', crypto: 'coin symbol, like PEPE', forex: 'pair, like EURGBP' }[tab];
  openSheet(`<div class="d-title">Edit ${esc(m.title)}</div>
    <div class="edit-row"><input id="addSym" placeholder="Add a ${esc(label)}" autocapitalize="characters" autocomplete="off" autocorrect="off"><button type="button" class="btn primary" id="btnAddSym">Add</button></div>
    <div class="err" id="addErr"></div>
    <div class="edit-list">${list.map((s, i) => `<div class="edit-item"><span>${esc(s)}</span><span><button type="button" data-up="${i}" style="color:var(--muted)">↑</button><button type="button" data-del="${i}">✕</button></span></div>`).join('')}</div>
    <div class="links"><button type="button" class="btn danger" id="btnResetList">Reset to default list</button></div>`);
}

function addCoinSheet() {
  openSheet(`<div class="d-title">Add a pump.fun coin</div>
    <p class="d-sub">Paste the coin's address (it ends in "pump"). It will stay pinned at the top.</p>
    <div class="edit-row"><input id="addCoin" placeholder="Coin address" autocomplete="off" autocorrect="off" autocapitalize="off"><button type="button" class="btn primary" id="btnAddCoinGo">Add</button></div>
    <div class="err" id="addErr"></div>
    <div class="edit-list">${store.get('pumpPinned', []).map((a, i) => `<div class="edit-item"><span style="word-break:break-all;font-size:12px">${esc(a)}</span><button type="button" data-unpin="${i}">✕</button></div>`).join('')}</div>`);
}

function infoSheet() {
  openSheet(`<div class="info"><div class="d-title">What the buy and sell signs mean</div>
    <p><span class="sig buy">▲ Buying</span> means more buying than selling, <span class="sig sell">▼ Selling</span> means more selling, and <span class="sig mixed">◆ Mixed</span> means it is close to even (45 to 55%). Each market measures it differently:</p>
    <h3>📈 Stocks</h3><p>Today's trading volume split by direction. Shares traded in a minute when the price went up count as buying, and when it went down count as selling. It is an estimate from public price and volume data. Real order data is not free.</p>
    <h3>🪙 Crypto</h3><p>From Binance's public trade data: the share of the last 24 hours' volume where the buyer took the seller's price (an aggressive buy) versus the seller hitting the buyer's price.</p>
    <h3>💊 Pump.fun</h3><p>From DexScreener: the number of buy trades versus sell trades on the coin in the last hour (or 24 hours when the last hour was quiet). It counts trades, not dollars.</p>
    <h3>💱 Forex</h3><p>Currency trading has no public volume, so this sign comes from price only: where the rate sits in today's range and whether it is above yesterday's close.</p>
    <h3>Where the data comes from</h3><p>Stocks and forex: Tencent's public quote feed. Crypto: Binance public market data. Pump.fun coins: DexScreener. News: the GDELT news index. Prices refresh every 20 seconds while the app is open. This app only shows information. It can't trade, and it never connects to a wallet or account.</p>
    <p>Old Frontier Kings game: it's saved in the app's history and can be brought back.</p></div>`);
}

/* ---------- events ---------- */
$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  tab = b.dataset.tab; store.set('tab', tab);
  window.scrollTo({ top: 0 });
  render();
  loadNews();
  refresh();
});
$('#list').addEventListener('click', (e) => {
  const r = e.target.closest('.row'); if (!r) return;
  openId = { tab, id: r.dataset.id };
  openSheet(TABS[tab].detail(r.dataset.id), true);
  mountChart(tab, r.dataset.id);
});
$('#listActions').addEventListener('click', (e) => {
  const s = e.target.closest('[data-sort]');
  if (s) { pump.sort = s.dataset.sort; store.set('pumpSort', pump.sort); pump.applySort(); render(true); return; }
  if (e.target.id === 'btnEdit') editSheet();
  if (e.target.id === 'btnAddCoin') addCoinSheet();
});
$('#btnNewsRefresh').addEventListener('click', () => loadNews(true));
async function quickAdd() {
  const m = TABS[tab];
  const inp = $('#qaInput'), msg = $('#qaMsg');
  const sym = m.normalize(inp.value);
  if (!sym) return;
  const list = m.list();
  if (list.includes(sym)) { msg.textContent = sym + ' is already on your list.'; return; }
  msg.textContent = 'Checking ' + sym + '…';
  let ok = false; try { ok = await m.validate(sym); } catch {}
  if (!ok) { msg.textContent = `Couldn't find ${sym}. Use the ticker, like AAPL or TSLA.`; return; }
  list.unshift(sym); store.set(tab, list); inp.value = ''; msg.textContent = 'Added ' + sym + '. Tap Edit list to remove or reorder.';
  refresh();
}
$('#qaBtn').addEventListener('click', quickAdd);
$('#qaInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); quickAdd(); } });
$('#btnInfo').addEventListener('click', infoSheet);
$('#sheetClose').addEventListener('click', closeSheet);
$('#sheetBackdrop').addEventListener('click', closeSheet);
$('#sheetBody').addEventListener('click', async (e) => {
  const m = TABS[tab];
  const t = e.target;
  if (t.dataset.del != null || t.dataset.up != null) {
    const list = m.list();
    if (t.dataset.del != null) list.splice(+t.dataset.del, 1);
    else { const i = +t.dataset.up; if (i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]]; }
    store.set(tab, list); editSheet(); m.items = []; refresh(); return;
  }
  if (t.id === 'btnResetList') { localStorage.removeItem('fkm_' + tab); editSheet(); m.items = []; refresh(); return; }
  if (t.id === 'btnAddSym') {
    const sym = m.normalize($('#addSym').value);
    if (!sym) return;
    const list = m.list();
    if (list.includes(sym)) { $('#addErr').textContent = sym + ' is already on the list.'; return; }
    t.disabled = true; $('#addErr').textContent = 'Checking…';
    let ok = false; try { ok = await m.validate(sym); } catch {}
    t.disabled = false;
    if (!ok) { $('#addErr').textContent = `Couldn't find ${sym}.`; return; }
    list.push(sym); store.set(tab, list); editSheet(); refresh(); return;
  }
  if (t.id === 'btnAddCoinGo') {
    const a = $('#addCoin').value.trim().replace(/[^1-9A-HJ-NP-Za-km-z]/g, '');
    if (a.length < 32 || a.length > 48) { $('#addErr').textContent = "That doesn't look like a coin address."; return; }
    const p = store.get('pumpPinned', []);
    if (!p.includes(a)) p.unshift(a);
    store.set('pumpPinned', p.slice(0, 10)); addCoinSheet(); refresh('pump'); return;
  }
  if (t.dataset.unpin != null) { const p = store.get('pumpPinned', []); p.splice(+t.dataset.unpin, 1); store.set('pumpPinned', p); addCoinSheet(); refresh('pump'); return; }
  if (t.dataset.pin) {
    const p = store.get('pumpPinned', []);
    const i = p.indexOf(t.dataset.pin);
    if (i >= 0) p.splice(i, 1); else p.unshift(t.dataset.pin);
    store.set('pumpPinned', p.slice(0, 10));
    t.textContent = i >= 0 ? '☆ Pin to top' : '★ Unpin';
    refresh('pump');
  }
});

/* ---------- auto refresh + self update ---------- */
// Stocks: every second while the market or extended trading is open. Others: every 5-20 s.
let tickN = 0;
setInterval(() => {
  if (document.hidden) return;
  tickN++;
  if (tab === 'stocks') {
    const st = marketState().state;
    if (st === 'open') refresh('stocks');
    else if (st === 'closed') { if (tickN % 30 === 0) refresh('stocks'); }
    else {
      if (tickN % 10 === 0) refresh('stocks');
      stocks.tickExtended().then(() => render(true));
    }
    render(true); // keeps the clock line current
  } else {
    const every = { crypto: 5, forex: 5, pump: 20 }[tab] || 20;
    if (tickN % every === 0) refresh();
  }
}, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); checkVersion(); } });

async function checkVersion() {
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    const v = await r.json();
    if (v.version > VERSION) {
      const u = new URL(location.href); u.searchParams.set('v', v.version);
      location.replace(u.toString());
    }
  } catch {}
}
setInterval(checkVersion, 120000);

$('#version').textContent = 'Version ' + VERSION;
render();
loadNews();
refresh();
checkVersion();
// warm the other tabs a little later so switching is instant
setTimeout(() => ['crypto', 'pump', 'forex', 'stocks'].filter((t) => t !== tab).forEach((t, i) => setTimeout(() => refresh(t), i * 1500)), 4000);
