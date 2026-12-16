// ひより: 見本の旅。sample:true の印で自分の旅と分け、1タップで消せる。
// 滞在時間・移動時間・営業時間は見本用に決めた値で、実在の店の情報ではない。
import { addDays, localNow } from './sun.js';

const P = (lat, lng) => ({ lat, lng });

export function makeSample(uid) {
  const start = addDays(localNow('Asia/Tokyo').date, 1);
  const id = uid();
  const days = [0, 1, 2, 3].map((i) => ({
    id: uid(), date: addDays(start, i), start: 540, end: 1260,
    stay: { name: '金沢の宿', address: '石川県金沢市(見本)', pos: P(36.5725, 136.6460) },
    origin: null, ret: null, tz: null, departed: null,
  }));
  days[3].stay = { name: '台北の宿', address: '台北市中正区(見本)', addressLocal: '臺北市中正區忠孝西路一段(見本)', pos: P(25.0478, 121.5170) };
  days[3].start = 465; days[3].end = 1380;

  const places = [], plans = [], legs = {};
  const add = (o) => {
    const p = { id: uid(), kind: 'see', stay: 60, must: false, pos: null, address: '', addressLocal: '', phone: '', hours: null, closed: [], url: '', memo: '', flight: null, created: Date.now() + places.length, ...o };
    places.push(p); return p;
  };
  const put = (day, place, extra = {}) => {
    const n = plans.filter((x) => x.dayId === day.id).length;
    const pl = { id: uid(), placeId: place.id, dayId: day.id, order: n, stay: place.stay, fixed: null, departed: null, ...extra };
    plans.push(pl); return pl;
  };
  const H = (open, close, last) => ({ open, close, ...(last != null ? { last } : {}) });

  // 1日目: 依頼文の計算例A(移動時間は見本の値を手で入れたもの)
  const d1 = days[0];
  const market = add({ name: '市場', kind: 'see', stay: 60, hours: H(420, 1020), address: '金沢市の市場(見本)', must: true });
  const garden = add({ name: '庭園', kind: 'see', stay: 90, hours: H(420, 1080) });
  const lunch = add({ name: '昼食', kind: 'food', stay: 60, hours: H(690, 870, 810), phone: '000-0000-0000', memo: 'カウンター席で予約' });
  const museum = add({ name: '美術館', kind: 'see', stay: 90, hours: H(600, 1080, 1050), closed: [1] });
  const chaya = add({ name: '茶屋街', kind: 'shop', stay: 60, hours: H(540, 1080) });
  put(d1, market); put(d1, garden); put(d1, lunch, { fixed: 750 }); put(d1, museum); put(d1, chaya);
  const chain = [`o:${d1.id}`, market.id, garden.id, lunch.id, museum.id, chaya.id, `r:${d1.id}`];
  [10, 25, 15, 10, 20, 25].forEach((m, i) => { legs[`${chain[i]}>${chain[i + 1]}`] = { min: m }; });
  legs[`${chaya.id}>r:${d1.id}`].mode = 'car';

  // 3日目: 15か所(位置から移動時間を見積もる)。60文字の名前を1つ含む
  const d3 = days[2];
  const many = [
    ['朝の喫茶店', 'rest', 30, P(36.5712, 136.6545), H(420, 1080)],
    ['武家屋敷の通り', 'see', 30, P(36.5627, 136.6512), '24h'],
    ['旧市街の路地裏にある小さな和菓子屋さんで季節の上生菓子を買って縁側でいただくひとときと、その裏手にある古い神社の長い参道', 'food', 30, P(36.5641, 136.6539), H(540, 1080)],
    ['用水路沿いの散歩道', 'see', 20, P(36.5655, 136.6560), '24h'],
    ['漆器の工房', 'shop', 30, P(36.5668, 136.6588), H(600, 1020)],
    ['神社', 'see', 20, P(36.5664, 136.6618), '24h'],
    ['おでんの昼食', 'food', 45, P(36.5700, 136.6560), H(660, 1260)],
    ['古い町家の資料館', 'see', 30, P(36.5735, 136.6590), H(570, 1020)],
    ['金箔の店', 'shop', 30, P(36.5719, 136.6668), H(540, 1080)],
    ['茶房で休む', 'rest', 30, P(36.5723, 136.6676), H(600, 1080)],
    ['寺町の寺', 'see', 30, P(36.5560, 136.6480), H(540, 990)],
    ['川べりの道', 'see', 20, P(36.5585, 136.6502), '24h'],
    ['古本屋', 'shop', 30, P(36.5612, 136.6530), null],
    ['駅の土産売り場', 'shop', 30, P(36.5781, 136.6480), H(510, 1200)],
    ['地酒の店で夕食', 'food', 60, P(36.5770, 136.6500), H(1020, 1380)],
  ];
  for (const [name, kind, stay, pos, hours] of many) put(d3, add({ name, kind, stay, pos, hours }));

  // 4日目: 時差のある飛行機(小松 10:40発 → 台北 12:55着、現地時刻)
  const d4 = days[3];
  const flight = add({
    name: '小松 → 台北', kind: 'flight', stay: 0, pos: P(36.3946, 136.4067), hours: '24h',
    flight: { from: '小松空港', to: '桃園空港', dep: 640, depTz: 'Asia/Tokyo', arr: 775, arrTz: 'Asia/Taipei', arrDay: 0, buffer: 90, after: 45, posTo: P(25.0797, 121.2342) },
  });
  const drop = add({ name: '宿に荷物を預ける', kind: 'rest', stay: 20, pos: P(25.0478, 121.5170), hours: '24h', address: '台北市中正区(見本)', addressLocal: '臺北市中正區忠孝西路一段(見本)' });
  const tea = add({ name: '茶藝館', kind: 'rest', stay: 60, pos: P(25.0330, 121.5290), hours: H(600, 1260) });
  const night = add({ name: '夜市', kind: 'food', stay: 120, pos: P(25.0880, 121.5240), hours: H(1080, 120), address: '台北市士林区(見本)', addressLocal: '臺北市士林區(見本)' });
  put(d4, flight); put(d4, drop); put(d4, tea); put(d4, night);
  legs[`o:${d4.id}>${flight.id}`] = { min: 60, mode: 'car' };
  legs[`${flight.id}:out>${drop.id}`] = { min: 50, mode: 'transit' };

  // まだ日程に入れていない候補
  add({ name: '海鮮丼の店', kind: 'food', stay: 45, pos: P(36.5712, 136.6560), hours: H(480, 900) });
  add({ name: '古い蔵の美術館', kind: 'see', stay: 60, pos: P(36.5600, 136.6580), hours: H(570, 1020), must: true });
  add({ name: '港の夕日', kind: 'see', stay: 40 });

  const resv = [
    { id: uid(), kind: 'resv', title: '昼食の予約', number: 'R-20417', at: `${d1.date}T12:30`, cancelBy: `${addDays(d1.date, -1)}T18:00`, phone: '000-0000-0000', amount: '8800', currency: 'JPY', memo: '2名。カウンター席', placeId: lunch.id, images: [] },
    { id: uid(), kind: 'doc', title: '航空券(小松→台北)', number: 'ABC123', at: `${d4.date}T10:40`, cancelBy: '', phone: '', amount: '', currency: 'JPY', memo: '手荷物1個まで', placeId: flight.id, images: [] },
    { id: uid(), kind: 'resv', title: '台北の宿', number: 'HT-88213', at: `${d4.date}T15:00`, cancelBy: `${addDays(d4.date, -3)}T23:59`, phone: '+886-0-0000-0000', amount: '4200', currency: 'TWD', memo: '', placeId: null, images: [] },
    { id: uid(), kind: 'contact', title: '旅行保険の窓口', number: '', at: '', cancelBy: '', phone: '0120-000-000', amount: '', currency: '', memo: '24時間', placeId: null, images: [] },
  ];

  return {
    v: 1, id, sample: true, name: '見本:金沢と台北', dest: '金沢・台北', start, end: days[3].date,
    tz: 'Asia/Tokyo', currency: 'JPY', created: Date.now(), updated: Date.now(),
    days, places, plans, legs, resv,
  };
}
