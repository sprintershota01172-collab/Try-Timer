// ひより: 時刻計算。画面から切り離した純粋な関数だけを置く(tests/ で自動テスト)。
// 時刻はすべて「その日の0時からの分」。翌日は1440以上、前日は負の値になる。

export const DEFAULT_STAY = { see: 60, food: 60, shop: 45, rest: 30, flight: 0 };
export const SPEED = { walk: { kmh: 4.5, add: 0 }, car: { kmh: 25, add: 5 }, transit: { kmh: 20, add: 10 } };
export const MODE_LABEL = { walk: '徒歩', transit: '電車・バス', car: '車' };
export const OK_MARGIN = 15;      // これ以上残れば「余裕あり」
export const UNKNOWN_TRAVEL = 20; // 位置が分からないときの仮の移動時間
export const WALK_LIMIT_KM = 1.5; // 道のりがこれ以下なら徒歩を初期値にする

// ---------- 表示用の小さな関数 ----------
export function hm(m) {
  if (m == null || !Number.isFinite(m)) return '';
  const t = Math.round(m), d = Math.floor(t / 1440), r = t - d * 1440;
  const s = `${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`;
  return d > 0 ? `翌${s}` : d < 0 ? `前日${s}` : s;
}

export function parseHM(v) {
  if (v == null) return null;
  const m = String(v).trim().replace(/[０-９：]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).match(/^(\d{1,2})[:時]?(\d{2})?分?$/);
  if (!m) return null;
  const h = +m[1], mi = m[2] ? +m[2] : 0;
  if (h > 47 || mi > 59) return null;
  return h * 60 + mi;
}

// input type=time 用の "HH:MM"
export function hhmm(m) {
  if (m == null) return '';
  const r = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
}

export function dur(m) {
  const t = Math.round(Math.abs(m));
  const h = Math.floor(t / 60), mi = t % 60;
  if (!h) return `${mi}分`;
  return mi ? `${h}時間${mi}分` : `${h}時間`;
}

// ---------- 移動時間 ----------
export function validPos(p) {
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}

export function distanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const ceil5 = (x) => Math.max(0, Math.ceil(x / 5 - 1e-9) * 5);

// 位置から見積もる。直線距離の1.3倍を道のりとし、5分単位で切り上げる
export function estimateLeg(a, b, mode) {
  if (validPos(a) && validPos(b)) {
    const km = distanceKm(a, b) * 1.3;
    const m = mode || (km <= WALK_LIMIT_KM ? 'walk' : 'transit');
    const s = SPEED[m] || SPEED.transit;
    return { min: ceil5((km / s.kmh) * 60 + s.add), mode: m, estimate: true, source: 'distance', km };
  }
  return { min: UNKNOWN_TRAVEL, mode: mode || null, estimate: true, source: 'unknown', km: null };
}

// 利用者が入れた時間があれば必ずそれを使う
export function resolveLeg(spec, a, b) {
  if (spec && spec.min != null && spec.min !== '' && Number.isFinite(+spec.min)) {
    return { min: Math.max(0, Math.round(+spec.min)), mode: spec.mode || null, estimate: false, source: 'user', km: null };
  }
  return estimateLeg(a, b, spec && spec.mode);
}

export const legKey = (from, to) => `${from}>${to}`;

// ---------- 状態 ----------
export function statusOf(margin) {
  return margin >= OK_MARGIN ? 'ok' : margin >= 0 ? 'tight' : 'late';
}

// 営業時間の中から、着く時刻に当てはまる枠を選ぶ。日付をまたぐ営業(18:00〜翌2:00)と定休日も見る
export function pickWindow(hours, closed, weekday, t) {
  const open = hours.open, close = hours.close;
  const span = close > open ? close - open : close + 1440 - open; // 同じ時刻なら24時間
  const lastOff = hours.last != null ? (((hours.last - open) % 1440) + 1440) % 1440 : null;
  const tDay = Math.floor(t / 1440), wins = [];
  for (let d = tDay - 1; d <= tDay + 1; d++) {
    const wd = weekday == null ? null : (((weekday + d) % 7) + 7) % 7;
    if (wd != null && closed && closed.includes(wd)) continue;
    const start = d * 1440 + open;
    wins.push({ start, end: start + span, last: lastOff == null ? null : start + lastOff, day: d });
  }
  const inside = wins.find((w) => w.start <= t && t < w.end);
  if (inside) return { win: inside, state: 'open' };
  const later = wins.find((w) => w.start > t && w.day === tDay);
  if (later) return { win: later, state: 'wait' };
  const before = [...wins].reverse().find((w) => w.end <= t && w.end > tDay * 1440);
  if (before) return { win: before, state: 'after' };
  return { closed: true };
}

const hasHours = (h) => !!h && h !== '24h' && Number.isFinite(h.open) && Number.isFinite(h.close);

/**
 * 1日の時刻を計算する。
 * input = {
 *   start, end,                 // 出発する時刻、戻りたい時刻(分)
 *   departed,                   // 出発地を実際に出た時刻(なければ null)
 *   weekday,                    // 0=日曜 … 6=土曜(定休日の判定用)
 *   origin: {key, pos}, ret: {key, pos},
 *   legMap: { 'a>b': {min, mode} }, // 利用者が入れた移動時間・手段
 *   stops: [{ id, key, name, pos, posOut, stay, fixed, hours, closed, departed, flight }]
 * }
 */
export function computeDay(input) {
  const { start = 540, end = 1260, departed = null, weekday = null, stops = [], legMap = {} } = input;
  const origin = input.origin || {}, ret = input.ret || {};
  let clock = departed != null ? departed : start;
  let pos = origin.pos, prevKey = origin.key;
  const legs = [], rows = [];

  for (const s of stops) {
    const lg = resolveLeg(legMap[legKey(prevKey, s.key)], pos, s.pos);
    legs.push(lg);
    const arrive = clock + lg.min;
    const row = {
      id: s.id, arrive, start: arrive, wait: 0, waitFor: null, depart: arrive,
      status: 'ok', margin: null, reason: null, limit: null, win: null,
      done: s.departed != null, hoursUnknown: false, closedDay: false,
    };
    const checks = [];
    let startAt = arrive, waitFor = null;

    if (s.flight) {
      const f = s.flight, latest = f.dep - (f.buffer ?? 60);
      const land = f.arr + (f.arrDay || 0) * 1440;
      checks.push({ kind: 'flight', limit: latest, margin: latest - arrive });
      if (arrive < latest) { startAt = latest; waitFor = 'flight'; }
      row.flightMin = (land - (f.arrOffset || 0)) - (f.dep - (f.depOffset || 0));
      row.shift = (f.arrOffset || 0) - (f.depOffset || 0);
      row.land = land;
      row.depart = s.departed != null ? s.departed : land + (f.after ?? 0);
    } else {
      const closed = s.closed || [];
      if (hasHours(s.hours)) {
        const w = pickWindow(s.hours, closed, weekday, arrive);
        if (w.closed) row.closedDay = true;
        else {
          row.win = w.win;
          if (w.state === 'wait') { startAt = w.win.start; waitFor = 'open'; }
        }
      } else {
        if (s.hours !== '24h') row.hoursUnknown = true;
        if (weekday != null && closed.includes(weekday)) row.closedDay = true;
      }
      if (s.fixed != null) {
        checks.push({ kind: 'fixed', limit: s.fixed, margin: s.fixed - arrive });
        if (s.fixed > startAt) { startAt = s.fixed; waitFor = 'fixed'; }
      }
      row.depart = s.departed != null ? s.departed : startAt + (s.stay || 0);
      if (row.win) {
        checks.push({ kind: 'close', limit: row.win.end, margin: row.win.end - row.depart });
        if (row.win.last != null) checks.push({ kind: 'last', limit: row.win.last, margin: row.win.last - arrive });
      }
    }
    row.start = startAt; row.wait = startAt - arrive; row.waitFor = waitFor;

    if (row.done) row.status = 'done';
    else if (row.closedDay) row.status = 'closed';
    else if (checks.length) {
      const c = checks.reduce((a, b) => (b.margin < a.margin ? b : a));
      row.margin = c.margin; row.reason = c.kind; row.limit = c.limit; row.status = statusOf(c.margin);
      if (row.status === 'ok' && row.hoursUnknown) row.status = 'unknown';
    } else row.status = row.hoursUnknown ? 'unknown' : 'ok';

    rows.push(row);
    clock = row.depart;
    pos = s.flight ? s.posOut : s.pos;
    prevKey = s.flight ? `${s.key}:out` : s.key;
  }

  const rl = resolveLeg(legMap[legKey(prevKey, ret.key)], pos, ret.pos);
  legs.push(rl);
  const rArrive = clock + rl.min;
  const back = { arrive: rArrive, limit: end, margin: end - rArrive, status: statusOf(end - rArrive), reason: 'end' };
  return { legs, rows, ret: back, leave: departed != null ? departed : start };
}

/**
 * 出る期限。out[0] は出発地、out[i+1] は i 番目の予定を出る期限。
 * 次の固定時刻から、移動時間と途中の滞在時間を引いて逆算する。途中に閉店や最終入場があれば早いほうを使う。
 */
export function deadlines(input, res) {
  const stops = input.stops || [], n = stops.length, out = new Array(n + 1);
  const end = input.end ?? 1260;
  let la = end, bind = { kind: 'end', index: n, limit: end };
  for (let k = n - 1; k >= -1; k--) {
    let ld = la - res.legs[k + 1].min, b = bind;
    if (k < 0) { out[0] = { time: ld, bind: b }; break; }
    const s = stops[k], row = res.rows[k];
    if (s.flight) {
      out[k + 1] = { time: ld, bind: b };
      la = s.flight.dep - (s.flight.buffer ?? 60);
      bind = { kind: 'flight', index: k, limit: la };
      continue;
    }
    if (row.win && row.win.end < ld) { ld = row.win.end; b = { kind: 'close', index: k, limit: row.win.end }; }
    out[k + 1] = { time: ld, bind: b };
    let a = ld - (s.stay || 0);
    if (s.fixed != null && s.fixed <= a) { a = s.fixed; b = { kind: 'fixed', index: k, limit: s.fixed }; }
    if (row.win && row.win.last != null && row.win.last < a) { a = row.win.last; b = { kind: 'last', index: k, limit: row.win.last }; }
    la = a; bind = b;
  }
  return out;
}

// 無理の大きさ(足りない分の合計)。定休日はとても大きく数える
export function badness(res) {
  let b = 0;
  for (const r of res.rows) {
    if (r.status === 'done') continue;
    if (r.status === 'closed') b += 100000;
    else if (r.margin != null && r.margin < 0) b -= r.margin;
  }
  if (res.ret.margin < 0) b -= res.ret.margin;
  return b;
}

export const isBad = (row) => !!row && (row.status === 'closed' || row.status === 'late');

export function travelTotal(res) {
  return res.legs.reduce((a, l) => a + l.min, 0);
}

// 行に添える言葉。余裕ありは何も出さない
export function rowLabel(row) {
  if (!row) return '';
  switch (row.status) {
    case 'late': return `${dur(-row.margin)}足りない`;
    case 'tight': return row.margin === 0 ? 'ちょうど' : `あと${row.margin}分`;
    case 'unknown': return '営業時間は未確認';
    case 'closed': return '定休日';
    default: return '';
  }
}

export const REASON_LABEL = { fixed: '予約', close: '閉店', last: '最終入場', end: '戻りたい時刻', flight: '飛行機' };
