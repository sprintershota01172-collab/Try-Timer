// 実行: node --test hiyori/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeDay, deadlines, hm, rowLabel, estimateLeg, resolveLeg, pickWindow, badness, parseHM } from '../calc.js';
import { bestInsert, suggestFixes, shortText } from '../plan.js';
import { sunTimes, tzOffset, dateRange, addDays } from '../sun.js';

// 見本の1日(宿を9:00に出る)。移動時間と滞在時間は依頼文の表の値
function exampleA() {
  return {
    start: 540, end: 1260, weekday: 3,
    origin: { key: 'o' }, ret: { key: 'r' },
    legMap: { 'o>m': { min: 10 }, 'm>g': { min: 25 }, 'g>l': { min: 15 }, 'l>a': { min: 10 }, 'a>c': { min: 20 }, 'c>r': { min: 25 } },
    stops: [
      { id: 'm', key: 'm', name: '市場', stay: 60, hours: { open: 420, close: 1020 } },
      { id: 'g', key: 'g', name: '庭園', stay: 90, hours: { open: 420, close: 1080 } },
      { id: 'l', key: 'l', name: '昼食', stay: 60, fixed: 750, hours: { open: 690, close: 870, last: 810 } },
      { id: 'a', key: 'a', name: '美術館', stay: 90, hours: { open: 600, close: 1080, last: 1050 } },
      { id: 'c', key: 'c', name: '茶屋街', stay: 60, hours: { open: 540, close: 1080 } },
    ],
  };
}
const times = (r) => r.rows.map((x) => `${hm(x.arrive)}-${hm(x.depart)}`);

test('例A: 表のとおりの到着と出発', () => {
  const r = computeDay(exampleA());
  assert.deepEqual(times(r), ['9:10-10:10', '10:35-12:05', '12:20-13:30', '13:40-15:10', '15:30-16:30']);
  assert.equal(hm(r.ret.arrive), '16:55');
});

test('例A: 昼食は「ぎりぎり、あと10分」で、ほかは余裕あり', () => {
  const r = computeDay(exampleA());
  const lunch = r.rows[2];
  assert.equal(lunch.status, 'tight');
  assert.equal(lunch.margin, 10);
  assert.equal(rowLabel(lunch), 'あと10分');
  assert.equal(lunch.wait, 10);            // 12:20に着き、予約の12:30まで待つ
  assert.equal(lunch.waitFor, 'fixed');
  for (const i of [0, 1, 3, 4]) assert.equal(r.rows[i].status, 'ok', `行${i}`);
  assert.equal(r.ret.status, 'ok');
});

test('例A: 市場を出る期限は10:20(昼の予約から逆算)', () => {
  const input = exampleA(), r = computeDay(input), d = deadlines(input, r);
  assert.equal(hm(d[1].time), '10:20');
  assert.equal(d[1].bind.kind, 'fixed');
  assert.equal(d[1].bind.index, 2);
});

test('例B: 庭園120分で昼食に12:50着、20分足りない。宿は17:15', () => {
  const input = exampleA();
  input.stops[1].stay = 120;
  const r = computeDay(input);
  assert.equal(hm(r.rows[2].arrive), '12:50');
  assert.equal(r.rows[2].status, 'late');
  assert.equal(rowLabel(r.rows[2]), '20分足りない');
  assert.equal(hm(r.ret.arrive), '17:15');
});

test('例B: 庭園を100分に縮める案で、昼食にちょうど12:30着', () => {
  const input = exampleA();
  input.stops[1].stay = 120;
  const fixes = suggestFixes(input, 'l');
  assert.ok(fixes.length >= 1 && fixes.length <= 3);
  const f = fixes[0];
  assert.equal(f.type, 'stay');
  assert.deepEqual(f.op, { type: 'stay', id: 'g', stay: 100 });
  assert.equal(f.text, '庭園を120分から100分にすると、昼食の12:30にちょうど着きます');
  // 案を選ぶまで予定は変わっていない
  assert.equal(input.stops[1].stay, 120);
  input.stops[1].stay = 100;
  const r = computeDay(input);
  assert.equal(hm(r.rows[2].arrive), '12:30');
});

test('例C: 当日、市場を10:40に出ると昼食に12:50着、20分足りない', () => {
  const input = exampleA();
  input.departed = 540;
  input.stops[0].departed = 640;
  const r = computeDay(input);
  assert.equal(hm(r.rows[2].arrive), '12:50');
  assert.equal(rowLabel(r.rows[2]), '20分足りない');
  assert.equal(r.rows[0].status, 'done');
});

test('例C: 庭園を70分に縮める案で、12:30着', () => {
  const input = exampleA();
  input.departed = 540;
  input.stops[0].departed = 640;
  const fixes = suggestFixes(input, 'l');
  assert.deepEqual(fixes[0].op, { type: 'stay', id: 'g', stay: 70 });
  assert.ok(fixes.every((f) => f.op.id !== 'm'), 'もう出た市場は動かさない');
  input.stops[1].stay = 70;
  assert.equal(hm(computeDay(input).rows[2].arrive), '12:30');
});

test('直し方: 固定した予定の時刻と位置を変える案は出さない', () => {
  const input = exampleA();
  input.stops[1].stay = 120;
  for (const f of suggestFixes(input, 'l')) {
    assert.notEqual(f.op.id, 'l');
  }
});

test('直し方: 「絶対行く」を外す案は、ほかに方法がないときだけ', () => {
  const input = exampleA();
  input.stops[1].stay = 120;
  input.stops.forEach((s) => (s.must = true));
  const fixes = suggestFixes(input, 'l');
  assert.ok(!fixes.some((f) => f.type === 'unplan'), '縮める案があるので外す案は出ない');

  // 縮められず、順番も変えられないとき
  const tight = {
    start: 540, end: 1260, origin: { key: 'o' }, ret: { key: 'r' },
    legMap: { 'o>x': { min: 10 }, 'x>y': { min: 10 }, 'o>y': { min: 5 } },
    stops: [
      { id: 'x', key: 'x', name: '城', stay: 15, must: true, hours: { open: 540, close: 570 } },
      { id: 'y', key: 'y', name: '寿司', stay: 60, fixed: 555, hours: '24h' },
    ],
  };
  const f2 = suggestFixes(tight, 'y');
  assert.equal(f2.length, 1);
  assert.equal(f2[0].type, 'unplan');
  assert.ok(f2[0].must);
  assert.match(f2[0].text, /ほかに方法がない/);
});

test('時刻計算のルール: 開店前に着いたら待つ', () => {
  const r = computeDay({
    start: 540, origin: { key: 'o' }, ret: { key: 'r' }, legMap: { 'o>a': { min: 10 } },
    stops: [{ id: 'a', key: 'a', name: '美術館', stay: 60, hours: { open: 600, close: 1020 } }],
  });
  assert.equal(r.rows[0].arrive, 550);
  assert.equal(r.rows[0].wait, 50);
  assert.equal(r.rows[0].waitFor, 'open');
  assert.equal(hm(r.rows[0].depart), '11:00');
});

test('時刻計算のルール: 固定より遅れて着いたら、着いた時刻から滞在を数える', () => {
  const r = computeDay({
    start: 540, origin: { key: 'o' }, ret: { key: 'r' }, legMap: { 'o>a': { min: 60 } },
    stops: [{ id: 'a', key: 'a', name: '予約', stay: 30, fixed: 570, hours: '24h' }],
  });
  assert.equal(r.rows[0].start, 600);
  assert.equal(r.rows[0].depart, 630);
  assert.equal(r.rows[0].margin, -30);
});

test('閉店: 出る時刻が閉店以前なら間に合う。最終入場は着く時刻と比べる', () => {
  const mk = (stay, last) => computeDay({
    start: 540, origin: { key: 'o' }, ret: { key: 'r' }, legMap: { 'o>a': { min: 0 } },
    stops: [{ id: 'a', key: 'a', name: '店', stay, hours: { open: 540, close: 600, last } }],
  }).rows[0];
  assert.equal(mk(60).status, 'tight');
  assert.equal(mk(60).margin, 0);
  assert.equal(mk(61).status, 'late');
  const withLast = mk(10, 530 + 1440 * 0 + 5); // 最終入場 8:55 は開店前なので翌日扱いにならず、到着9:00と比べる
  assert.ok(withLast.margin !== null);
});

test('日付をまたぐ営業時間(18:00〜翌2:00)', () => {
  const h = { open: 1080, close: 120 };
  assert.equal(pickWindow(h, [], 3, 1410).state, 'open');        // 23:30
  assert.equal(pickWindow(h, [], 3, 1440 + 60).state, 'open');   // 翌1:00
  assert.equal(pickWindow(h, [], 3, 60).state, 'open');          // 当日1:00は前日の営業
  assert.equal(pickWindow(h, [], 3, 600).state, 'wait');         // 10:00は18:00まで待つ
  const r = computeDay({
    start: 1320, end: 1560, origin: { key: 'o' }, ret: { key: 'r' }, legMap: { 'o>a': { min: 30 }, 'a>r': { min: 10 } },
    stops: [{ id: 'a', key: 'a', name: 'バー', stay: 200, hours: h }],
  });
  assert.equal(hm(r.rows[0].depart), '翌1:50');
  assert.equal(r.rows[0].margin, 10);
  assert.equal(r.rows[0].status, 'tight');
});

test('定休日: その曜日は「定休日」。前日の深夜営業は前日の曜日で判定', () => {
  const s = { id: 'a', key: 'a', name: '店', stay: 30, hours: { open: 600, close: 1200 }, closed: [3] };
  const base = { start: 540, origin: { key: 'o' }, ret: { key: 'r' }, legMap: { 'o>a': { min: 10 } } };
  assert.equal(computeDay({ ...base, weekday: 3, stops: [s] }).rows[0].status, 'closed');
  assert.equal(rowLabel(computeDay({ ...base, weekday: 3, stops: [s] }).rows[0]), '定休日');
  assert.notEqual(computeDay({ ...base, weekday: 4, stops: [s] }).rows[0].status, 'closed');
  assert.equal(pickWindow({ open: 1080, close: 120 }, [2], 3, 60).state, 'wait'); // 火曜休み → 水曜1:00は開いておらず、水曜18:00を待つ
  assert.equal(pickWindow({ open: 600, close: 1200 }, [3], 3, 1300).closed, true);
});

test('営業時間が入っていなければ「未確認」。間に合うとは書かない', () => {
  const r = computeDay({
    start: 540, origin: { key: 'o' }, ret: { key: 'r' },
    stops: [{ id: 'a', key: 'a', name: '古本屋', stay: 45 }],
  });
  assert.equal(r.rows[0].status, 'unknown');
  assert.equal(rowLabel(r.rows[0]), '営業時間は未確認');
});

test('移動時間: 入れた時間を必ず使う。位置があれば道のりから、なければ仮に20分', () => {
  const a = { lat: 36.5613, lng: 136.6562 }, b = { lat: 36.5625, lng: 136.6626 };
  assert.deepEqual(resolveLeg({ min: 7 }, a, b), { min: 7, mode: null, estimate: false, source: 'user', km: null });
  const near = estimateLeg(a, b);
  assert.equal(near.mode, 'walk');           // 直線0.59km×1.3=0.77km ≦ 1.5km
  assert.equal(near.min, 15);                // 0.77km ÷ 4.5km/h = 10.3分 → 15分
  assert.equal(near.estimate, true);
  const far = estimateLeg({ lat: 36.5781, lng: 136.6480 }, { lat: 36.5466, lng: 136.6527 });
  assert.equal(far.mode, 'transit');         // 3.53km×1.3=4.59km
  assert.equal(far.min, 25);                 // 4.59÷20×60+10 = 23.8 → 25分
  const car = estimateLeg({ lat: 36.5781, lng: 136.6480 }, { lat: 36.5466, lng: 136.6527 }, 'car');
  assert.equal(car.min, 20);                 // 4.59÷25×60+5 = 16.0 → 20分
  const none = estimateLeg(null, b);
  assert.equal(none.min, 20);
  assert.equal(none.estimate, true);
});

test('最後の予定の後に、泊まる所までの移動を足す', () => {
  const r = computeDay({ start: 540, end: 600, origin: { key: 'o' }, ret: { key: 'r' }, legMap: { 'o>a': { min: 0 }, 'a>r': { min: 30 } },
    stops: [{ id: 'a', key: 'a', name: '店', stay: 45, hours: '24h' }] });
  assert.equal(r.ret.arrive, 615);
  assert.equal(r.ret.margin, -15);
  assert.equal(badness(r), 15);
});

test('時差のある飛行機: 現地時刻で入れ、所要はアプリが出す。到着後は到着地の時刻', () => {
  const r = computeDay({
    start: 480, end: 1260, origin: { key: 'o' }, ret: { key: 'r' },
    legMap: { 'o>f': { min: 60 }, 'f:out>h': { min: 40 }, 'h>r': { min: 0 } },
    stops: [
      { id: 'f', key: 'f', name: '小松→台北', flight: { dep: 640, arr: 775, depOffset: 540, arrOffset: 480, buffer: 90, after: 45 } },
      { id: 'h', key: 'h', name: '夜市', stay: 120, hours: { open: 1080, close: 120 } },
    ],
  });
  const f = r.rows[0];
  assert.equal(hm(f.arrive), '9:00');
  assert.equal(f.margin, 10);                 // 10:40発の90分前(9:10)に空港
  assert.equal(f.flightMin, 195);             // 10:40(UTC+9)→12:55(UTC+8) は3時間15分
  assert.equal(f.shift, -60);
  assert.equal(hm(f.depart), '13:40');        // 到着12:55+45分
  assert.equal(hm(r.rows[1].arrive), '14:20');
  assert.equal(r.rows[1].wait, 220);          // 夜市は18:00まで待つ
  assert.equal(hm(r.rows[1].depart), '20:00');
});

test('候補を入れる: 予約を守れて移動が一番増えない位置', () => {
  const input = exampleA();
  input.stops = input.stops.filter((s) => s.id !== 'g');
  const res = bestInsert(input, { id: 'g', key: 'g', name: '庭園', stay: 90, hours: { open: 420, close: 1080 } });
  assert.ok(res.ok);
  assert.equal(res.result.rows[res.index].status === 'late', false);
  assert.ok(res.result.rows.find((r) => r.id === 'l').margin >= 0);
});

test('候補を入れる: どこに入れても無理なら入れず、不足分を返す', () => {
  const input = exampleA();
  input.end = 1020; // 17:00に戻りたい
  const res = bestInsert(input, { id: 'z', key: 'z', name: '城', stay: 60, hours: '24h' });
  assert.equal(res.ok, false);
  assert.equal(res.short, 70);
  assert.equal(shortText(res), 'この日は1時間10分足りません');
});

test('日の出と日の入り(東京 2026-12-16 はおよそ6:44と16:30)', () => {
  const off = tzOffset('Asia/Tokyo', '2026-12-16');
  assert.equal(off, 540);
  const s = sunTimes('2026-12-16', { lat: 35.6895, lng: 139.6917 }, off);
  assert.ok(Math.abs(s.rise - (6 * 60 + 44)) <= 3, hm(s.rise));
  assert.ok(Math.abs(s.set - (16 * 60 + 30)) <= 3, hm(s.set));
  assert.equal(tzOffset('Asia/Taipei', '2026-12-16'), 480);
});

test('日付の小道具', () => {
  assert.deepEqual(dateRange('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(parseHM('9:05'), 545);
  assert.equal(parseHM('１２：３０'), 750);
  assert.equal(parseHM('25:99'), null);
});
