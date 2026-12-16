// ひより: 予定の入れ方と直し方。calc.js の計算だけを使い、画面には触れない。
import { computeDay, badness, travelTotal, isBad, hm, dur } from './calc.js';

const withStops = (input, stops) => ({ ...input, stops });

// 何番目まで動かしてはいけないか(当日、もう出た予定より前には入れない)
export function firstMovable(input) {
  let f = 0;
  (input.stops || []).forEach((s, i) => { if (s.departed != null) f = i + 1; });
  return f;
}

/**
 * 候補を、絶対行く・予約を守れて、移動が一番増えない位置に入れる。
 * 戻り値 {ok, index, result} または {ok:false, short(足りない分), closed(その日は定休日)}
 */
export function bestInsert(input, stop, from = firstMovable(input)) {
  const base = computeDay(input), b0 = badness(base);
  let best = null, short = Infinity, allClosed = true;
  for (let p = from; p <= input.stops.length; p++) {
    const stops = input.stops.slice();
    stops.splice(p, 0, stop);
    const r = computeDay(withStops(input, stops));
    const own = r.rows[p];
    if (own.status !== 'closed') allClosed = false;
    const b = badness(r);
    if (b <= b0 && !isBad(own)) {
      const t = travelTotal(r);
      if (!best || t <= best.travel) best = { index: p, travel: t, result: r }; // 同じなら後ろ
    } else if (own.status !== 'closed') {
      short = Math.min(short, Math.max(b - b0, own.margin != null && own.margin < 0 ? -own.margin : 0));
    }
  }
  if (best) return { ok: true, index: best.index, result: best.result };
  return { ok: false, closed: allClosed, short: Number.isFinite(short) ? Math.max(1, Math.round(short)) : null };
}

// 直した後の結果を一文で言う
function outcome(r, targetId, input) {
  if (targetId === 'ret') {
    const all = badness(r) === 0;
    return `${hm(r.ret.arrive)}に戻れます${all ? '' : ''}`;
  }
  const i = r.rows.findIndex((x) => x.id === targetId);
  if (i < 0) return badness(r) === 0 ? 'この日はすべて間に合います' : '';
  const row = r.rows[i], s = input.stops.find((x) => x.id === targetId) || {};
  const name = s.name || '';
  const m = row.margin;
  if (row.status === 'closed') return '';
  switch (row.reason) {
    case 'fixed': return m === 0 ? `${name}の${hm(row.limit)}にちょうど着きます` : `${name}の${hm(row.limit)}の${m}分前に着きます`;
    case 'close': return m === 0 ? `${name}を閉店ちょうどに出られます` : `${name}を閉店の${m}分前に出られます`;
    case 'last': return m === 0 ? `${name}の最終入場にちょうど着きます` : `${name}の最終入場の${m}分前に着きます`;
    case 'flight': return `飛行機に間に合います(${m}分前に空港)`;
    default: return badness(r) === 0 ? 'この日はすべて間に合います' : '';
  }
}

function fixesTarget(r, targetId, b0) {
  if (badness(r) >= b0) return false;
  if (targetId === 'ret') return r.ret.margin >= 0;
  const row = r.rows.find((x) => x.id === targetId);
  return !row || !isBad(row);
}

/**
 * 「間に合わない」行の直し方を3つまで出す。予定はここでは変えない。
 * target: 行の id、または 'ret'(戻りたい時刻)
 * otherDays: [{ id, label, input }] 別の日に移す案のため
 * 戻り値: [{ type: 'stay'|'move'|'day'|'unplan', text, note, op }]
 */
export function suggestFixes(input, target, otherDays = []) {
  const stops = input.stops, n = stops.length;
  const base = computeDay(input), b0 = badness(base);
  if (b0 === 0) return [];
  const from = firstMovable(input);
  const j = target === 'ret' ? n : stops.findIndex((s) => s.id === target);
  if (j < 0) return [];
  const tRow = target === 'ret' ? base.ret : base.rows[j];
  const reason = target === 'ret' ? 'end' : tRow.status === 'closed' ? 'closed' : tRow.reason;
  const name = (i) => stops[i].name;
  const out = [];

  // 1. 滞在を短くする
  if (reason !== 'closed') {
    let best = null;
    const lastK = reason === 'fixed' || reason === 'last' || reason === 'flight' ? j - 1 : Math.min(j, n - 1);
    for (let k = from; k <= lastK; k++) {
      const s = stops[k];
      if (s.flight || !s.stay) continue;
      for (let cut = 5; s.stay - cut >= 15; cut += 5) {
        const t = stops.slice();
        t[k] = { ...s, stay: s.stay - cut };
        const r = computeDay(withStops(input, t));
        if (fixesTarget(r, target, b0)) {
          const ratio = (s.stay - cut) / s.stay;
          if (!best || ratio > best.ratio || (ratio === best.ratio && k > best.k)) best = { k, stay: s.stay - cut, ratio, r };
          break;
        }
      }
    }
    if (best) {
      const s = stops[best.k];
      out.push({
        type: 'stay', title: `${s.name}を${best.stay}分に`,
        text: `${s.name}を${s.stay}分から${best.stay}分にすると、${outcome(best.r, target, input)}`,
        op: { type: 'stay', id: s.id, stay: best.stay },
      });
    }
  }

  // 2. 順番を変える(固定した予定は動かさない)
  if (reason !== 'closed') {
    let best = null;
    for (let k = from; k < n; k++) {
      const s = stops[k];
      if (s.fixed != null || s.flight) continue;
      for (let p = from; p < n; p++) {
        if (p === k) continue;
        const t = stops.slice();
        t.splice(k, 1); t.splice(p, 0, s);
        if (t.some((x, i) => x.flight && i !== stops.indexOf(x))) continue; // 飛行機の位置は変えない
        const r = computeDay(withStops(input, t));
        if (!fixesTarget(r, target, b0)) continue;
        const score = badness(r) * 1000 + travelTotal(r);
        if (!best || score < best.score) best = { k, p, t, r, score };
      }
    }
    if (best) {
      const s = stops[best.k], i = best.t.indexOf(s);
      const where = i === 0 ? '最初' : `${best.t[i - 1].name}の後`;
      const all = badness(best.r) === 0;
      out.push({
        type: 'move', title: `${s.name}を${where}へ`,
        text: `${s.name}を${where}にすると、${all ? `すべて間に合います(戻りは${hm(best.r.ret.arrive)})` : outcome(best.r, target, input)}`,
        op: { type: 'move', id: s.id, index: i },
      });
    }
  }

  // 3と4のため: 外すと直る予定
  const removable = [];
  for (let k = from; k < n; k++) {
    const s = stops[k];
    if (s.fixed != null || s.flight) continue;
    const t = stops.slice(); t.splice(k, 1);
    const r = computeDay(withStops(input, t));
    if (target !== s.id && !fixesTarget(r, target, b0)) continue;
    if (target === s.id && badness(r) >= b0) continue;
    removable.push({ k, s, r });
  }
  removable.sort((a, b) => (a.s.must ? 1 : 0) - (b.s.must ? 1 : 0) || Math.abs(a.k - j) - Math.abs(b.k - j));

  // 3. 別の日に移す
  for (const c of removable) {
    if (out.length >= 3) break;
    if (c.s.must && removable.some((x) => !x.s.must)) continue;
    const day = otherDays.find((d) => d.input.stops.length < 15 && bestInsert(d.input, { ...c.s, departed: null }).ok);
    if (!day) continue;
    const all = badness(c.r) === 0;
    out.push({
      type: 'day', title: `${c.s.name}を${day.label}へ`,
      text: `${c.s.name}を${day.label}に移すと、${all ? 'この日はすべて間に合います' : outcome(c.r, target, input)}。${day.label}にも無理なく入ります`,
      op: { type: 'day', id: c.s.id, dayId: day.id },
    });
    break;
  }

  // 4. 候補に戻す。「絶対行く」を外すのは、ほかに方法がないときだけ
  if (out.length < 3) {
    const plain = removable.find((c) => !c.s.must);
    const pick = plain || (out.length === 0 ? removable[0] : null);
    if (pick) {
      const all = badness(pick.r) === 0;
      const result = all ? 'この日はすべて間に合います' : outcome(pick.r, target, input);
      out.push({
        type: 'unplan', title: `${pick.s.name}を候補に戻す`, must: !!pick.s.must,
        text: pick.s.must
          ? `ほかに方法がないため、「絶対行く」の${pick.s.name}を外す案です。外すと、${result}`
          : `${pick.s.name}を候補に戻すと、${result}`,
        op: { type: 'unplan', id: pick.s.id },
      });
    }
  }
  return out.slice(0, 3);
}

// 「どこに入れても無理がある」ときの言葉
export function shortText(res) {
  if (res.closed) return 'この日は定休日です';
  return res.short ? `この日は${dur(res.short)}足りません` : 'この日には入りません';
}
