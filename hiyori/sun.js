// ひより: 日付、時差、日の出と日の入り。外部サービスを使わず端末の中で計算する。

const pad = (n) => String(n).padStart(2, '0');
const ymd = (s) => s.split('-').map(Number);

export function addDays(date, n) {
  const [y, m, d] = ymd(date);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function daysBetween(a, b) {
  const [y1, m1, d1] = ymd(a), [y2, m2, d2] = ymd(b);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function dateRange(a, b) {
  const n = daysBetween(a, b), out = [];
  for (let i = 0; i <= n; i++) out.push(addDays(a, i));
  return out;
}

export function weekdayOf(date) {
  const [y, m, d] = ymd(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

export function validTz(tz) {
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

function partsAt(tz, ms) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute };
}

// その日の正午ごろの、UTCからのずれ(分)。東が正
export function tzOffset(tz, date) {
  if (!tz || !validTz(tz)) return -new Date().getTimezoneOffset();
  const [y, m, d] = ymd(date);
  const utc = Date.UTC(y, m - 1, d, 12);
  const p = partsAt(tz, utc);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - utc) / 60000);
}

// その土地の今の日付と時刻(分)
export function localNow(tz, now = Date.now()) {
  const p = partsAt(tz && validTz(tz) ? tz : Intl.DateTimeFormat().resolvedOptions().timeZone, now);
  return { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, min: p.h * 60 + p.mi };
}

export function deviceTz() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Tokyo'; } catch { return 'Asia/Tokyo'; }
}

// 日の出と日の入り(その土地の時刻、分)。日の出入りの式(大気差0.833度)による近似
export function sunTimes(date, pos, offsetMin) {
  if (!pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return null;
  const rad = Math.PI / 180, [y, m, d] = ymd(date);
  const jd = Date.UTC(y, m - 1, d) / 86400000 + 2440587.5;
  const n = Math.ceil(jd - 2451545.0 + 0.0008);
  const jStar = n - pos.lng / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const lam = (M + C + 180 + 102.9372) % 360;
  const jTransit = 2451545.0 + jStar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
  const sinDec = Math.sin(lam * rad) * Math.sin(23.4397 * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosW = (Math.sin(-0.833 * rad) - Math.sin(pos.lat * rad) * sinDec) / (Math.cos(pos.lat * rad) * cosDec);
  if (cosW > 1 || cosW < -1) return null; // 白夜・極夜
  const w = Math.acos(cosW) / rad;
  const toLocal = (j) => Math.round(((j - 2440587.5) * 86400000 - Date.UTC(y, m - 1, d)) / 60000 + offsetMin);
  return { rise: toLocal(jTransit - w / 360), set: toLocal(jTransit + w / 360) };
}

// 光の帯の色の区分。日の出・日の入りの前後40分を「薄明」とする
export function lightAt(t, sun) {
  const r = ((t % 1440) + 1440) % 1440;
  const { rise, set } = sun;
  if (Math.abs(r - rise) <= 40 || Math.abs(r - set) <= 40) return 'dusk';
  return r > rise && r < set ? 'day' : 'night';
}

// その日の時刻を、表示用 "12/16(水)" に
export function dayLabel(date) {
  const [, m, d] = ymd(date);
  return `${m}/${d}(${WEEK[weekdayOf(date)]})`;
}
