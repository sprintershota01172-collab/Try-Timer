// ひより: 画面。計算は calc.js / plan.js、保存は store.js に任せる。
import * as C from './calc.js';
import { bestInsert, suggestFixes, shortText, firstMovable } from './plan.js';
import * as T from './sun.js';
import * as db from './store.js';
import { makeSample } from './sample.js';

const Kit = window.Kit;
const LIMIT = { trips: 20, days: 30, places: 200, plans: 15, resv: 50, name: 60 };
const KIND = { see: '見る所', food: '食事', shop: '買い物', rest: '休憩', flight: '飛行機' };
const RKIND = { resv: '予約', doc: '書類', contact: '連絡先' };
const TZ = [
  ['Asia/Tokyo', '日本'], ['Asia/Seoul', '韓国'], ['Asia/Taipei', '台湾'], ['Asia/Shanghai', '中国'], ['Asia/Hong_Kong', '香港'],
  ['Asia/Bangkok', 'タイ'], ['Asia/Ho_Chi_Minh', 'ベトナム'], ['Asia/Singapore', 'シンガポール'], ['Asia/Kuala_Lumpur', 'マレーシア'],
  ['Asia/Manila', 'フィリピン'], ['Asia/Jakarta', 'インドネシア(西部)'], ['Asia/Makassar', 'バリ島'], ['Asia/Kolkata', 'インド'], ['Asia/Dubai', 'ドバイ'],
  ['Europe/London', 'イギリス'], ['Europe/Paris', 'フランス'], ['Europe/Berlin', 'ドイツ'], ['Europe/Rome', 'イタリア'], ['Europe/Madrid', 'スペイン'],
  ['Europe/Helsinki', 'フィンランド'], ['Europe/Istanbul', 'トルコ'], ['America/New_York', 'ニューヨーク'], ['America/Chicago', 'シカゴ'],
  ['America/Denver', 'デンバー'], ['America/Los_Angeles', 'ロサンゼルス'], ['America/Vancouver', 'バンクーバー'], ['Pacific/Honolulu', 'ハワイ'],
  ['Pacific/Guam', 'グアム'], ['Australia/Sydney', 'シドニー'], ['Australia/Brisbane', 'ブリスベン'], ['Pacific/Auckland', 'ニュージーランド'],
];
const CURRENCIES = ['JPY', 'USD', 'EUR', 'TWD', 'KRW', 'CNY', 'HKD', 'THB', 'VND', 'SGD', 'MYR', 'PHP', 'IDR', 'GBP', 'AUD', 'CAD', 'NZD', 'CHF'];

const S = {
  trips: [], tripId: null, tab: 'plan', day: 0, view: 'app', filter: 'todo', sheet: null, drag: null,
  storage: true, nowOverride: null, newBuilt: false,
};
let sheet, pager;

// ---------- 小道具 ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(16).slice(2) + Date.now().toString(16)).slice(0, 12);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const nowMs = () => S.nowOverride ?? Date.now();
const ICON = {
  chev: '<svg viewBox="0 0 20 20" class="i" aria-hidden="true"><path d="M5 8l5 5 5-5"/></svg>',
  plus: '<svg viewBox="0 0 20 20" class="i" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>',
  close: '<svg viewBox="0 0 20 20" class="i" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg>',
  flag: '<svg viewBox="0 0 20 20" class="i flag" aria-label="絶対行く" role="img"><path d="M5 17V3.5h9l-2 3.5 2 3.5H5"/></svg>',
  lock: '<svg viewBox="0 0 20 20" class="i lock" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 016 0V9"/></svg>',
  plane: '<svg viewBox="0 0 20 20" class="i" aria-hidden="true"><path d="M2.5 11.5l15-5-3 9-3.5-3-3 3v-4.5z"/></svg>',
  list: '<svg viewBox="0 0 24 24" class="i" aria-hidden="true"><path d="M12 21s-6-5.3-6-10a6 6 0 0112 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>',
  day: '<svg viewBox="0 0 24 24" class="i" aria-hidden="true"><path d="M5 3v18"/><circle cx="5" cy="7" r="1.6"/><circle cx="5" cy="14" r="1.6"/><path d="M9 7h10M9 14h7"/></svg>',
  hand: '<svg viewBox="0 0 24 24" class="i" aria-hidden="true"><path d="M4 7.5h16v3a2 2 0 000 4v3H4v-3a2 2 0 000-4z"/><path d="M14 7.5v10" stroke-dasharray="2 2"/></svg>',
};

function toast(msg, fn, label) {
  Kit.undo(msg, fn || null, fn ? { label: label || '元に戻す' } : {});
}

// ---------- データの取り出し ----------
const trip = () => S.trips.find((t) => t.id === S.tripId) || null;
const placeOf = (t, id) => t.places.find((p) => p.id === id);
const plansOf = (t, dayId) => t.plans.filter((p) => p.dayId === dayId).sort((a, b) => a.order - b.order);
const planOfPlace = (t, id) => t.plans.find((p) => p.placeId === id);
const dayOf = (t, id) => t.days.find((d) => d.id === id);
const dayName = (t, d) => `${t.days.indexOf(d) + 1}日目`;
const renumber = (t, dayId) => plansOf(t, dayId).forEach((p, i) => { p.order = i; });

function originOf(t, day) {
  const i = t.days.indexOf(day);
  return day.origin || (i > 0 ? t.days[i - 1].stay : day.stay) || null;
}
const retOf = (t, day) => day.ret || day.stay || null;
const locName = (x, fb) => (x && x.name) || fb;

function stopOf(t, p, day) {
  const pl = placeOf(t, p.placeId) || { id: p.placeId, name: '(場所が見つかりません)' };
  const s = {
    id: p.id, key: pl.id, name: pl.name, pos: pl.pos || null, stay: p.stay ?? pl.stay ?? 60, fixed: p.fixed ?? null,
    hours: pl.hours ?? null, closed: pl.closed || [], departed: p.departed ?? null, must: !!pl.must,
  };
  if (pl.flight) {
    const f = pl.flight;
    s.flight = {
      dep: f.dep ?? 600, arr: f.arr ?? 720, arrDay: f.arrDay || 0, buffer: f.buffer ?? 90, after: f.after ?? 45,
      depOffset: T.tzOffset(f.depTz || t.tz, day.date), arrOffset: T.tzOffset(f.arrTz || t.tz, T.addDays(day.date, f.arrDay || 0)),
    };
    s.posOut = f.posTo || null;
  }
  return s;
}

function dayInput(t, day, plans = plansOf(t, day.id)) {
  const o = originOf(t, day), r = retOf(t, day);
  return {
    start: day.start, end: day.end, departed: day.departed ?? null, weekday: T.weekdayOf(day.date),
    origin: { key: `o:${day.id}`, pos: o && o.pos }, ret: { key: `r:${day.id}`, pos: r && r.pos },
    legMap: t.legs, stops: plans.map((p) => stopOf(t, p, day)), plans,
  };
}

function calcDay(t, day, plans) {
  const input = dayInput(t, day, plans);
  return { input, res: C.computeDay(input) };
}

function problems(res) {
  const late = res.rows.filter((r) => r.status === 'late' || r.status === 'closed').length + (res.ret.margin < 0 ? 1 : 0);
  const tight = res.rows.filter((r) => r.status === 'tight').length + (res.ret.status === 'tight' ? 1 : 0);
  const unknown = res.rows.filter((r) => r.status === 'unknown').length;
  return { late, tight, unknown };
}

function tzAt(t, day, input, idx) {
  let tz = day.tz || t.tz;
  input.plans.forEach((p, i) => { if (i < idx) { const pl = placeOf(t, p.placeId); if (pl && pl.flight && pl.flight.arrTz) tz = pl.flight.arrTz; } });
  return tz;
}

function isToday(t, day) {
  return T.localNow(day.tz || t.tz, nowMs()).date === day.date;
}

function todayIndex(t) {
  return t.days.findIndex((d) => isToday(t, d));
}

// 光の帯の基準。飛行機の前は出発地、後は到着地の日の出と日の入り
function sunFor(t, day, after) {
  let tz = day.tz || t.tz, pos = (originOf(t, day) || {}).pos || (day.stay && day.stay.pos) || null;
  if (after) { tz = after.arrTz || tz; pos = after.posTo || (day.stay && day.stay.pos) || pos; }
  const s = T.sunTimes(day.date, pos, T.tzOffset(tz, day.date));
  return s ? { ...s, est: false } : { rise: 360, set: 1080, est: true };
}

// ---------- 保存 ----------
const dirty = new Set();
let saveTimer = null;
function save(t) { dirty.add(t.id); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 150); }
async function flush() {
  clearTimeout(saveTimer);
  for (const id of [...dirty]) {
    dirty.delete(id);
    const t = S.trips.find((x) => x.id === id);
    try { if (t) await db.putTrip(t); } catch { toast('保存できませんでした。書き出しで控えを残してください'); }
  }
}
addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('pagehide', flush);

function change(fn, undoMsg) {
  const t = trip();
  if (!t) return undefined;
  const snap = JSON.stringify(t);
  const r = fn(t);
  if (r === false) return r;
  t.updated = Date.now();
  save(t);
  render();
  if (undoMsg) toast(undoMsg, () => restore(snap));
  return r;
}

function restore(snap) {
  const o = JSON.parse(snap);
  const i = S.trips.findIndex((x) => x.id === o.id);
  if (i >= 0) S.trips[i] = o; else S.trips.push(o);
  save(o); render();
}

// ---------- 光の帯 ----------
const BAND = { night: 'var(--night)', dusk: 'var(--dusk)', day: 'var(--day)' };
function band(t0, t1, sun) {
  if (!(t1 > t0)) return `background:${BAND[T.lightAt(t0, sun)]}`;
  const marks = [sun.rise - 40, sun.rise + 40, sun.set - 40, sun.set + 40]
    .flatMap((m) => [m - 1440, m, m + 1440]).filter((m) => m > t0 && m < t1).sort((a, b) => a - b);
  if (!marks.length) return `background:${BAND[T.lightAt((t0 + t1) / 2, sun)]}`;
  const pct = (m) => (((m - t0) / (t1 - t0)) * 100).toFixed(1);
  let prev = t0;
  const stops = [...marks, t1].map((m) => { const c = BAND[T.lightAt((prev + m) / 2, sun)]; const s = `${c} ${pct(prev)}% ${pct(m)}%`; prev = m; return s; });
  return `background:linear-gradient(${stops.join(',')})`;
}

// ---------- 日程 ----------
const legText = (leg) => `${leg.mode ? C.MODE_LABEL[leg.mode] : '移動'} ${C.dur(leg.min)}${leg.estimate ? ' 目安' : ''}`;
const WAIT_FOR = { open: '開くまで', fixed: '予約まで', flight: '搭乗手続きまで' };

function hoursText(pl) {
  if (pl.flight) return '';
  const h = pl.hours;
  let s = !h ? '営業時間は未確認' : h === '24h' ? '終日' : `${C.hm(h.open)}〜${h.close <= h.open ? '翌' : ''}${C.hm(h.close)}`;
  if (pl.closed && pl.closed.length) s += ` ${pl.closed.map((w) => T.WEEK[w]).join('')}休み`;
  return s;
}

function rowSub(t, s, row, pl) {
  if (pl.flight) {
    const f = pl.flight;
    const sh = row.shift ? ` · 時差${row.shift > 0 ? '+' : '−'}${C.dur(Math.abs(row.shift))}` : ` · ${C.dur(row.flightMin)}`;
    return `${C.hm(f.dep)}発 → 現地${C.hm(row.land)}着${sh}`;
  }
  const parts = [C.dur(s.stay)];
  if (s.fixed != null) parts.push(`${ICON.lock}${C.hm(s.fixed)}固定`);
  if (row.status === 'unknown' || (row.hoursUnknown && row.status !== 'done')) parts.push('営業時間は未確認');
  return parts.join(' · ');
}

function statusText(row) {
  if (row.status === 'done') return '出た';
  if (row.status === 'unknown') return '';
  return C.rowLabel(row);
}

function blockInner(ctx, i) {
  const { t, input, res } = ctx;
  const s = input.stops[i], row = res.rows[i], leg = res.legs[i], p = input.plans[i];
  const pl = placeOf(t, p.placeId) || { name: s.name };
  const prevDep = i ? res.rows[i - 1].depart : res.leave;
  const sun = ctx.sunAt(i);
  const wait = row.wait > 0 ? `<span class="tw">${WAIT_FOR[row.waitFor] || ''}${C.dur(row.wait)}待つ</span>` : '';
  return `<div class="trow${leg.estimate ? ' est' : ''}"><i class="band" style="${band(prevDep, row.arrive, ctx.sunAt(i, true))}"></i><i class="sp"></i><span class="tl">${legText(leg)}</span>${wait}</div>`
    + `<button type="button" class="row is-${row.status}${s.fixed != null || pl.flight ? ' fx' : ''}" data-act="item" data-pid="${p.id}"${s.departed != null ? ' data-done="1"' : ''} aria-label="${esc(s.name)} ${C.hm(row.arrive)}着 ${statusText(row)}">`
    + `<i class="band" style="${band(row.arrive, row.depart, sun)}"></i>`
    + `<span class="tm"><b>${C.hm(row.arrive)}</b><small>${C.hm(row.depart)}</small></span><i class="sp"></i>`
    + `<span class="nm"><b>${s.must ? ICON.flag : ''}${pl.flight ? ICON.plane : ''}<span>${esc(s.name)}</span></b><small>${rowSub(t, s, row, pl)}</small></span>`
    + `<span class="st">${statusText(row)}</span></button>`;
}

function dayCtx(t, day, plans) {
  const { input, res } = calcDay(t, day, plans);
  const sun = sunFor(t, day);
  let flightAt = -1, fl = null;
  input.plans.forEach((p, i) => { const pl = placeOf(t, p.placeId); if (flightAt < 0 && pl && pl.flight) { flightAt = i; fl = pl.flight; } });
  const sunOut = fl ? sunFor(t, day, fl) : sun;
  // i 番目の予定(移動中なら into=true)が受ける光
  const sunAt = (i, into) => (flightAt >= 0 && (i > flightAt || (i === flightAt && !into)) ? sunOut : sun);
  return { t, day, input, res, sun, sunAt };
}

function retRowInner(ctx) {
  const { t, day, input, res } = ctx;
  const n = input.stops.length, r = res.ret, leg = res.legs[n];
  const prevDep = n ? res.rows[n - 1].depart : res.leave;
  const lab = r.margin < 0 ? `${C.dur(-r.margin)}足りない` : r.margin === 0 ? 'ちょうど' : r.margin < C.OK_MARGIN ? `あと${r.margin}分` : '';
  return `<i class="band" style="${band(prevDep, r.arrive, ctx.sunAt(n))}"></i>`
    + `<span class="tm"><b>${C.hm(r.arrive)}</b></span><i class="sp"></i><span class="nm"><span class="tl">${esc(locName(retOf(t, day), '泊まる所'))}に戻る · ${legText(leg)}</span></span>`
    + `<span class="st">${lab}</span>`;
}

// 戻ってから「戻りたい時刻」までを、光の帯の続きとして見せる
function tailInner(ctx) {
  const { day, input, res } = ctx;
  const n = input.stops.length, from = n ? res.ret.arrive : res.leave, to = day.end;
  const free = ctx.t.places.some((p) => !planOfPlace(ctx.t, p.id));
  const text = !n ? `${C.hm(day.start)}から${C.hm(day.end)}まで、${C.dur(day.end - day.start)}空いています<small>${free ? '下の候補を押すと、この日に入ります' : '下の「行きたい所を足す」から入れられます'}</small>`
    : to - from > 0 ? `${C.hm(to)}まで、あと${C.dur(to - from)}` : '';
  return `<i class="band" style="${to > from ? band(from, to, ctx.sunAt(n)) : ''}"></i><span class="tl">${text}</span>`;
}

function nowPanel(ctx) {
  const { t, day, input, res } = ctx;
  if (!isToday(t, day)) return '';
  const n = input.stops.length;
  if (!n) return '';
  let cur;
  if (day.departed == null) cur = -1;
  else { const k = input.plans.findIndex((p) => p.departed == null); cur = k < 0 ? n : k; }
  const curName = cur < 0 ? locName(originOf(t, day), '出発地') : cur < n ? input.stops[cur].name : '';
  if (cur >= n) {
    return `<section class="now"><p class="now-where"><span class="lab">このあと</span><b>${esc(locName(retOf(t, day), '泊まる所'))}</b><span class="sub">${C.hm(res.ret.arrive)}ごろ着</span></p>`
      + `<p class="now-line">今日の予定はすべて出ました</p></section>`;
  }
  const dl = C.deadlines(input, res)[cur + 1];
  const nextName = cur + 1 < n ? input.stops[cur + 1].name : locName(retOf(t, day), '泊まる所');
  const nextArr = cur + 1 < n ? res.rows[cur + 1].arrive : res.ret.arrive;
  const now = T.localNow(tzAt(t, day, input, cur + 1), nowMs()).min;
  const b = dl.bind, bs = input.stops[b.index];
  const isFood = bs && placeOf(t, input.plans[b.index].placeId)?.kind === 'food';
  const goal = {
    fixed: () => `${esc(bs.name)}の${C.hm(b.limit)}に間に合う`,
    close: () => `${esc(bs.name)}の閉店(${C.hm(b.limit)})に間に合う`,
    last: () => `${esc(bs.name)}の${isFood ? '注文終了' : '最終入場'}(${C.hm(b.limit)})に間に合う`,
    flight: () => `飛行機(${C.hm(bs.flight.dep)}発)に間に合う`,
    end: () => `戻りたい時刻(${C.hm(b.limit)})に間に合う`,
  }[b.kind]();
  let line = `<b class="t28">${C.hm(dl.time)}</b>までに出れば、<span class="goal">${goal}</span>`;
  let warn = '';
  const firstBad = (r) => {
    const i = r.rows.findIndex((x) => x.status === 'late' || x.status === 'closed');
    if (i >= 0) return { name: input.stops[i].name, pid: input.plans[i].id, n: r.rows[i].status === 'closed' ? null : -r.rows[i].margin };
    if (r.ret.margin < 0) return { name: '戻りたい時刻', pid: 'ret', n: -r.ret.margin };
    return null;
  };
  const curDeparted = cur < 0 ? day.departed != null : input.stops[cur].departed != null;
  if (!curDeparted && now > dl.time) {
    const hyp = { ...input, stops: input.stops.map((s) => ({ ...s })) };
    if (cur < 0) hyp.departed = now; else hyp.stops[cur].departed = now;
    const bad = firstBad(C.computeDay(hyp));
    line = `<b class="t28">${C.hm(dl.time)}</b>を過ぎました`;
    if (bad) warn = `<p class="now-warn">いま出ると、${esc(bad.name)}に${bad.n == null ? '行けません(定休日)' : `${C.dur(bad.n)}足りない`}</p>`;
  } else {
    const bad = firstBad(res);
    if (bad) warn = `<p class="now-warn">${esc(bad.name)}に${bad.n == null ? '行けません(定休日)' : `${C.dur(bad.n)}足りない`}<button type="button" class="link" data-act="${bad.pid === 'ret' ? 'ret' : 'item'}" data-pid="${bad.pid}">直し方を見る</button></p>`;
  }
  const from = cur < 0 ? originOf(t, day) : placeOf(t, input.plans[cur].placeId);
  const to = cur + 1 < n ? placeOf(t, input.plans[cur + 1].placeId) : retOf(t, day);
  const fromLoc = from && from.flight ? { pos: from.flight.posTo, name: from.flight.to } : from;
  const toLoc = to && to.flight ? { pos: to.pos, name: to.flight.from || to.name } : to;
  const mode = res.legs[cur + 1] && res.legs[cur + 1].mode;
  return `<section class="now" aria-label="当日">`
    + `<p class="now-where"><span class="lab">いま</span><b>${esc(curName)}</b><span class="lab">次</span><b>${esc(nextName)}</b><span class="sub">${C.hm(nextArr)}着</span></p>`
    + `<p class="now-line">${line}</p>${warn}`
    + `<div class="now-act"><button type="button" class="btn primary" data-act="left" data-cur="${cur}">いま出た</button>`
    + `<a class="btn" href="${esc(mapsUrl(fromLoc, toLoc, mode))}" target="_blank" rel="noopener">地図で行く</a></div></section>`;
}

function dayHTML(t, day) {
  const ctx = dayCtx(t, day);
  const { input, res, sun } = ctx;
  const n = input.stops.length;
  const o = originOf(t, day);
  let h = nowPanel(ctx);
  h += `<div class="orow"><i class="band" style="${band(res.leave - 30, res.leave, sun)}"></i><span class="tm"><b>${C.hm(res.leave)}</b></span><i class="sp"></i>`
    + `<span class="nm"><span class="tl">${esc(locName(o, '出発地'))}を出る</span></span>`
    + `<span class="sun">日の出 ${C.hm(sun.rise)} 日の入り ${C.hm(sun.set)}${sun.est ? ' 目安' : ''}</span></div>`;
  for (let i = 0; i < n; i++) h += `<div class="blk" data-pid="${input.plans[i].id}">${blockInner(ctx, i)}</div>`;
  if (n) h += `<div class="rrow is-${res.ret.margin < 0 ? 'late' : res.ret.status}">${retRowInner(ctx)}</div>`;
  h += `<div class="tail">${tailInner(ctx)}</div>`;
  return `<div class="flow k-scroll${n ? '' : ' is-empty'}" data-day="${day.id}">${h}</div>`;
}

function chipHTML(t, d, i) {
  const { res, input } = calcDay(t, d);
  const p = problems(res);
  const word = !input.stops.length ? ['空き', ''] : p.late ? ['不足', 'late'] : p.tight ? ['ぎりぎり', 'tight'] : ['無理なし', ''];
  const today = isToday(t, d);
  return `<button type="button" class="chip-day${i === S.day ? ' on' : ''}${today ? ' today' : ''}" data-act="day" data-i="${i}" aria-current="${i === S.day ? 'date' : 'false'}" aria-label="${i + 1}日目 ${T.dayLabel(d.date)} ${word[0]}${i === S.day ? '(もう一度押すと、この日の設定)' : ''}">`
    + `<b>${today ? '今日' : T.dayLabel(d.date)}</b><small class="${word[1]}">${word[1] ? '<i class="dot"></i>' : ''}${word[0]}</small></button>`;
}

function renderDaybar(t) {
  const bar = $('#daybar');
  bar.innerHTML = t.days.map((d, i) => chipHTML(t, d, i)).join('');
  const on = bar.children[S.day];
  if (on) {
    const l = on.offsetLeft - bar.clientWidth / 2 + on.offsetWidth / 2;
    bar.scrollTo({ left: Math.max(0, l), behavior: 'instant' });
  }
}

function renderPages(t) {
  const track = $('#days .k-track');
  const keep = {};
  $$('.flow', track).forEach((f) => { keep[f.dataset.day] = f.scrollTop; });
  const pages = t.days.map((d, i) => `<div class="page" data-i="${i}">${Math.abs(i - S.day) <= 1 ? dayHTML(t, d) : ''}</div>`).join('');
  track.innerHTML = pages;
  $$('.flow', track).forEach((f) => { if (keep[f.dataset.day]) f.scrollTop = keep[f.dataset.day]; });
  pager.go(S.day, { animate: false });
}

function renderDrawer(t) {
  const free = t.places.filter((p) => !planOfPlace(t, p.id))
    .sort((a, b) => (b.must ? 1 : 0) - (a.must ? 1 : 0) || a.created - b.created);
  const chips = free.map((p) => `<button type="button" class="chip-c" data-act="put" data-id="${p.id}" aria-label="${esc(p.name)}をこの日に入れる">`
    + `${ICON.plus}<span><b>${p.must ? ICON.flag : ''}${esc(p.name)}</b><small>${p.flight ? '飛行機' : C.dur(p.stay)}</small></span></button>`).join('');
  $('#drawer').innerHTML = `<div class="chips">${chips}<button type="button" class="chip-c ghost" data-act="quick">${ICON.plus}<span><b>${free.length ? '足す' : '行きたい所を足す'}</b></span></button></div>`;
}

// 搭乗券のように、その日の出発・帰着・判定を1行にまとめる
function summaryHTML(ctx) {
  const { day, input, res } = ctx;
  const n = input.stops.length;
  const end = (tm, lab) => `<span class="sx"><b>${C.hm(tm)}</b><small>${lab}</small></span>`;
  if (!n) return end(res.leave, '出発') + `<span class="route"><small>予定なし</small><i></i></span>` + end(day.end, 'まで') + '<span class="sv"></span>';
  const p = problems(res);
  const sv = p.late ? `<button type="button" class="sv late" data-act="first-problem" aria-label="${p.late}件 間に合わない。直し方を見る">${p.late}件 間に合わない</button>`
    : p.tight ? `<span class="sv tight">ぎりぎり ${p.tight}件</span>`
      : `<span class="sv ok">無理なし</span>`;
  return end(res.leave, '出発') + `<span class="route"><small>${n}か所 · 移動 ${C.dur(C.travelTotal(res))}</small><i></i></span>` + end(res.ret.arrive, '帰着') + sv;
}

function renderVerdict(t) {
  const v = $('#verdict');
  if (S.tab !== 'plan') {
    v.innerHTML = S.tab === 'cands' ? `<span class="muted">${t.places.length}件</span>` : `<span class="muted">${t.resv.length}件</span>`;
    return;
  }
  v.innerHTML = '';
  const d = t.days[S.day];
  $('#summary').innerHTML = d ? summaryHTML(dayCtx(t, d)) : '';
}

function renderPlan(t) {
  S.day = clamp(S.day, 0, t.days.length - 1);
  renderDaybar(t);
  renderPages(t);
  renderDrawer(t);
}

function afterDayChange() {
  const t = trip();
  if (!t) return;
  renderDaybar(t); renderVerdict(t);
  clearTimeout(afterDayChange.timer);
  afterDayChange.timer = setTimeout(() => { if (!S.drag) renderPages(t); }, 360);
}

// ---------- 並べ替え(長押し) ----------
let press = null;
function bindDrag() {
  const root = $('#days');
  root.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.row[data-pid]');
    if (!row || S.drag || (e.pointerType === 'mouse' && e.button !== 0) || row.dataset.done) return;
    const flow = row.closest('.flow');
    press = { row, flow, x: e.clientX, y: e.clientY, id: e.pointerId, timer: setTimeout(() => startDrag(e.pointerId), 380) };
  });
  addEventListener('pointermove', (e) => {
    if (S.drag && e.pointerId === S.drag.pointer) { e.preventDefault(); S.drag.lastY = e.clientY; moveDrag(); return; }
    if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) cancelPress();
  }, { passive: false });
  const up = (e) => {
    if (S.drag && e.pointerId === S.drag.pointer) endDrag(e.type === 'pointerup');
    else if (press && e.pointerId === press.id) cancelPress();
  };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  document.addEventListener('touchmove', (e) => { if (S.drag) e.preventDefault(); }, { passive: false });
  root.addEventListener('contextmenu', (e) => { if (e.target.closest('.row')) e.preventDefault(); });
}
function cancelPress() { if (press) clearTimeout(press.timer); press = null; }

function startDrag(pointer) {
  if (!press) return;
  const t = trip(), { row, flow } = press;
  const blk = row.closest('.blk');
  const blocks = $$('.blk', flow);
  const day = dayOf(t, flow.dataset.day);
  const plans = plansOf(t, day.id);
  const from = blocks.indexOf(blk);
  const min = firstMovable(dayInput(t, day, plans));
  if (from < min) { cancelPress(); return; }
  S.drag = {
    pointer, flow, blocks, blk, from, to: from, min, day, plans, H: blk.offsetHeight,
    y0: press.y, lastY: press.y, scroll0: flow.scrollTop, raf: 0,
  };
  press = null;
  blk.classList.add('lifted'); flow.classList.add('dragging');
  document.body.classList.add('is-dragging');
  autoScroll();
}

function moveDrag() {
  const d = S.drag;
  const dy = d.lastY - d.y0 + (d.flow.scrollTop - d.scroll0);
  d.blk.style.transform = `translateY(${dy}px) scale(1.02)`;
  const to = clamp(d.from + Math.round(dy / d.H), d.min, d.blocks.length - 1);
  if (to === d.to) return;
  d.to = to;
  d.blocks.forEach((b, k) => {
    if (b === d.blk) return;
    const off = d.from < to && k > d.from && k <= to ? -d.H : d.from > to && k >= to && k < d.from ? d.H : 0;
    b.style.transform = off ? `translateY(${off}px)` : '';
  });
  // 指を離す前から、全部の時刻と警告を計算し直す
  const order = d.plans.slice();
  const [m] = order.splice(d.from, 1);
  order.splice(to, 0, m);
  const t = trip(), ctx = dayCtx(t, d.day, order);
  order.forEach((p, i) => {
    const b = d.blocks.find((x) => x.dataset.pid === p.id);
    if (b) b.innerHTML = blockInner(ctx, i);
  });
  const rr = $('.rrow', d.flow);
  if (rr) { rr.className = `rrow is-${ctx.res.ret.margin < 0 ? 'late' : ctx.res.ret.status}`; rr.innerHTML = retRowInner(ctx); }
  const tail = $('.tail', d.flow);
  if (tail) tail.innerHTML = tailInner(ctx);
  d.order = order;
  $('#summary').innerHTML = summaryHTML(ctx);
}

function autoScroll() {
  const d = S.drag;
  if (!d) return;
  const r = d.flow.getBoundingClientRect();
  const edge = 48;
  let v = 0;
  if (d.lastY < r.top + edge) v = -Math.ceil((r.top + edge - d.lastY) / 6);
  else if (d.lastY > r.bottom - edge) v = Math.ceil((d.lastY - (r.bottom - edge)) / 6);
  if (v) { const before = d.flow.scrollTop; d.flow.scrollTop += v; if (d.flow.scrollTop !== before) moveDrag(); }
  d.raf = requestAnimationFrame(autoScroll);
}

function endDrag(commit) {
  const d = S.drag;
  cancelAnimationFrame(d.raf);
  S.drag = null;
  S.justDragged = Date.now();
  document.body.classList.remove('is-dragging');
  const moved = commit && d.to !== d.from && d.order;
  if (moved) {
    change((t) => { d.order.forEach((p, i) => { const x = t.plans.find((y) => y.id === p.id); if (x) x.order = i; }); });
  } else {
    d.blocks.forEach((b) => { b.style.transform = ''; });
    d.blk.classList.remove('lifted'); d.flow.classList.remove('dragging');
    render();
  }
}

// ---------- 候補を入れる ----------
function fitIn(t, day, placeId) {
  const plans = plansOf(t, day.id);
  if (plans.length >= LIMIT.plans) return { ok: false, full: true };
  const pl = placeOf(t, placeId);
  const temp = { id: '_new', placeId, dayId: day.id, stay: pl.stay ?? 60, fixed: null, departed: null };
  const input = dayInput(t, day, plans);
  return bestInsert(input, stopOf(t, temp, day));
}

let lastPut = 0;
function insertPlace(placeId, dayIndex = S.day, quiet = false) {
  const t = trip();
  if (!t || Date.now() - lastPut < 250) return null; // 連打で二重に入れない
  const day = t.days[dayIndex], pl = placeOf(t, placeId);
  if (!day || !pl || planOfPlace(t, placeId)) return null;
  const res = fitIn(t, day, placeId);
  if (res.ok) {
    lastPut = Date.now();
    const snap = JSON.stringify(t);
    const plans = plansOf(t, day.id);
    const np = { id: uid(), placeId, dayId: day.id, order: 0, stay: pl.stay ?? 60, fixed: null, departed: null };
    plans.splice(res.index, 0, np);
    plans.forEach((p, i) => { p.order = i; });
    t.plans.push(np);
    t.updated = Date.now(); save(t); render();
    const msg = `${dayIndex === S.day ? '' : dayName(t, day)}${res.index + 1}番目に入れました`;
    if (!quiet) toast(msg, () => restore(snap));
    return { ok: true, msg, index: res.index };
  }
  const why = res.full ? '1日に入れられるのは15件までです' : shortText(res);
  const other = t.days.findIndex((d, i) => i !== dayIndex && fitIn(t, d, placeId).ok);
  if (!quiet) {
    if (other >= 0) toast(`${why}。${dayName(t, t.days[other])}なら入ります`, () => insertPlace(placeId, other), `${dayName(t, t.days[other])}に入れる`);
    else toast(why);
  }
  return { ok: false, msg: why, other };
}

// ---------- 直し方を当てる ----------
function applyOp(op) {
  const t = trip();
  const p = t.plans.find((x) => x.id === op.id);
  if (!p) return;
  const pl = placeOf(t, p.placeId);
  const name = pl ? pl.name : '';
  if (op.type === 'stay') change(() => { p.stay = op.stay; }, `${name}を${op.stay}分にしました`);
  else if (op.type === 'move') change((tt) => { const ps = plansOf(tt, p.dayId).filter((x) => x !== p); ps.splice(op.index, 0, p); ps.forEach((x, i) => { x.order = i; }); }, `${name}の順番を変えました`);
  else if (op.type === 'day') moveToDay(p, op.dayId);
  else if (op.type === 'unplan') unplan(p);
}

function moveToDay(p, dayId) {
  const t = trip(), day = dayOf(t, dayId), pl = placeOf(t, p.placeId);
  const others = plansOf(t, dayId);
  if (others.length >= LIMIT.plans) { toast('その日は15件で満杯です'); return; }
  const input = dayInput(t, day, others);
  const res = bestInsert(input, stopOf(t, { ...p, fixed: null, departed: null }, day));
  if (!res.ok) { toast(`${dayName(t, day)}には入りません。${shortText(res)}`); return; }
  change((tt) => {
    const old = p.dayId;
    others.splice(res.index, 0, p);
    p.dayId = dayId; p.fixed = null; p.departed = null;
    others.forEach((x, i) => { x.order = i; });
    renumber(tt, old);
  }, `${pl.name}を${dayName(t, day)}へ移しました`);
}

function unplan(p) {
  const t = trip(), pl = placeOf(t, p.placeId);
  change((tt) => { tt.plans = tt.plans.filter((x) => x !== p); renumber(tt, p.dayId); }, `${pl ? pl.name : ''}を候補に戻しました`);
}

function fixesFor(t, day, target) {
  const input = dayInput(t, day);
  const others = t.days.filter((d) => d !== day).map((d) => ({ id: d.id, label: dayName(t, d), input: dayInput(t, d) }));
  return suggestFixes(input, target, others);
}

// ---------- 地図 ----------
function locQuery(x) {
  if (!x) return '';
  if (x.pos && C.validPos(x.pos)) return `${x.pos.lat},${x.pos.lng}`;
  return x.address || x.name || '';
}
function mapsUrl(from, to, mode) {
  const flg = { walk: 'w', car: 'd', transit: 'r' }[mode] || 'r';
  let u = `https://maps.apple.com/?daddr=${encodeURIComponent(locQuery(to))}&dirflg=${flg}`;
  const f = locQuery(from);
  if (f) u += `&saddr=${encodeURIComponent(f)}`;
  return u;
}
function gmapsUrl(from, to, mode) {
  const tm = { walk: 'walking', car: 'driving', transit: 'transit' }[mode] || 'transit';
  let u = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(locQuery(to))}&travelmode=${tm}`;
  const f = locQuery(from);
  if (f) u += `&origin=${encodeURIComponent(f)}`;
  return u;
}

// 位置: "36.56, 136.65" や地図のURLから読む。読めなければ null(推測しない)
function parsePos(text) {
  if (!text) return null;
  const s = String(text);
  const m = s.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || s.match(/[?&](?:q|ll|query|sll|daddr|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i)
    || s.match(/^\s*(-?\d{1,2}\.\d+)\s*[,、\s]\s*(-?\d{1,3}\.\d+)\s*$/);
  if (!m) return null;
  const pos = { lat: +m[1], lng: +m[2] };
  return C.validPos(pos) ? pos : null;
}
function parseMapUrl(url) {
  let name = null;
  const g = url.match(/\/maps\/place\/([^/@?]+)/);
  if (g) { try { name = decodeURIComponent(g[1].replace(/\+/g, ' ')).trim(); } catch {} }
  if (!name) {
    const q = url.match(/maps\.apple\.com\/.*[?&]q=([^&]+)/);
    if (q) { try { const v = decodeURIComponent(q[1].replace(/\+/g, ' ')).trim(); if (!parsePos(v)) name = v; } catch {} }
  }
  return { name: name ? name.slice(0, LIMIT.name) : null, pos: parsePos(url) };
}
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s.trim());
const isShortMap = (s) => /(goo\.gl|maps\.app\.goo\.gl|g\.co|bit\.ly|amzn|t\.co)\//i.test(s);

// ---------- 候補 ----------
function newPlace(t, o) {
  const kind = o.kind || 'see';
  return {
    id: uid(), name: String(o.name || '').trim().slice(0, LIMIT.name), kind, stay: o.stay ?? C.DEFAULT_STAY[kind], must: !!o.must,
    pos: o.pos || null, address: o.address || '', addressLocal: '', phone: '', hours: o.hours ?? null, closed: [], url: o.url || '', memo: '',
    flight: o.flight || null, created: Date.now() + Math.random(),
  };
}
const sameName = (t, name) => t.places.find((p) => p.name.trim() === name.trim());

function addPlace(o, { force = false } = {}) {
  const t = trip();
  const name = String(o.name || '').trim();
  if (!name) return { ok: false };
  if (t.places.length >= LIMIT.places) { toast(`候補は1つの旅に${LIMIT.places}件までです。使わない候補を消してください`); return { ok: false, keep: true }; }
  if (!force && sameName(t, name)) {
    toast(`「${name.slice(0, 20)}」は登録済みです`, () => addPlace(o, { force: true }), 'それでも追加');
    return { ok: false, dup: true };
  }
  const p = newPlace(t, { ...o, name });
  change((tt) => { tt.places.push(p); });
  if (name.length > LIMIT.name) toast(`名前は${LIMIT.name}文字までのため、後ろを切りました`);
  return { ok: true, place: p };
}

function renderCands(t) {
  const list = $('#candList');
  const free = t.places.filter((p) => !planOfPlace(t, p.id));
  const done = t.places.filter((p) => planOfPlace(t, p.id));
  const seg = $('#candSeg');
  if (!t.places.length) {
    seg.hidden = true;
    list.innerHTML = '<label class="empty" for="candInput">行きたい所を1つ書いてみる</label>';
    return;
  }
  seg.hidden = false;
  seg.innerHTML = `<button type="button" data-act="filter" data-v="todo" aria-pressed="${S.filter === 'todo'}">まだ入れていない ${free.length}</button>`
    + `<button type="button" data-act="filter" data-v="done" aria-pressed="${S.filter === 'done'}">日程に入った ${done.length}</button>`;
  const arr = (S.filter === 'todo' ? free : done).slice().sort((a, b) => (b.must ? 1 : 0) - (a.must ? 1 : 0) || a.created - b.created);
  if (!arr.length) { list.innerHTML = `<p class="empty">${S.filter === 'todo' ? 'すべて日程に入っています' : 'まだ日程に入れた候補はありません'}</p>`; return; }
  list.innerHTML = arr.map((p) => {
    const plan = planOfPlace(t, p.id);
    const di = plan ? t.days.findIndex((d) => d.id === plan.dayId) : -1;
    const side = plan
      ? `<button type="button" class="cside" data-act="goto-day" data-i="${di}">${di + 1}日目</button>`
      : `<button type="button" class="cside put" data-act="cand-put" data-id="${p.id}">入れる</button>`;
    const sub = p.flight ? `飛行機 · ${C.hm(p.flight.dep)}発` : [KIND[p.kind] || '', C.dur(p.stay), hoursText(p)].filter(Boolean).join(' · ');
    return `<div class="crow"><button type="button" class="cmain" data-act="place" data-id="${p.id}"><b>${p.must ? ICON.flag : ''}<span>${esc(p.name)}</span></b><small>${esc(sub)}</small></button>${side}</div>`;
  }).join('');
}

function submitCand() {
  const ta = $('#candInput');
  const raw = ta.value;
  const text = raw.trim();
  if (!text) { ta.focus({ preventScroll: true }); return; }
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (lines.length > 1) { ta.value = ''; autosize(ta); openBulk(lines); return; }
  if (isUrl(text)) {
    ta.value = ''; autosize(ta);
    const info = isShortMap(text) ? { name: null, pos: null } : parseMapUrl(text);
    if (info.name) { addPlace({ name: info.name, pos: info.pos, url: text }); return; }
    openSheet({ type: 'place', draft: newPlace(trip(), { name: '', url: text, pos: info.pos }), note: isShortMap(text) ? '短縮URLは中身を読めません。名前を入れてください。住所か位置も入れると、移動時間を見積もれます' : 'このURLからは場所の情報を読めませんでした。名前を入れてください' }, '#f-name');
    return;
  }
  const r = addPlace({ name: text });
  if (r.ok || r.dup) { ta.value = ''; autosize(ta); }
}

function autosize(ta) { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 96)}px`; }

// ---------- 手元 ----------
function resvKey(r, now) {
  const ts = [r.cancelBy, r.at].filter(Boolean).map((s) => Date.parse(s)).filter((x) => Number.isFinite(x));
  const fut = ts.filter((x) => x >= now - 3600000);
  if (fut.length) return [0, Math.min(...fut)];
  if (ts.length) return [1, -Math.max(...ts)];
  return [2, 0];
}
function fmtDT(s) {
  if (!s) return '';
  const [d, tm] = s.split('T');
  return `${T.dayLabel(d)} ${tm ? C.hm(C.parseHM(tm)) : ''}`.trim();
}
function renderHand(t) {
  const list = $('#handList');
  const nowL = localNowStamp(t);
  if (!t.resv.length) { list.innerHTML = '<p class="empty">予約や書類、連絡先はまだありません</p>'; return; }
  const arr = t.resv.slice().sort((a, b) => { const ka = resvKey(a, nowL), kb = resvKey(b, nowL); return ka[0] - kb[0] || ka[1] - kb[1]; });
  list.innerHTML = arr.map((r) => {
    const cb = r.cancelBy ? Date.parse(r.cancelBy) : NaN;
    let dl = '', cls = '';
    if (Number.isFinite(cb) && cb >= nowL) { dl = `<small>取消期限</small>${esc(fmtShort(r.cancelBy))}`; if (cb - nowL < 48 * 3600000) cls = 'warn'; }
    else if (r.at) dl = `<small>日時</small>${esc(fmtShort(r.at))}`;
    const sub = [r.kind === 'contact' ? r.phone : r.number ? `番号 ${r.number}` : '', dl.includes('取消') && r.at ? fmtDT(r.at) : ''].filter(Boolean).join(' · ');
    return `<button type="button" class="hrow" data-act="resv" data-id="${r.id}"><span class="hk">${RKIND[r.kind] || '予約'}</span>`
      + `<span class="hm"><b>${esc(r.title || '(名前なし)')}</b><small>${esc(sub)}</small></span><span class="hd ${cls}">${dl}</span></button>`;
  }).join('');
}
function fmtShort(s) {
  const [d, tm] = s.split('T');
  const [, m, dd] = d.split('-').map(Number);
  return `${m}/${dd} ${tm ? C.hm(C.parseHM(tm)) : ''}`.trim();
}
// 旅先の「今」を、端末の Date.parse と比べられる値にする
function localNowStamp(t) {
  const n = T.localNow(t.tz, nowMs());
  return Date.parse(`${n.date}T${C.hhmm(n.min)}`);
}

// ---------- 全体の描画 ----------
function render() {
  const t = trip();
  document.body.dataset.screen = S.tab;
  const isNew = S.view === 'new' || !t;
  document.body.dataset.view = isNew ? 'new' : 'app';
  $('#v-new').hidden = !isNew;
  $('#v-plan').hidden = isNew || S.tab !== 'plan';
  $('#v-cands').hidden = isNew || S.tab !== 'cands';
  $('#v-hand').hidden = isNew || S.tab !== 'hand';
  $('#tabs').hidden = isNew;
  if (isNew) {
    $('#tripName').textContent = '新しい旅';
    $('#verdict').innerHTML = '';
    if (!S.newBuilt) renderNew();
    return;
  }
  $('#tripName').textContent = t.name;
  $$('#tabs button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === S.tab ? 'page' : 'false'));
  if (S.tab === 'plan') renderPlan(t);
  else if (S.tab === 'cands') renderCands(t);
  else renderHand(t);
  renderVerdict(t);
  refreshSheet();
}

// ---------- 新しい旅 ----------
function tzOptions(sel) {
  const dev = T.deviceTz();
  const known = new Set(TZ.map((x) => x[0]));
  let all = [];
  try { all = Intl.supportedValuesOf('timeZone'); } catch {}
  const extra = [...new Set([sel, dev].filter((z) => z && !known.has(z)))];
  const opt = (z, l) => `<option value="${esc(z)}"${z === sel ? ' selected' : ''}>${esc(l)}</option>`;
  return extra.map((z) => opt(z, z)).join('') + TZ.map(([z, l]) => opt(z, `${l}(${z.split('/').pop().replace(/_/g, ' ')})`)).join('')
    + (all.length ? `<optgroup label="ほかの地域">${all.filter((z) => !known.has(z) && !extra.includes(z)).map((z) => opt(z, z)).join('')}</optgroup>` : '');
}

function renderNew() {
  S.newBuilt = true;
  const today = T.localNow(T.deviceTz(), nowMs()).date;
  const hasTrips = S.trips.length > 0;
  const hasSample = S.trips.some((x) => x.sample);
  $('#v-new').innerHTML = `<form id="newForm" class="newform" novalidate>
    <label class="fld"><span>行き先</span><input id="n-dest" name="dest" maxlength="60" autocomplete="off" enterkeyhint="next" placeholder="例:金沢"></label>
    <div class="fld2"><label class="fld"><span>行く日</span><input id="n-start" type="date" value="${today}"></label>
    <label class="fld"><span>帰る日</span><input id="n-end" type="date" value="${T.addDays(today, 2)}"></label></div>
    <label class="fld"><span>旅の名前</span><input id="n-name" maxlength="60" autocomplete="off" placeholder="なくても可(行き先と同じ)"></label>
    <label class="fld"><span>泊まる所</span><input id="n-stay" maxlength="60" autocomplete="off" placeholder="なくても可"></label>
    <label class="fld"><span>現地の時間帯</span><select id="n-tz">${tzOptions(T.deviceTz())}</select></label>
    <p class="form-err" id="n-err" role="alert"></p>
    <button type="submit" class="btn primary wide">作る</button>
    <div class="newform-sub">${hasTrips ? '<button type="button" class="btn" data-act="new-cancel">やめる</button>' : ''}
    ${hasSample ? '' : '<button type="button" class="btn" data-act="sample">見本の旅を見る</button>'}</div>
  </form>`;
  $('#newForm').addEventListener('submit', (e) => { e.preventDefault(); createTrip(); });
}

function createTrip() {
  const dest = $('#n-dest').value.trim(), start = $('#n-start').value, end = $('#n-end').value;
  const err = $('#n-err');
  if (!dest) { err.textContent = '行き先を入れてください'; $('#n-dest').focus({ preventScroll: true }); return; }
  if (!start || !end) { err.textContent = '行く日と帰る日を入れてください'; return; }
  if (end < start) { err.textContent = '帰る日は行く日より後にしてください'; return; }
  if (T.daysBetween(start, end) + 1 > LIMIT.days) { err.textContent = `1つの旅は${LIMIT.days}日までです`; return; }
  if (S.trips.filter((x) => !x.sample).length >= LIMIT.trips) { err.textContent = `旅は${LIMIT.trips}件までです。終わった旅を書き出して消すと、新しく作れます`; return; }
  const stayName = $('#n-stay').value.trim();
  const id = uid();
  const t = {
    v: 1, id, sample: false, name: ($('#n-name').value.trim() || dest).slice(0, LIMIT.name), dest, start, end,
    tz: $('#n-tz').value || T.deviceTz(), currency: 'JPY', created: Date.now(), updated: Date.now(),
    days: T.dateRange(start, end).map((date) => newDay(date, stayName ? { name: stayName, address: '', pos: null } : null)),
    places: [], plans: [], legs: {}, resv: [],
  };
  S.trips.push(t); S.tripId = id; S.view = 'app'; S.tab = 'plan'; S.newBuilt = false;
  S.day = Math.max(0, todayIndex(t));
  save(t); db.setMeta('lastTrip', id);
  render();
}
const newDay = (date, stay) => ({ id: uid(), date, start: 540, end: 1260, stay: stay ? { ...stay } : null, origin: null, ret: null, tz: null, departed: null });

// 日程を変える。消える日の予定は候補に戻す(削除しない)
function applyDates(t, start, end) {
  if (!start || !end || end < start) { toast('帰る日は行く日より後にしてください'); return false; }
  if (T.daysBetween(start, end) + 1 > LIMIT.days) { toast(`1つの旅は${LIMIT.days}日までです`); return false; }
  const dates = T.dateRange(start, end);
  const byDate = new Map(t.days.map((d) => [d.date, d]));
  const removed = t.days.filter((d) => !dates.includes(d.date));
  const back = t.plans.filter((p) => removed.some((d) => d.id === p.dayId));
  let last = null;
  t.days = dates.map((date) => {
    const d = byDate.get(date) || newDay(date, last ? last.stay : (t.days[0] && t.days[0].stay));
    last = d; return d;
  });
  t.plans = t.plans.filter((p) => !back.includes(p));
  t.start = start; t.end = end;
  return back.length;
}

// ---------- シート ----------
function openSheet(spec, focusSel) {
  S.sheet = spec;
  const body = $('#sheetBody');
  body.innerHTML = sheetHTML() || '';
  $('#sheet').setAttribute('aria-label', spec.title || 'シート');
  document.body.classList.add('sheet-open');
  body.scrollTop = 0;
  if (sheet.isOpen) { if (focusSel) { const f = $(focusSel, body); if (f) f.focus({ preventScroll: true }); } return; }
  sheet.open({ focus: focusSel ? `#sheetBody ${focusSel}` : null });
}
function closeSheet() { sheet.close(); }

function refreshSheet() {
  if (!S.sheet || !sheet.isOpen) return;
  const html = sheetHTML();
  if (html == null) { closeSheet(); return; }
  const body = $('#sheetBody');
  const active = document.activeElement;
  const typing = active && body.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
  if (typing) {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    $$('[data-live]', body).forEach((el) => {
      const n = tpl.content.querySelector(`[data-live="${el.dataset.live}"]`);
      if (n && n.innerHTML !== el.innerHTML) el.innerHTML = n.innerHTML;
    });
  } else {
    const st = body.scrollTop;
    body.innerHTML = html;
    body.scrollTop = st;
  }
}

function sheetHTML() {
  const s = S.sheet, t = trip();
  if (!s) return null;
  switch (s.type) {
    case 'item': return t && itemSheet(t, s);
    case 'ret': return t && retSheet(t, s);
    case 'place': return t && placeSheet(t, s);
    case 'quick': return t && quickSheet(t, s);
    case 'put': return t && putSheet(t, s);
    case 'bulk': return t && bulkSheet(t, s);
    case 'day': return t && daySheet(t, s);
    case 'trip': return tripSheet(t, s);
    case 'resv': return t && resvSheet(t, s);
    case 'import': return importSheet(s);
    default: return null;
  }
}

const head = (title, sub) => `<header class="sh-head"><div><h2>${esc(title)}</h2>${sub ? `<p class="sh-sub">${sub}</p>` : ''}</div><button type="button" class="icon-btn" data-k-close data-act="close" aria-label="閉じる">${ICON.close}</button></header>`;
const seg = (act, items, cur, label) => `<div class="seg" role="group" aria-label="${esc(label || '')}">${items.map(([v, l]) => `<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${l}</button>`).join('')}</div>`;
const field = (label, inner, cls = '') => `<label class="fld ${cls}"><span>${label}</span>${inner}</label>`;
const TIME_LABEL = { fixed: '固定する時刻', open: '開く時刻', close: '閉まる時刻', last: '最終入場・注文終了', start: '出発する時刻', end: '戻りたい時刻', 'fl.dep': '出発時刻', 'fl.arr': '到着時刻' };
const timeIn = (id, v, f) => `<input id="${id}" type="time" data-f="${f}" value="${v == null ? '' : C.hhmm(v)}" aria-label="${TIME_LABEL[f] || '時刻'}">`;

function statusLine(row, s) {
  if (row.status === 'done') return `${C.hm(row.depart)}に出た`;
  const base = s.flight ? `${C.hm(row.arrive)}に空港 · ${C.hm(s.flight.dep)}発` : `${C.hm(row.arrive)}着${row.wait > 0 ? ` · ${C.hm(row.start)}から` : ''} · ${C.hm(row.depart)}に出る`;
  let st = '';
  if (row.status === 'late') st = `<b class="late">${C.rowLabel(row)}</b>(${C.REASON_LABEL[row.reason]} ${C.hm(row.limit)})`;
  else if (row.status === 'tight') st = `<b class="tight">${C.rowLabel(row)}</b>(${C.REASON_LABEL[row.reason]} ${C.hm(row.limit)})`;
  else if (row.status === 'closed') st = '<b class="late">この日は定休日</b>';
  else if (row.status === 'unknown') st = '<span class="muted">営業時間は未確認</span>';
  return `${base}${st ? `<br>${st}` : ''}`;
}

function fixList(fixes) {
  if (!fixes.length) return '<p class="muted">この日の中で直す方法が見つかりません。滞在時間を短くするか、戻りたい時刻を遅くしてください</p>';
  return `<p class="fix-h">直し方(押すまで予定は変わりません)</p>` + fixes.map((f, i) => `<button type="button" class="fix" data-act="fix" data-i="${i}"><b>${esc(f.title)}</b><small>${esc(f.text)}</small></button>`).join('');
}

function itemSheet(t, s) {
  const p = t.plans.find((x) => x.id === s.pid);
  if (!p) return null;
  const day = dayOf(t, p.dayId), pl = placeOf(t, p.placeId);
  if (!day || !pl) return null;
  const ctx = dayCtx(t, day);
  const i = ctx.input.plans.findIndex((x) => x.id === p.id);
  const row = ctx.res.rows[i], stop = ctx.input.stops[i], leg = ctx.res.legs[i];
  const bad = row.status === 'late' || row.status === 'closed';
  s.fixes = bad ? fixesFor(t, day, p.id) : [];
  const n = ctx.input.stops.length, min = firstMovable(ctx.input);
  const prevKey = i === 0 ? `o:${day.id}` : (ctx.input.plans[i - 1] && placeOf(t, ctx.input.plans[i - 1].placeId)?.flight ? `${ctx.input.plans[i - 1].placeId}:out` : ctx.input.plans[i - 1].placeId);
  s.legKey = C.legKey(prevKey, pl.id);
  const spec = t.legs[s.legKey] || {};
  const prevLoc = i === 0 ? originOf(t, day) : (() => { const q = placeOf(t, ctx.input.plans[i - 1].placeId); return q && q.flight ? { pos: q.flight.posTo, name: q.flight.to } : q; })();
  const toLoc = pl.flight ? { pos: pl.pos, name: pl.flight.from || pl.name } : pl;
  const resv = t.resv.filter((r) => r.placeId === pl.id);
  const done = p.departed != null;

  let h = head(pl.name, `${dayName(t, day)} ${T.dayLabel(day.date)}`);
  h += `<p class="sh-status" data-live="status">${statusLine(row, stop)}</p>`;
  h += `<div data-live="fix">${bad && !done ? fixList(s.fixes) : ''}</div>`;
  if (!pl.flight && !done) {
    h += `<section class="sec grp"><div class="line"><span class="ll">滞在</span><div class="stepper"><button type="button" class="btn" data-act="stay" data-v="-15" aria-label="15分減らす">−15</button>`
      + `<label class="num"><input id="f-stay" inputmode="numeric" pattern="[0-9]*" data-f="stay" value="${p.stay}" aria-label="滞在(分)"><span>分</span></label>`
      + `<button type="button" class="btn" data-act="stay" data-v="15" aria-label="15分増やす">+15</button></div></div>`
      + `<div class="line"><span class="ll">時刻を固定</span><div class="lr"><button type="button" class="switch" role="switch" aria-checked="${p.fixed != null}" data-act="fixed" aria-label="時刻を固定"><i></i></button>`
      + `${p.fixed != null ? timeIn('f-fixed', p.fixed, 'fixed') : '<span class="muted">予約のある予定に</span>'}</div></div></section>`;
  }
  if (!done) {
    h += `<section class="sec grp"><h3>ここまでの移動${leg.estimate ? `<span>目安 ${C.dur(leg.min)}</span>` : ''}</h3>`
      + `<div class="line"><span class="ll">手段</span>${seg('mode', [['walk', '徒歩'], ['transit', '電車・バス'], ['car', '車']], spec.mode || leg.mode || '', '移動手段')}</div>`
      + `<div class="line"><span class="ll">時間</span><div class="lr"><label class="num"><input id="f-leg" inputmode="numeric" pattern="[0-9]*" data-f="legmin" value="${spec.min ?? ''}" placeholder="${leg.estimate ? leg.min : ''}" aria-label="移動時間(分)"><span>分</span></label>`
      + `<span class="muted">${spec.min != null ? '入れた時間で計算' : '空欄なら目安'}</span></div></div>`
      + `<div class="line"><span class="ll">経路</span><p class="links"><a href="${esc(mapsUrl(prevLoc, toLoc, spec.mode || leg.mode))}" target="_blank" rel="noopener">Appleマップ</a><a href="${esc(gmapsUrl(prevLoc, toLoc, spec.mode || leg.mode))}" target="_blank" rel="noopener">Googleマップ</a></p></div></section>`;
  }
  if (i === n - 1) {
    const rk = C.legKey(pl.flight ? `${pl.id}:out` : pl.id, `r:${day.id}`), rs = t.legs[rk] || {}, rl = ctx.res.legs[n];
    s.retKey = rk;
    h += `<section class="sec grp"><h3>${esc(locName(retOf(t, day), '泊まる所'))}までの移動${rl.estimate ? `<span>目安 ${C.dur(rl.min)}</span>` : ''}</h3>`
      + `<div class="line"><span class="ll">手段</span>${seg('rmode', [['walk', '徒歩'], ['transit', '電車・バス'], ['car', '車']], rs.mode || rl.mode || '', '移動手段')}</div>`
      + `<div class="line"><span class="ll">時間</span><div class="lr"><label class="num"><input inputmode="numeric" pattern="[0-9]*" data-f="retmin" value="${rs.min ?? ''}" placeholder="${rl.estimate ? rl.min : ''}" aria-label="移動時間(分)"><span>分</span></label></div></div></section>`;
  }
  if (!done) {
    h += `<section class="sec grp"><h3>並び</h3><div class="grid4">`
      + `<button type="button" class="btn" data-act="up" ${i <= min ? 'disabled' : ''}>前へ</button>`
      + `<button type="button" class="btn" data-act="down" ${i >= n - 1 ? 'disabled' : ''}>後ろへ</button>`
      + `<button type="button" class="btn" data-act="other-day" aria-expanded="${!!s.moveOpen}">別の日へ</button>`
      + `<button type="button" class="btn" data-act="unplan">候補に戻す</button></div>`
      + `<div data-live="days">${s.moveOpen ? dayChoices(t, p, day) : ''}</div></section>`;
  }
  h += infoSection(t, pl, resv);
  h += `<section class="sec"><button type="button" class="btn wide" data-act="edit-place">${pl.flight ? '飛行機の情報を直す' : '場所の情報を直す'}</button></section>`;
  return h;
}

function dayChoices(t, p, day) {
  const rows = t.days.map((d) => {
    if (d === day) return '';
    const res = fitIn(t, d, p.placeId === undefined ? null : p.placeId);
    const lab = `${dayName(t, d)} ${T.dayLabel(d.date)}`;
    if (res.ok) return `<button type="button" class="btn wide left" data-act="to-day" data-day="${d.id}"><b>${lab}</b><small>${res.index + 1}番目に入ります</small></button>`;
    return `<div class="nofit"><b>${lab}</b><small>${res.full ? '15件で満杯' : shortText(res)}</small></div>`;
  }).join('');
  return `<div class="daylist">${rows || '<p class="muted">ほかの日がありません</p>'}</div>`;
}

function infoSection(t, pl, resv) {
  const rows = [];
  const addr = pl.addressLocal || pl.address;
  if (pl.address) rows.push(`<div class="info"><span>住所</span><p>${esc(pl.address)}</p></div>`);
  if (pl.addressLocal) rows.push(`<div class="info"><span>現地の住所</span><p>${esc(pl.addressLocal)}</p></div>`);
  if (addr) rows.push(`<button type="button" class="btn wide" data-act="driver">住所を大きく表示(運転手に見せる)</button>`);
  if (pl.phone) rows.push(`<div class="info"><span>電話</span><p><a href="tel:${esc(pl.phone.replace(/[^\d+]/g, ''))}">${esc(pl.phone)}</a></p></div>`);
  for (const r of resv) rows.push(`<button type="button" class="info btnlike" data-act="resv" data-id="${r.id}"><span>${RKIND[r.kind] || '予約'}</span><p><b>${esc(r.number || '番号なし')}</b> ${esc(r.title)}</p></button>`);
  if (pl.memo) rows.push(`<div class="info"><span>メモ</span><p>${esc(pl.memo)}</p></div>`);
  if (pl.url) rows.push(`<div class="info"><span>URL</span><p><a href="${esc(pl.url)}" target="_blank" rel="noopener">${esc(pl.url)}</a></p></div>`);
  if (!pl.flight && pl.hours !== undefined) rows.push(`<div class="info"><span>営業時間</span><p>${esc(hoursText(pl))}</p></div>`);
  return rows.length ? `<section class="sec grp"><h3>情報</h3>${rows.join('')}</section>` : '';
}

function retSheet(t, s) {
  const day = t.days[S.day];
  if (!day) return null;
  const ctx = dayCtx(t, day);
  const r = ctx.res.ret;
  if (!ctx.input.stops.length) return null;
  s.fixes = r.margin < 0 ? fixesFor(t, day, 'ret') : [];
  return head(`${locName(retOf(t, day), '泊まる所')}に戻る`, `${dayName(t, day)} ${T.dayLabel(day.date)}`)
    + `<p class="sh-status" data-live="status">${C.hm(r.arrive)}に着く · 戻りたい時刻 ${C.hm(day.end)}${r.margin < 0 ? `<br><b class="late">${C.dur(-r.margin)}足りない</b>` : ''}</p>`
    + `<div data-live="fix">${r.margin < 0 ? fixList(s.fixes) : '<p class="muted">間に合っています</p>'}</div>`
    + `<section class="sec"><button type="button" class="btn wide" data-act="open-day">戻りたい時刻と泊まる所を変える</button></section>`;
}

function hoursFields(pl, s) {
  const h = pl.hours;
  const mode = s.hmode || (!h ? 'unknown' : h === '24h' ? '24h' : 'time');
  s.hmode = mode;
  let x = seg('hmode', [['unknown', '未確認'], ['time', '時刻'], ['24h', '終日']], mode, '営業時間');
  if (mode === 'time') {
    const hh = h && h !== '24h' ? h : {};
    x += `<div class="row3">${timeIn('f-open', hh.open, 'open')}<span>〜</span>${timeIn('f-close', hh.close, 'close')}</div>`
      + field(pl.kind === 'food' ? '注文終了' : '最終入場', timeIn('f-last', hh.last, 'last'));
  }
  x += `<p class="lbl">定休日</p><div class="week">${T.WEEK.map((w, i) => `<button type="button" data-act="closed" data-v="${i}" aria-pressed="${(pl.closed || []).includes(i)}">${w}</button>`).join('')}</div>`;
  return x;
}

function placeSheet(t, s) {
  const isNew = !!s.draft;
  const pl = isNew ? s.draft : placeOf(t, s.id);
  if (!pl) return null;
  const planned = !isNew && planOfPlace(t, pl.id);
  let h = head(isNew ? '候補を足す' : '場所の情報', planned ? `${dayName(t, dayOf(t, planned.dayId))}に入っています` : '');
  if (s.note) h += `<p class="note">${esc(s.note)}</p>`;
  h += field('名前', `<input id="f-name" data-f="name" maxlength="${LIMIT.name}" value="${esc(pl.name)}" autocomplete="off" enterkeyhint="done">`);
  h += `<p class="lbl">種類</p>` + seg('kind', [['see', '見る所'], ['food', '食事'], ['shop', '買い物'], ['rest', '休憩'], ['flight', '飛行機']], pl.kind, '種類');
  if (pl.kind === 'flight') {
    const f = pl.flight || {};
    const dayDate = planned ? dayOf(t, planned.dayId).date : t.start;
    const durMin = f.dep != null && f.arr != null
      ? (f.arr + (f.arrDay || 0) * 1440 - T.tzOffset(f.arrTz || t.tz, T.addDays(dayDate, f.arrDay || 0))) - (f.dep - T.tzOffset(f.depTz || t.tz, dayDate)) : null;
    h += `<div class="fld2">${field('出発する空港', `<input data-f="fl.from" value="${esc(f.from || '')}" maxlength="40">`)}${field('出発(現地時刻)', timeIn('f-dep', f.dep, 'fl.dep'))}</div>`
      + field('出発地の時間帯', `<select data-f="fl.depTz">${tzOptions(f.depTz || t.tz)}</select>`)
      + `<div class="fld2">${field('到着する空港', `<input data-f="fl.to" value="${esc(f.to || '')}" maxlength="40">`)}${field('到着(現地時刻)', timeIn('f-arr', f.arr, 'fl.arr'))}</div>`
      + field('到着地の時間帯', `<select data-f="fl.arrTz">${tzOptions(f.arrTz || t.tz)}</select>`)
      + `<p class="lbl">到着日</p>` + seg('arrday', [['-1', '前日'], ['0', '同じ日'], ['1', '翌日']], f.arrDay || 0, '到着日')
      + `<p class="sh-status" data-live="flight">${durMin != null ? `所要 ${C.dur(durMin)}(アプリが計算)` : '出発と到着の時刻を入れると、所要時間を計算します'}</p>`
      + `<div class="fld2">${field('搭乗手続き(分前)', `<input inputmode="numeric" data-f="fl.buffer" value="${f.buffer ?? 90}">`)}${field('到着後に出るまで(分)', `<input inputmode="numeric" data-f="fl.after" value="${f.after ?? 45}">`)}</div>`;
  } else {
    h += `<p class="lbl">滞在</p><div class="row2"><label class="num"><input inputmode="numeric" pattern="[0-9]*" data-f="pstay" value="${pl.stay}" aria-label="滞在(分)"><span>分</span></label>`
      + `<button type="button" class="switch" role="switch" aria-checked="${!!pl.must}" data-act="must"><i></i>絶対行く</button></div>`;
    h += `<p class="lbl">営業時間</p>` + hoursFields(pl, s);
  }
  h += field('住所', `<input data-f="address" value="${esc(pl.address)}" autocomplete="off">`);
  if (!pl.flight) h += field('現地語の住所', `<input data-f="addressLocal" value="${esc(pl.addressLocal)}" autocomplete="off" placeholder="運転手に見せる用">`);
  h += `<p class="lbl">地図の位置</p><div class="row2"><input class="grow" data-f="pos" value="${pl.pos ? `${pl.pos.lat}, ${pl.pos.lng}` : ''}" placeholder="36.5613, 136.6562 または地図のURL" autocomplete="off" aria-label="地図の位置">`
    + `<button type="button" class="btn" data-act="here">現在地</button></div>`
    + `<p class="muted" data-live="pos">${pl.pos ? '位置から移動時間を見積もります(目安)' : '位置がないと、移動は仮に20分(目安)で計算します'}</p>`;
  if (!pl.flight) h += field('電話', `<input type="tel" data-f="phone" value="${esc(pl.phone)}" autocomplete="off">`);
  h += field('URL', `<input type="url" data-f="url" value="${esc(pl.url)}" autocomplete="off">`);
  h += field('メモ', `<textarea data-f="memo" rows="3" placeholder="カード番号やパスポート番号は書かないでください">${esc(pl.memo)}</textarea>`);
  if (isNew) h += `<div class="sh-foot"><button type="button" class="btn primary wide" data-act="place-add">候補に入れる</button></div>`;
  else h += `<section class="sec"><button type="button" class="btn wide danger" data-act="place-del">${planned ? '日程と候補から消す' : '候補から消す'}</button></section>`;
  return h;
}

function quickSheet(t, s) {
  const day = dayOf(t, s.dayId);
  if (!day) return null;
  return head('行きたい所を足す', `${dayName(t, day)} ${T.dayLabel(day.date)}に、無理のない位置で入れます`)
    + `<form class="quick" data-form="quick"><textarea id="q-name" rows="1" maxlength="${LIMIT.name}" placeholder="名前(例:市場)" enterkeyhint="done" autocomplete="off"></textarea><button type="submit" class="btn primary">入れる</button></form>`
    + seg('qkind', [['see', '見る所'], ['food', '食事'], ['shop', '買い物'], ['rest', '休憩']], s.kind || 'see', '種類')
    + `<ul class="qlog" data-live="log">${(s.log || []).map((l) => `<li class="${l.ok ? '' : 'late'}">${esc(l.text)}</li>`).join('')}</ul>`;
}

function putSheet(t, s) {
  const pl = placeOf(t, s.id);
  if (!pl) return null;
  if (planOfPlace(t, pl.id)) return null;
  return head(`${pl.name}を入れる日`) + `<div class="daylist">${t.days.map((d) => {
    const res = fitIn(t, d, pl.id), lab = `${dayName(t, d)} ${T.dayLabel(d.date)}`;
    if (res.ok) return `<button type="button" class="btn wide left" data-act="put-day" data-day="${d.id}"><b>${lab}</b><small>${res.index + 1}番目に入ります</small></button>`;
    return `<div class="nofit"><b>${lab}</b><small>${res.full ? '15件で満杯' : shortText(res)}</small></div>`;
  }).join('')}</div>`;
}

function bulkSheet(t, s) {
  return head(`貼り付けた${s.lines.length}行`, '1行を1件として候補に入れます')
    + `<ul class="bulk">${s.lines.map((l, i) => `<li><button type="button" class="check" role="checkbox" aria-checked="${l.on}" data-act="bulk-toggle" data-i="${i}"><i></i><span>${esc(l.name)}</span>${l.dup ? '<small>登録済みです</small>' : ''}${l.long ? '<small>60文字に短縮</small>' : ''}</button></li>`).join('')}</ul>`
    + `<div class="sh-foot" data-live="bulkfoot"><button type="button" class="btn primary wide" data-act="bulk-add">${s.lines.filter((l) => l.on).length}件を入れる</button></div>`;
}

function openBulk(lines) {
  const t = trip();
  const seen = new Set();
  const items = lines.map((name) => {
    const n = name.slice(0, LIMIT.name), dup = !!sameName(t, n) || seen.has(n);
    seen.add(n);
    return { name: n, dup, long: name.length > LIMIT.name, on: !dup };
  });
  openSheet({ type: 'bulk', lines: items, title: 'まとめて登録' });
}

function daySheet(t, s) {
  const day = dayOf(t, s.dayId);
  if (!day) return null;
  const i = t.days.indexOf(day);
  const prev = i > 0 ? t.days[i - 1].stay : null;
  const sun = sunFor(t, day);
  const loc = (key, x) => `<div class="locf">${field('名前', `<input data-f="${key}.name" value="${esc(x && x.name || '')}" maxlength="60" autocomplete="off">`)}`
    + field('住所', `<input data-f="${key}.address" value="${esc(x && x.address || '')}" autocomplete="off">`)
    + field('地図の位置', `<input data-f="${key}.pos" value="${x && x.pos ? `${x.pos.lat}, ${x.pos.lng}` : ''}" placeholder="緯度, 経度 または地図のURL" autocomplete="off">`) + '</div>';
  return head(`${dayName(t, day)} ${T.dayLabel(day.date)}`, `日の出 ${C.hm(sun.rise)} · 日の入り ${C.hm(sun.set)}${sun.est ? '(位置がないため目安)' : ''}`)
    + `<div class="fld2">${field('出発する時刻', timeIn('d-start', day.start, 'start'))}${field('戻りたい時刻', timeIn('d-end', day.end, 'end'))}</div>`
    + `<p class="lbl">泊まる所</p>${loc('stay', day.stay)}`
    + `<button type="button" class="check" role="checkbox" aria-checked="${s.after !== false}" data-act="stay-after"><i></i><span>次の日からも同じ所にする</span></button>`
    + `<p class="lbl">出発地</p>` + seg('omode', [['prev', i > 0 ? '前の夜の宿' : '泊まる所'], ['custom', '別の場所']], day.origin ? 'custom' : 'prev', '出発地')
    + (day.origin ? loc('origin', day.origin) : `<p class="muted">${esc(locName(i > 0 ? prev : day.stay, '未設定'))}から出ます</p>`)
    + `<p class="lbl">帰着地</p>` + seg('rmode2', [['stay', '泊まる所'], ['custom', '別の場所(空港など)']], day.ret ? 'custom' : 'stay', '帰着地')
    + (day.ret ? loc('ret', day.ret) : '')
    + field('この日の時間帯', `<select data-f="tz">${tzOptions(day.tz || t.tz)}</select>`);
}

function tripSheet(t, s) {
  const mine = S.trips.filter((x) => !x.sample), samp = S.trips.find((x) => x.sample);
  const rowT = (x) => `<button type="button" class="btn wide left${x.id === S.tripId ? ' on' : ''}" data-act="switch-trip" data-id="${x.id}"><b>${esc(x.name)}${x.sample ? ' <span class="tag">見本</span>' : ''}</b><small>${T.dayLabel(x.start)}〜${T.dayLabel(x.end)}${x.id === S.tripId ? ' · 表示中' : ''}</small></button>`;
  let h = head('旅');
  h += `<div class="daylist">${mine.map(rowT).join('')}${samp ? rowT(samp) : ''}</div>`;
  h += `<div class="grid2"><button type="button" class="btn" data-act="new-trip">${ICON.plus}新しい旅</button>`
    + (samp ? '<button type="button" class="btn danger" data-act="sample-del">見本を消す</button>' : '<button type="button" class="btn" data-act="sample">見本を入れる</button>') + '</div>';
  if (t) {
    h += `<section class="sec"><h3>この旅</h3>`
      + field('旅の名前', `<input data-f="t.name" value="${esc(t.name)}" maxlength="60" autocomplete="off">`)
      + field('行き先', `<input data-f="t.dest" value="${esc(t.dest)}" maxlength="60" autocomplete="off">`)
      + `<div class="fld2">${field('行く日', `<input type="date" data-f="t.start" value="${t.start}">`)}${field('帰る日', `<input type="date" data-f="t.end" value="${t.end}">`)}</div>`
      + `<p class="muted">日程を短くすると、消える日の予定は候補に戻ります</p>`
      + field('現地の時間帯', `<select data-f="t.tz">${tzOptions(t.tz)}</select>`)
      + field('通貨', `<select data-f="t.currency">${CURRENCIES.map((c) => `<option${c === t.currency ? ' selected' : ''}>${c}</option>`).join('')}</select>`)
      + `<button type="button" class="btn wide danger" data-act="trip-del">この旅を消す</button></section>`;
  }
  h += `<section class="sec"><h3>控え</h3><div class="grid2"><button type="button" class="btn" data-act="export">書き出す</button>`
    + `<label class="btn filebtn">読み込む<input type="file" accept=".json,application/json" data-act="import-file" hidden></label></div>`
    + `<p class="muted">${S.storage ? 'この端末の中だけに保存しています。機種変更や削除に備えて、ときどき書き出してください' : 'この画面では端末に保存できません(プライベートブラウズなど)。閉じると消えるため、書き出してください'}</p>`
    + `<p class="muted">${navigator.serviceWorker && navigator.serviceWorker.controller ? '電波がなくても開けます' : '電波がなくても開くには、一度オンラインで開き直してください'}</p></section>`;
  return h;
}

function resvSheet(t, s) {
  const isNew = !!s.draft;
  const r = isNew ? s.draft : t.resv.find((x) => x.id === s.id);
  if (!r) return null;
  let h = head(isNew ? '予約・書類・連絡先を足す' : (r.title || RKIND[r.kind]));
  if (!isNew && (r.number || r.phone)) {
    h += `<div class="bignum">${r.number ? `<p><span>${r.kind === 'doc' ? '番号' : '予約番号'}</span><b>${esc(r.number)}</b></p>` : ''}`
      + `${r.phone ? `<p><span>電話</span><a href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a></p>` : ''}</div>`;
  }
  h += seg('rkind', [['resv', '予約'], ['doc', '書類'], ['contact', '連絡先']], r.kind, '種類')
    + field('名前', `<input id="r-title" data-f="title" value="${esc(r.title)}" maxlength="60" autocomplete="off">`)
    + (r.kind !== 'contact' ? field(r.kind === 'doc' ? '番号' : '予約番号', `<input data-f="number" value="${esc(r.number)}" autocomplete="off" autocapitalize="characters"${r.kind === 'doc' ? ' placeholder="予約番号・便名など"' : ''}>`) : '')
    + (r.kind !== 'contact' ? field('日時', `<input type="datetime-local" data-f="at" value="${esc(r.at)}">`) + field('取消期限', `<input type="datetime-local" data-f="cancelBy" value="${esc(r.cancelBy)}">`) : '')
    + field('連絡先の電話', `<input type="tel" data-f="phone" value="${esc(r.phone)}" autocomplete="off">`)
    + (r.kind !== 'contact' ? `<div class="fld2">${field('金額', `<input inputmode="decimal" data-f="amount" value="${esc(r.amount)}">`)}${field('通貨', `<select data-f="currency">${CURRENCIES.map((c) => `<option${c === (r.currency || t.currency) ? ' selected' : ''}>${c}</option>`).join('')}</select>`)}</div>` : '')
    + field('場所', `<select data-f="placeId"><option value="">なし</option>${t.places.map((p) => `<option value="${p.id}"${p.id === r.placeId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`)
    + field('メモ', `<textarea data-f="memo" rows="3" placeholder="カード番号やパスポート番号は書かないでください">${esc(r.memo)}</textarea>`)
    + `<p class="lbl">画像</p><div class="thumbs" data-live="thumbs">${(r.images || []).map((id) => `<button type="button" class="thumb" data-act="img" data-id="${id}" aria-label="画像を開く"><img data-blob="${id}" alt=""></button>`).join('')}`
    + `<label class="thumb add">${ICON.plus}<span>足す</span><input type="file" accept="image/*" data-act="img-add" hidden multiple></label></div>`;
  if (isNew) h += `<div class="sh-foot"><button type="button" class="btn primary wide" data-act="resv-add">入れる</button></div>`;
  else h += `<section class="sec"><button type="button" class="btn wide danger" data-act="resv-del">消す</button></section>`;
  return h;
}

function importSheet(s) {
  const same = s.trips.filter((x) => S.trips.some((y) => y.id === x.id)).length;
  return head('読み込む', `${s.trips.length}件の旅: ${s.trips.map((x) => esc(x.name)).join('、')}`)
    + seg('imode', [['add', '別の旅として追加'], ['replace', '同じ旅を置き換える']], s.mode, '読み込み方')
    + `<p class="muted">${s.mode === 'add' ? '今のデータはそのまま残ります' : same ? `${same}件の旅を、ファイルの内容で置き換えます` : '置き換える旅がないため、追加になります'}</p>`
    + `<div class="sh-foot"><button type="button" class="btn primary wide" data-act="import-go">読み込む</button></div>`;
}

async function fillBlobs() {
  for (const img of $$('img[data-blob]')) {
    if (img.src) continue;
    const b = await db.getBlob(img.dataset.blob);
    if (b) img.src = URL.createObjectURL(b);
  }
}

// ---------- 入力の受け付け ----------
function onField(el) {
  const f = el.dataset.f, v = el.value, s = S.sheet, t = trip();
  if (!s) return;
  if (s.type === 'item') {
    const p = t.plans.find((x) => x.id === s.pid);
    if (!p) return;
    if (f === 'stay') { const n = parseInt(v, 10); if (Number.isFinite(n) && n >= 0 && n <= 1440) change(() => { p.stay = n; }); }
    else if (f === 'fixed') { const m = C.parseHM(v); if (m != null) change(() => { p.fixed = m; }); }
    else if (f === 'legmin') setLeg(s.legKey, v);
    else if (f === 'retmin') setLeg(s.retKey, v);
    return;
  }
  if (s.type === 'place') return placeField(t, s, f, v);
  if (s.type === 'day') return dayField(t, s, f, v);
  if (s.type === 'trip') return tripField(t, f, v, el);
  if (s.type === 'resv') {
    const r = s.draft || t.resv.find((x) => x.id === s.id);
    if (!r) return;
    const val = f === 'title' ? v.slice(0, LIMIT.name) : f === 'placeId' ? (v || null) : v;
    if (s.draft) { r[f] = val; return; }
    change(() => { r[f] = val; });
  }
}

function setLeg(key, v) {
  if (!key) return;
  const n = v.trim() === '' ? null : parseInt(v, 10);
  if (n != null && (!Number.isFinite(n) || n < 0 || n > 1440)) return;
  change((t) => {
    const cur = { ...(t.legs[key] || {}) };
    if (n == null) delete cur.min; else cur.min = n;
    if (cur.min == null && !cur.mode) delete t.legs[key]; else t.legs[key] = cur;
  });
}
function setMode(key, mode) {
  change((t) => {
    const cur = { ...(t.legs[key] || {}) };
    if (cur.mode === mode) delete cur.mode; else cur.mode = mode;
    if (cur.min == null && !cur.mode) delete t.legs[key]; else t.legs[key] = cur;
  });
}

function placeField(t, s, f, v) {
  const pl = s.draft || placeOf(t, s.id);
  if (!pl) return;
  const set = (fn) => { if (s.draft) { fn(pl); refreshSheet(); } else change(() => fn(pl)); };
  if (f === 'name') { const n = v.trim().slice(0, LIMIT.name); if (n || s.draft) set((p) => { p.name = n; }); }
  else if (f === 'pstay') { const n = parseInt(v, 10); if (Number.isFinite(n) && n >= 0 && n <= 1440) set((p) => { p.stay = n; }); }
  else if (['open', 'close', 'last'].includes(f)) {
    const m = v ? C.parseHM(v) : null;
    set((p) => {
      const h = p.hours && p.hours !== '24h' ? { ...p.hours } : { ...(s.hdraft || {}) };
      if (m == null) delete h[f]; else h[f] = m;
      s.hdraft = h;
      p.hours = h.open != null && h.close != null ? h : null;
    });
  } else if (f === 'pos') { const pos = v.trim() ? parsePos(v) : null; if (pos || !v.trim()) set((p) => { p.pos = pos; }); }
  else if (['address', 'addressLocal', 'phone', 'url', 'memo'].includes(f)) set((p) => { p[f] = v; });
  else if (f.startsWith('fl.')) {
    const k = f.slice(3);
    set((p) => {
      p.flight = { ...(p.flight || {}) };
      if (k === 'dep' || k === 'arr') p.flight[k] = C.parseHM(v);
      else if (k === 'buffer' || k === 'after') { const n = parseInt(v, 10); if (Number.isFinite(n)) p.flight[k] = n; }
      else p.flight[k] = v;
      if (!p.name || /→/.test(p.name)) p.name = `${p.flight.from || '出発'} → ${p.flight.to || '到着'}`.slice(0, LIMIT.name);
    });
  }
}

function dayField(t, s, f, v) {
  const day = dayOf(t, s.dayId);
  if (!day) return;
  if (f === 'start' || f === 'end') { const m = C.parseHM(v); if (m != null) change(() => { day[f] = m; }); return; }
  if (f === 'tz') { change(() => { day.tz = v === t.tz ? null : v; }); return; }
  const [key, prop] = f.split('.');
  change(() => {
    const before = day[key] ? { ...day[key] } : null;
    const obj = { ...(day[key] || { name: '', address: '', pos: null }) };
    if (prop === 'pos') { const pos = v.trim() ? parsePos(v) : null; if (v.trim() && !pos) return false; obj.pos = pos; }
    else obj[prop] = v;
    day[key] = obj;
    // 泊まる所は、次の日からも同じものにする(同じ宿だった日だけ)
    if (key === 'stay' && s.after !== false) {
      const i = t.days.indexOf(day);
      for (let k = i + 1; k < t.days.length; k++) {
        const d = t.days[k];
        if (JSON.stringify(d.stay) === JSON.stringify(before)) d.stay = { ...obj }; else break;
      }
    }
    return undefined;
  });
}

function tripField(t, f, v) {
  if (!t) return;
  const k = f.slice(2);
  if (k === 'start' || k === 'end') {
    const start = k === 'start' ? v : t.start, end = k === 'end' ? v : t.end;
    if (!start || !end) return;
    const snap = JSON.stringify(t);
    const n = applyDates(t, start, end);
    if (n === false) { refreshSheet(); return; }
    t.updated = Date.now(); save(t); render();
    if (n) toast(`消えた日の予定${n}件を候補に戻しました`, () => restore(snap));
    return;
  }
  if (k === 'name' && !v.trim()) return;
  change(() => { t[k] = k === 'name' || k === 'dest' ? v.trim().slice(0, LIMIT.name) : v; });
}

// ---------- 操作 ----------
const ACT = {
  close: () => closeSheet(),
  tab: (el) => { S.tab = el.dataset.tab; db.setMeta('tab', S.tab); Kit.hideUndo(); render(); },
  trip: () => openSheet({ type: 'trip', title: '旅' }),
  day: (el) => {
    const i = +el.dataset.i;
    if (i === S.day) { openSheet({ type: 'day', dayId: trip().days[i].id, title: '日の設定' }); return; }
    pager.go(i);
  },
  item: (el) => {
    if (S.justDragged && Date.now() - S.justDragged < 400) return;
    if (el.dataset.pid === 'ret') { openSheet({ type: 'ret', title: '戻る' }); return; }
    openSheet({ type: 'item', pid: el.dataset.pid, title: '予定' });
  },
  ret: () => openSheet({ type: 'ret', title: '戻る' }),
  'first-problem': () => {
    const t = trip(), day = t.days[S.day], { input, res } = calcDay(t, day);
    const i = res.rows.findIndex((r) => r.status === 'late' || r.status === 'closed');
    if (i >= 0) openSheet({ type: 'item', pid: input.plans[i].id, title: '予定' });
    else openSheet({ type: 'ret', title: '戻る' });
  },
  put: (el) => insertPlace(el.dataset.id),
  quick: () => openSheet({ type: 'quick', dayId: trip().days[S.day].id, kind: 'see', log: [], title: '行きたい所を足す' }, '#q-name'),
  qkind: (el) => { S.sheet.kind = el.dataset.v; refreshSheet(); },
  stay: (el) => {
    const p = trip().plans.find((x) => x.id === S.sheet.pid);
    if (p) change(() => { p.stay = clamp(p.stay + +el.dataset.v, 0, 1440); });
  },
  fixed: () => {
    const t = trip(), p = t.plans.find((x) => x.id === S.sheet.pid);
    if (!p) return;
    if (p.fixed != null) { change(() => { p.fixed = null; }); return; }
    const { input, res } = calcDay(t, dayOf(t, p.dayId));
    const row = res.rows[input.plans.findIndex((x) => x.id === p.id)];
    change(() => { p.fixed = Math.round(row.start / 5) * 5; });
  },
  mode: (el) => setMode(S.sheet.legKey, el.dataset.v),
  rmode: (el) => setMode(S.sheet.retKey, el.dataset.v),
  up: () => movePlan(-1),
  down: () => movePlan(1),
  'other-day': () => { S.sheet.moveOpen = !S.sheet.moveOpen; refreshSheet(); },
  'to-day': (el) => { const p = trip().plans.find((x) => x.id === S.sheet.pid); if (p) { closeSheet(); moveToDay(p, el.dataset.day); } },
  unplan: () => { const p = trip().plans.find((x) => x.id === S.sheet.pid); if (p) { closeSheet(); unplan(p); } },
  fix: (el) => {
    const f = S.sheet.fixes && S.sheet.fixes[+el.dataset.i];
    if (!f) return;
    if (f.op.type === 'day' || f.op.type === 'unplan') closeSheet();
    applyOp(f.op);
  },
  'edit-place': () => { const t = trip(), p = t.plans.find((x) => x.id === S.sheet.pid); if (p) openSheet({ type: 'place', id: p.placeId, title: '場所' }); },
  driver: () => {
    const t = trip(), p = S.sheet && t.plans.find((x) => x.id === S.sheet.pid), pl = p && placeOf(t, p.placeId);
    if (pl) showDriver(pl);
  },
  'open-day': () => openSheet({ type: 'day', dayId: trip().days[S.day].id, title: '日の設定' }),
  // 候補
  filter: (el) => { S.filter = el.dataset.v; render(); },
  place: (el) => openSheet({ type: 'place', id: el.dataset.id, title: '場所' }),
  'cand-put': (el) => openSheet({ type: 'put', id: el.dataset.id, title: '入れる日' }),
  'put-day': (el) => {
    const t = trip(), i = t.days.findIndex((d) => d.id === el.dataset.day);
    const id = S.sheet.id;
    closeSheet();
    insertPlace(id, i);
  },
  'goto-day': (el) => { S.tab = 'plan'; S.day = +el.dataset.i; render(); },
  kind: (el) => {
    const s = S.sheet, t = trip(), pl = s.draft || placeOf(t, s.id);
    const k = el.dataset.v;
    const apply = (p) => {
      const wasDefault = p.stay === C.DEFAULT_STAY[p.kind];
      p.kind = k;
      if (k === 'flight') { p.flight = p.flight || { from: '', to: '', dep: 600, depTz: t.tz, arr: 720, arrTz: t.tz, arrDay: 0, buffer: 90, after: 45 }; p.hours = '24h'; }
      else { p.flight = null; if (p.hours === '24h' && wasDefault) p.hours = null; if (wasDefault) p.stay = C.DEFAULT_STAY[k]; }
    };
    if (s.draft) { apply(pl); refreshSheet(); } else change(() => apply(pl));
  },
  must: () => { const s = S.sheet, pl = s.draft || placeOf(trip(), s.id); if (s.draft) { pl.must = !pl.must; refreshSheet(); } else change(() => { pl.must = !pl.must; }); },
  hmode: (el) => {
    const s = S.sheet, pl = s.draft || placeOf(trip(), s.id), v = el.dataset.v;
    s.hmode = v;
    const apply = (p) => { p.hours = v === '24h' ? '24h' : v === 'unknown' ? null : (s.hdraft && s.hdraft.open != null && s.hdraft.close != null ? s.hdraft : null); };
    if (s.draft) { apply(pl); refreshSheet(); } else change(() => apply(pl));
  },
  closed: (el) => {
    const s = S.sheet, pl = s.draft || placeOf(trip(), s.id), w = +el.dataset.v;
    const apply = (p) => { const c = new Set(p.closed || []); if (c.has(w)) c.delete(w); else c.add(w); p.closed = [...c].sort(); };
    if (s.draft) { apply(pl); refreshSheet(); } else change(() => apply(pl));
  },
  arrday: (el) => {
    const s = S.sheet, pl = s.draft || placeOf(trip(), s.id), v = +el.dataset.v;
    const apply = (p) => { p.flight = { ...(p.flight || {}), arrDay: v }; };
    if (s.draft) { apply(pl); refreshSheet(); } else change(() => apply(pl));
  },
  here: () => {
    if (!navigator.geolocation) { toast('この端末では現在地を使えません。緯度と経度を入れてください'); return; }
    navigator.geolocation.getCurrentPosition((g) => {
      const pos = { lat: +g.coords.latitude.toFixed(5), lng: +g.coords.longitude.toFixed(5) };
      const s = S.sheet;
      if (!s || s.type !== 'place') return;
      const pl = s.draft || placeOf(trip(), s.id);
      if (s.draft) { pl.pos = pos; refreshSheet(); } else change(() => { pl.pos = pos; });
      const inp = $('#sheetBody [data-f="pos"]');
      if (inp) inp.value = `${pos.lat}, ${pos.lng}`;
    }, () => toast('現在地を読めませんでした。緯度と経度を入れてください'), { timeout: 10000 });
  },
  'place-add': () => {
    const s = S.sheet, d = s.draft;
    const name = ($('#f-name') && $('#f-name').value.trim()) || d.name;
    if (!name) { toast('名前を入れてください'); $('#f-name') && $('#f-name').focus({ preventScroll: true }); return; }
    const r = addPlace({ ...d, name });
    if (r.ok) { const p = trip().places.find((x) => x.id === r.place.id); Object.assign(p, { ...d, id: p.id, name: p.name, created: p.created }); save(trip()); closeSheet(); render(); }
  },
  'place-del': () => {
    const t = trip(), id = S.sheet.id, pl = placeOf(t, id);
    closeSheet();
    change((tt) => { tt.places = tt.places.filter((p) => p.id !== id); tt.plans = tt.plans.filter((p) => p.placeId !== id); tt.days.forEach((d) => renumber(tt, d.id)); }, `「${pl.name.slice(0, 16)}」を消しました`);
  },
  'bulk-toggle': (el) => { const l = S.sheet.lines[+el.dataset.i]; l.on = !l.on; refreshSheet(); },
  'bulk-add': () => {
    const s = S.sheet, t = trip();
    const on = s.lines.filter((l) => l.on);
    const room = LIMIT.places - t.places.length;
    if (!on.length) { closeSheet(); return; }
    const take = on.slice(0, Math.max(0, room));
    closeSheet();
    change((tt) => { for (const l of take) tt.places.push(newPlace(tt, { name: l.name })); }, `${take.length}件を候補に入れました`);
    if (take.length < on.length) setTimeout(() => toast(`候補は${LIMIT.places}件までのため、${on.length - take.length}件は入れていません`), 5200);
  },
  // 日の設定
  'stay-after': () => { S.sheet.after = S.sheet.after === false; refreshSheet(); },
  omode: (el) => { const day = dayOf(trip(), S.sheet.dayId); change(() => { day.origin = el.dataset.v === 'custom' ? (day.origin || { name: '', address: '', pos: null }) : null; }); },
  rmode2: (el) => { const day = dayOf(trip(), S.sheet.dayId); change(() => { day.ret = el.dataset.v === 'custom' ? (day.ret || { name: '', address: '', pos: null }) : null; }); },
  // 旅
  'switch-trip': (el) => { S.tripId = el.dataset.id; db.setMeta('lastTrip', S.tripId); const t = trip(); S.day = Math.max(0, todayIndex(t)); closeSheet(); render(); },
  'new-trip': () => { closeSheet(); S.view = 'new'; S.newBuilt = false; render(); },
  'new-cancel': () => { S.view = 'app'; S.newBuilt = false; render(); },
  sample: () => {
    if (S.trips.some((x) => x.sample)) return;
    const t = makeSample(uid);
    S.trips.push(t); S.tripId = t.id; S.view = 'app'; S.tab = 'plan'; S.day = Math.max(0, todayIndex(t)); S.newBuilt = false;
    save(t); db.setMeta('lastTrip', t.id);
    if (S.sheet) closeSheet();
    render();
  },
  'sample-del': () => {
    const t = S.trips.find((x) => x.sample);
    if (!t) return;
    removeTrip(t, '見本を消しました');
  },
  'trip-del': () => { const t = trip(); if (t) removeTrip(t, `「${t.name.slice(0, 16)}」を消しました`); },
  export: () => exportAll(),
  'import-go': () => importGo(),
  imode: (el) => { S.sheet.mode = el.dataset.v; refreshSheet(); },
  // 手元
  'new-resv': () => {
    const t = trip();
    if (t.resv.length >= LIMIT.resv) { toast(`予約・書類は1つの旅に${LIMIT.resv}件までです`); return; }
    openSheet({ type: 'resv', draft: { id: uid(), kind: 'resv', title: '', number: '', at: '', cancelBy: '', phone: '', amount: '', currency: t.currency, memo: '', placeId: null, images: [] }, title: '予約' }, '#r-title');
  },
  resv: (el) => openSheet({ type: 'resv', id: el.dataset.id, title: '予約' }),
  rkind: (el) => { const s = S.sheet, r = s.draft || trip().resv.find((x) => x.id === s.id); if (s.draft) { r.kind = el.dataset.v; refreshSheet(); } else change(() => { r.kind = el.dataset.v; }); },
  'resv-add': () => {
    const s = S.sheet, r = s.draft;
    const title = ($('#r-title') && $('#r-title').value.trim()) || r.title;
    if (!title) { toast('名前を入れてください'); return; }
    r.title = title.slice(0, LIMIT.name);
    closeSheet();
    change((t) => { t.resv.push(r); });
  },
  'resv-del': () => {
    const t = trip(), r = t.resv.find((x) => x.id === S.sheet.id);
    closeSheet();
    change((tt) => { tt.resv = tt.resv.filter((x) => x !== r); }, `「${(r.title || '').slice(0, 16)}」を消しました`);
  },
  img: async (el) => { const b = await db.getBlob(el.dataset.id); if (b) showImage(URL.createObjectURL(b), el.dataset.id); },
  'driver-close': () => hideDriver(),
  'img-del': (el) => {
    const id = el.dataset.id, s = S.sheet;
    hideDriver();
    const r = s && (s.draft || trip().resv.find((x) => x.id === s.id));
    if (!r) return;
    if (s.draft) { r.images = r.images.filter((x) => x !== id); refreshSheet(); fillBlobs(); return; }
    change(() => { r.images = r.images.filter((x) => x !== id); }, '画像を外しました');
    fillBlobs();
  },
  left: (el) => markLeft(+el.dataset.cur),
};

function movePlan(dir) {
  const t = trip(), p = t.plans.find((x) => x.id === S.sheet.pid);
  if (!p) return;
  const ps = plansOf(t, p.dayId), i = ps.indexOf(p), j = i + dir;
  const min = firstMovable(dayInput(t, dayOf(t, p.dayId)));
  if (j < min || j >= ps.length) return;
  change(() => { ps.splice(i, 1); ps.splice(j, 0, p); ps.forEach((x, k) => { x.order = k; }); });
}

function markLeft(cur) {
  const t = trip(), day = t.days[S.day], { input, res } = calcDay(t, day);
  const now = T.localNow(tzAt(t, day, input, cur + 1), nowMs()).min;
  change(() => {
    if (cur < 0) { day.departed = now; return; }
    if (day.departed == null) day.departed = res.leave;
    input.plans.forEach((p, i) => {
      const x = t.plans.find((y) => y.id === p.id);
      if (i < cur && x.departed == null) x.departed = res.rows[i].depart;
      if (i === cur) x.departed = now;
    });
  }, `${C.hm(now)}に出たと記録しました`);
}

function removeTrip(t, msg) {
  const snap = JSON.stringify(t);
  S.trips = S.trips.filter((x) => x !== t);
  db.deleteTrip(t.id);
  dirty.delete(t.id);
  if (S.tripId === t.id) {
    const next = S.trips.find((x) => !x.sample) || S.trips[0];
    S.tripId = next ? next.id : null;
    S.day = next ? Math.max(0, todayIndex(next)) : 0;
    if (!next) { S.view = 'new'; S.newBuilt = false; }
  }
  if (S.sheet) closeSheet();
  render();
  toast(msg, () => { const o = JSON.parse(snap); S.trips.push(o); S.tripId = o.id; S.view = 'app'; S.newBuilt = false; save(o); render(); });
}

// ---------- 大きな表示 ----------
function showDriver(pl) {
  const box = $('#driver');
  box.innerHTML = `<button type="button" class="driver-close" data-act="driver-close" aria-label="閉じる">${ICON.close}</button>`
    + `<p class="drv-name">${esc(pl.name)}</p><p class="drv-addr" lang="${/[㐀-鿿]/.test(pl.addressLocal || '') ? 'zh' : ''}">${esc(pl.addressLocal || pl.address)}</p>`
    + (pl.addressLocal && pl.address ? `<p class="drv-sub">${esc(pl.address)}</p>` : '');
  box.hidden = false;
  $('.driver-close', box).focus({ preventScroll: true });
}
function showImage(url, id) {
  const box = $('#driver');
  box.innerHTML = `<button type="button" class="driver-close" data-act="driver-close" aria-label="閉じる">${ICON.close}</button><img class="drv-img" src="${url}" alt="添付した画像">`
    + `<button type="button" class="btn danger drv-del" data-act="img-del" data-id="${esc(id)}">この画像を外す</button>`;
  box.hidden = false;
}
function hideDriver() { const box = $('#driver'); box.hidden = true; box.innerHTML = ''; }

// ---------- 書き出しと読み込み ----------
async function blobToData(b) {
  return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(b); });
}
async function exportAll() {
  await flush();
  const trips = S.trips.filter((x) => !x.sample);
  if (!trips.length) { toast('書き出す旅がありません(見本は含めません)'); return; }
  const blobs = {};
  for (const t of trips) for (const r of t.resv) for (const id of r.images || []) {
    const b = await db.getBlob(id);
    if (b) blobs[id] = await blobToData(b);
  }
  const data = { app: 'hiyori', format: 1, exported: new Date().toISOString(), trips, blobs };
  const name = `hiyori-${T.localNow(T.deviceTz(), nowMs()).date}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast(`${trips.length}件の旅を書き出しました`);
}

function validTrip(t) {
  const d = /^\d{4}-\d{2}-\d{2}$/;
  return t && typeof t === 'object' && typeof t.id === 'string' && typeof t.name === 'string' && d.test(t.start) && d.test(t.end)
    && Array.isArray(t.days) && t.days.length <= LIMIT.days && t.days.every((x) => x && typeof x.id === 'string' && d.test(x.date) && Number.isFinite(x.start) && Number.isFinite(x.end))
    && Array.isArray(t.places) && t.places.every((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
    && Array.isArray(t.plans) && t.plans.every((p) => p && typeof p.id === 'string' && typeof p.placeId === 'string' && typeof p.dayId === 'string')
    && (t.resv == null || Array.isArray(t.resv)) && (t.legs == null || typeof t.legs === 'object');
}

async function readImport(file) {
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!data || data.app !== 'hiyori' || !Array.isArray(data.trips) || !data.trips.length || !data.trips.every(validTrip)) throw new Error('bad');
    openSheet({ type: 'import', trips: data.trips, blobs: data.blobs || {}, mode: 'add', title: '読み込む' });
  } catch {
    if (S.sheet) closeSheet();
    toast('このファイルは読み込めませんでした。今のデータは変えていません');
  }
}

async function importGo() {
  const s = S.sheet;
  const add = [], replace = [];
  for (const t of s.trips) (s.mode === 'replace' && S.trips.some((y) => y.id === t.id) ? replace : add).push(t);
  if (S.trips.filter((x) => !x.sample).length + add.length > LIMIT.trips) { toast(`旅は${LIMIT.trips}件までです。読み込む前に、使わない旅を消してください`); return; }
  try {
    const blobMap = {};
    const prepared = [];
    for (const src of [...add, ...replace]) {
      const t = JSON.parse(JSON.stringify(src));
      const isAdd = add.includes(src);
      if (isAdd) {
        t.id = uid(); t.sample = false;
        if (S.trips.some((y) => y.name === t.name)) t.name = `${t.name}(読み込み)`.slice(0, LIMIT.name);
      }
      t.legs = t.legs || {}; t.resv = t.resv || [];
      for (const r of t.resv) {
        r.images = (r.images || []).map((id) => { const nid = uid(); blobMap[nid] = s.blobs[id]; return nid; }).filter((id) => blobMap[id]);
      }
      prepared.push({ t, isAdd });
    }
    for (const [id, dataUrl] of Object.entries(blobMap)) {
      const b = await (await fetch(dataUrl)).blob();
      await db.putBlob(id, b);
    }
    for (const { t, isAdd } of prepared) {
      if (isAdd) S.trips.push(t); else S.trips[S.trips.findIndex((y) => y.id === t.id)] = t;
      await db.putTrip(t);
    }
    S.tripId = prepared[0].t.id; S.day = Math.max(0, todayIndex(prepared[0].t)); S.view = 'app';
    closeSheet(); render();
    toast(`${prepared.length}件の旅を読み込みました`);
  } catch {
    closeSheet();
    toast('読み込みの途中で失敗しました。もう一度試してください');
  }
}

// ---------- 起動 ----------
function bind() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    if (el.tagName === 'INPUT') return;
    const fn = ACT[el.dataset.act];
    if (fn) { fn(el, e); if (S.sheet && S.sheet.type === 'resv') fillBlobs(); }
  });
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) ACT.tab(b); });
  const body = $('#sheetBody');
  const timers = new Map();
  body.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.f) return;
    if (el.type === 'date' || el.type === 'time' || el.tagName === 'SELECT' || el.type === 'datetime-local') return;
    clearTimeout(timers.get(el)); timers.set(el, setTimeout(() => onField(el), 300));
  });
  body.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.act === 'import-file') { if (el.files[0]) readImport(el.files[0]); el.value = ''; return; }
    if (el.dataset.act === 'img-add') { addImages([...el.files]); el.value = ''; return; }
    if (!el.dataset.f) return;
    clearTimeout(timers.get(el));
    onField(el);
  });
  body.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.dataset.form === 'quick') quickSubmit();
  });
  body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.target.id === 'q-name') { e.preventDefault(); quickSubmit(); }
    if (e.key === 'Enter' && !e.isComposing && e.target.tagName === 'INPUT' && e.target.dataset.f) e.target.blur();
  });
  body.addEventListener('paste', (e) => {
    if (e.target.id !== 'q-name') return;
    const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
    if (/\n/.test(text.trim())) { e.preventDefault(); const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); closeSheet(); openBulk(lines); }
  });
  // 候補の入力欄
  const ta = $('#candInput');
  ta.addEventListener('input', () => autosize(ta));
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) { e.preventDefault(); submitCand(); } });
  ta.addEventListener('paste', (e) => {
    const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
    if (/\n/.test(text.trim())) { e.preventDefault(); openBulk(text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)); }
  });
  $('#candForm').addEventListener('submit', (e) => { e.preventDefault(); submitCand(); });
  $('#driver').addEventListener('click', (e) => { if (e.target.id === 'driver') hideDriver(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#driver').hidden) hideDriver(); });
  bindDrag();
  // 時計が進んだら当日の表示を更新
  setInterval(() => { const t = trip(); if (t && S.tab === 'plan' && !S.drag && !sheet.isOpen && isToday(t, t.days[S.day] || {})) renderPages(t); }, 60000);
}

let lastQuick = 0;
function quickSubmit() {
  const ta = $('#q-name');
  if (!ta) return;
  const name = ta.value.trim();
  if (!name || Date.now() - lastQuick < 250) return;
  lastQuick = Date.now();
  const s = S.sheet, t = trip();
  const day = dayOf(t, s.dayId), di = t.days.indexOf(day);
  let p = sameName(t, name);
  if (p && planOfPlace(t, p.id)) { s.log = [{ ok: false, text: `「${name}」は登録済みで、${dayName(t, dayOf(t, planOfPlace(t, p.id).dayId))}に入っています` }, ...(s.log || [])]; ta.value = ''; refreshSheet(); return; }
  if (!p) {
    if (t.places.length >= LIMIT.places) { s.log = [{ ok: false, text: `候補は${LIMIT.places}件までです` }, ...(s.log || [])]; refreshSheet(); return; }
    p = newPlace(t, { name, kind: s.kind || 'see' });
    t.places.push(p);
  }
  ta.value = '';
  const r = insertPlace(p.id, di, true);
  if (!r) { save(t); render(); }
  s.log = [{ ok: !!(r && r.ok), text: r && r.ok ? `${p.name}: ${r.msg}` : `${p.name}: ${r ? r.msg : '入れられませんでした'}。候補に残しました` }, ...(s.log || [])].slice(0, 6);
  refreshSheet();
  ta.focus({ preventScroll: true });
}

async function addImages(files) {
  const s = S.sheet, t = trip();
  const r = s && (s.draft || t.resv.find((x) => x.id === s.id));
  if (!r) return;
  const ids = [];
  for (const f of files.slice(0, 10)) {
    if (!f.type.startsWith('image/')) continue;
    if (f.size > 15 * 1024 * 1024) { toast('15MBを超える画像は入れられません'); continue; }
    const id = uid();
    try { await db.putBlob(id, f); ids.push(id); } catch { toast('画像を保存できませんでした'); }
  }
  if (!ids.length) return;
  if (s.draft) { r.images = [...(r.images || []), ...ids]; refreshSheet(); }
  else change(() => { r.images = [...(r.images || []), ...ids]; });
  fillBlobs();
}

async function init() {
  Kit.viewport();
  if (window.visualViewport) {
    const kb = () => document.body.classList.toggle('kb', window.innerHeight - window.visualViewport.height > 80 && !sheet.isOpen);
    visualViewport.addEventListener('resize', kb);
  }
  const q = new URLSearchParams(location.search).get('now');
  if (q && !Number.isNaN(Date.parse(q))) S.nowOverride = Date.parse(q);
  sheet = Kit.sheet('#sheet', { scrim: '#scrim', app: '#app', onClose() { S.sheet = null; document.body.classList.remove('sheet-open'); } });
  pager = Kit.pager('#days', { index: 0, canStart: () => !S.drag && !press, onChange(i) { S.day = i; afterDayChange(); } });
  bind();
  S.storage = await db.available();
  let loaded = { trips: [], meta: {} };
  try { loaded = await db.loadAll(); } catch { S.storage = false; }
  S.trips = (loaded.trips || []).filter(validTrip).map((t) => ({ legs: {}, resv: [], ...t })).sort((a, b) => a.created - b.created);
  const last = loaded.meta.lastTrip;
  S.tripId = S.trips.some((x) => x.id === last) ? last : (S.trips.find((x) => !x.sample) || S.trips[0] || {}).id || null;
  S.tab = ['plan', 'cands', 'hand'].includes(loaded.meta.tab) ? loaded.meta.tab : 'plan';
  const t = trip();
  if (!t) S.view = 'new';
  else {
    const ti = todayIndex(t);
    if (ti >= 0) { S.day = ti; S.tab = 'plan'; } // 旅行中に開いたら、その日の日程
  }
  render();
  db.askPersist();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

init();
