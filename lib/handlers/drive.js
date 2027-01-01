// 🚗日本一周ドライブ旅行(2027-02-01から、ずっと続く。2026-12-31 先生の指示。先生00001はいつでも)
// ・東京から出発→北海道→沖縄→東京にもどって1周。通るのは全国1741市区町村(drive-data.js の順番)。
// ・ふつうの市区町村は1問正解で次へ。県庁所在地(各県の最後)だけは5問連続正解で次の県へ。まちがえると連続は0。
// ・出る問題：自分の学年の算数・数学・理科(8割) ＋ 漢字・地理・歴史・公民・ことわざ(2割)。問題はクライアントで作る。
// ・MPはふえない。正解でHP+1、不正解でHP-1(HPはクライアントで足し引き)。
// ・走るには車がいる。車を買う(ずっと使える)か、レンタカー(1日5MP。その日のうちは何問でも。とちゅうで返せる)。
//   車は見た目だけのちがい(どれでも進み方は同じ)。買った車はマイホームに飾れる。
// ・🚲自転車(無料、2027-01-01 先生の指示)：いつでも乗れるが、問題は倍。ふつうの市区町村は2問正解(まちがえても数はへらない)、
//   県庁所在地は10問連続正解で次へ。
// ・1周すると「🎫宇宙旅行のチケット」(3月からの太陽系ステージに無料で進める)。2周目からも走れる。
//   チケットを持っていない人は、なんでも屋で1000MPで買える(3月1日から)。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');
const { logShopPurchase_ } = require('./shop');
const { DRIVE_PREFS } = require('../../drive-data.js');

const DRIVE_START_ = '2027-02-01';
const CAPITAL_STREAK_ = 5;
const RENTAL_MP_ = 5;
const BIKE_ = 'bicycle';
// 2027-01-02 先生の指示：🚲自転車は問題3倍(ふつう3問・県庁所在地15問連続)、🏍️バイク(500MP)は2倍(ふつう2問・県庁所在地10問連続)
const BIKE_TOWN_NEED_ = 3;
const BIKE_CAP_STREAK_ = 15;
const MOTO_ = 'moto';
const MOTO_TOWN_NEED_ = 2;
const MOTO_CAP_STREAK_ = 10;
function slow_(p) { return p.car === BIKE_ || p.car === MOTO_; } // ふつうの市区町村でまちがえても数がへらない乗り物
function need_(p, isCap) { const m = p.car === BIKE_ ? 3 : p.car === MOTO_ ? 2 : 1; return isCap ? (m === 3 ? BIKE_CAP_STREAK_ : m === 2 ? MOTO_CAP_STREAK_ : CAPITAL_STREAK_) : (m === 3 ? BIKE_TOWN_NEED_ : m === 2 ? MOTO_TOWN_NEED_ : 1); }
const TICKET_ITEM_ = 'spaceTicket';
const TICKET_MP_ = 1000;
const TICKET_SALE_START_ = '2027-03-01';
// 車(値段は 2027-01-01 先生の指示)。id は変えないこと(買った記録に使う)。
const DRIVE_CARS_ = [
  { id: 'moto', name: 'バイク', mp: 500 }, // 2027-01-02 先生の指示：問題は2倍
  { id: 'kei', name: '軽自動車', mp: 1000 },
  { id: 'toyoku', name: 'トヨク', mp: 2000 },
  { id: 'honta', name: 'ホンタ', mp: 2000 },
  { id: 'ossan', name: 'オッサン', mp: 2000 },
  { id: 'ev', name: '電気自動車', mp: 2500 },
  { id: 'benshi', name: 'ベンシ', mp: 6000 },
  { id: 'porushu', name: 'ポルシュ', mp: 8000 },
  { id: 'ferira', name: 'フェリーラ', mp: 12000 },
];
const CAR_BY_ID_ = {};
DRIVE_CARS_.forEach((c) => { CAR_BY_ID_[c.id] = c; });
// 通し番号 → その町が県の最後(県庁所在地)か
const TOWN_COUNT_ = DRIVE_PREFS.reduce((s, p) => s + p.towns.length, 0);
const CAP_IDX_ = new Set();
(function () { let i = 0; DRIVE_PREFS.forEach((p) => { i += p.towns.length; CAP_IDX_.add(i - 1); }); })();

function today_() { return dateKeyTokyo(new Date()); }
function isOpen_(id) { return id === '00001' || today_() >= DRIVE_START_; }

let ready_ = null;
function ensureTable_() {
  if (!ready_) {
    ready_ = sql().query(`CREATE TABLE IF NOT EXISTS drive_progress (
      student_id TEXT PRIMARY KEY, lap INTEGER NOT NULL DEFAULT 1, pos INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0,
      car TEXT, cars JSONB NOT NULL DEFAULT '[]'::jsonb, rental_day TEXT, correct_total INTEGER NOT NULL DEFAULT 0,
      ticket_at TIMESTAMPTZ, seq INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`, [])
      .then(() => sql().query('ALTER TABLE drive_progress ADD COLUMN IF NOT EXISTS master_car TEXT', []))
      .catch((e) => { ready_ = null; throw e; });
  }
  return ready_;
}
// 🚙レンタカー(2027-01-02 先生の指示)：毎日自動で更新して5MP(毎日0時のcron。開いたときにもまだなら更新する)。
// MPが足りなくて更新できないとき・返したとき・自転車に乗りかえたときは、東京(スタート)からやり直し。
// バイク・買った車に乗りかえたときは、やり直しにならない。
async function renewRental_(id) {
  const t = today_();
  const claim = await sql().query("UPDATE drive_progress SET rental_day = $2 WHERE student_id = $1 AND car = 'rental' AND rental_day IS DISTINCT FROM $2 RETURNING student_id", [id, t]);
  if (!claim.length) return null;
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [RENTAL_MP_, id]);
  const row = await findStudent(id);
  if (up.length) {
    try { await logShopPurchase_(id, row, '🚙レンタカー 自動更新（' + t + '）', RENTAL_MP_); } catch (e) { }
    return 'renewed';
  }
  await sql().query("UPDATE drive_progress SET pos = 0, streak = 0, car = NULL, seq = seq + 1, updated_at = now() WHERE student_id = $1 AND car = 'rental'", [id]);
  const msg = '🚙【日本一周ドライブ】MPが' + RENTAL_MP_ + 'MPより少なくなって、レンタカーを更新できなかったよ。レンタカーは返されて、東京（スタート）からやり直しになったよ。';
  try { await sql().query("UPDATE students SET pending_notice = CASE WHEN pending_notice IS NULL OR pending_notice = '' THEN $1 ELSE pending_notice || E'\\n\\n' || $1 END WHERE id = $2", [msg, id]); } catch (e) { }
  return 'reset';
}
// 毎日0時(cron-daily)：レンタカーに乗っている人を全員更新する
async function chargeDriveRentals_() {
  await ensureTable_();
  const r = await sql().query("SELECT student_id FROM drive_progress WHERE car = 'rental' AND rental_day IS DISTINCT FROM $1", [today_()]);
  let renewed = 0, reset = 0;
  for (const x of r) { const k = await renewRental_(x.student_id); if (k === 'renewed') renewed++; else if (k === 'reset') reset++; }
  return { renewed, reset };
}
async function get_(id) {
  await sql().query('INSERT INTO drive_progress (student_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  const k = await renewRental_(id);
  const p = (await sql().query('SELECT * FROM drive_progress WHERE student_id = $1', [id]))[0];
  if (k === 'reset') p._rentalReset = true;
  if (k === 'renewed') p._rentalRenewed = true;
  return p;
}
function arr_(v) { return Array.isArray(v) ? v : []; }
// 今その車で走れるか(買った車なら いつでも。レンタカーなら今日の分をはらっていれば)
function canDrive_(p) {
  if (!p.car) return false;
  if (p.car === 'rental') return p.rental_day === today_();
  if (p.car === BIKE_) return true;
  return arr_(p.cars).indexOf(p.car) !== -1;
}
function view_(p, row) {
  const items = Array.isArray(row && row.items) ? row.items : [];
  return {
    lap: Number(p.lap) || 1, pos: Number(p.pos) || 0, streak: Number(p.streak) || 0, total: TOWN_COUNT_, capStreak: need_(p, true), townNeed: need_(p, false),
    car: p.car || null, cars: arr_(p.cars), rentalDay: p.rental_day || null, rentalToday: p.rental_day === today_(), canDrive: canDrive_(p),
    correctTotal: Number(p.correct_total) || 0, ticket: items.indexOf(TICKET_ITEM_) !== -1,
    carList: DRIVE_CARS_, rentalMp: RENTAL_MP_, ticketMp: TICKET_MP_, ticketSale: id_ticketSaleOpen_(row && row.id),
    start: DRIVE_START_, ticketSaleStart: TICKET_SALE_START_, masterCar: p.master_car || null, masterCarChoices: MASTER_CARS_,
    rentalReset: !!p._rentalReset, rentalRenewed: !!p._rentalRenewed,
  };
}
// 👑 ことば道場の「ことば大師範」(4つ全部師範)は、オッサン・トヨク・ホンタから好きな1台を無料でもらえる(1回だけ。2027-01-01 先生の指示)
const MASTER_CARS_ = ['ossan', 'toyoku', 'honta'];
async function isGrandMaster_(id) {
  try {
    const r = await sql().query('SELECT count(DISTINCT unit) AS n FROM dojo_stats WHERE student_id = $1 AND rank >= 5', [id]);
    return Number(r[0].n) >= 4;
  } catch (e) { return false; }
}
async function handleDriveClaimMasterCar(body) {
  const id = String(body.id || '').trim();
  const car = String(body.car || '');
  if (!id) return { ok: false, error: 'missing_id' };
  if (MASTER_CARS_.indexOf(car) === -1) return { ok: false, error: 'bad_car' };
  await ensureTable_();
  if (!(await isGrandMaster_(id))) return { ok: false, error: 'not_grand_master' };
  const p0 = await get_(id);
  if (p0.master_car) return { ok: false, error: 'already_claimed' };
  if (arr_(p0.cars).indexOf(car) !== -1) return { ok: false, error: 'already_have' };
  const u = await sql().query(`UPDATE drive_progress SET cars = cars || to_jsonb($2::text), car = $2, master_car = $2, seq = seq + 1, updated_at = now()
    WHERE student_id = $1 AND master_car IS NULL AND NOT (cars @> to_jsonb($2::text)) RETURNING *`, [id, car]);
  if (!u.length) return { ok: false, error: 'already_claimed' };
  const row = await findStudent(id);
  try { await logShopPurchase_(id, row, '👑大師範のごほうび 🚗車 ' + CAR_BY_ID_[car].name + '（無料）', 0); } catch (e) { }
  return Object.assign({ ok: true, claimed: car, open: isOpen_(id), points: Number(row.points) || 0, grandMaster: true }, view_(u[0], row));
}
function id_ticketSaleOpen_(id) { return id === '00001' || today_() >= TICKET_SALE_START_; }

async function handleDriveStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const p = await get_(id);
  return Object.assign({ ok: true, open: isOpen_(id), points: Number(row.points) || 0, grandMaster: await isGrandMaster_(id) }, view_(p, row));
}

// 車を買う { id, car }。買った車にそのまま乗る。
async function handleDriveBuyCar(body) {
  const id = String(body.id || '').trim();
  const car = CAR_BY_ID_[String(body.car || '')];
  if (!id) return { ok: false, error: 'missing_id' };
  if (!car) return { ok: false, error: 'bad_car' };
  if (!isOpen_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const p = await get_(id);
  if (arr_(p.cars).indexOf(car.id) !== -1) return { ok: false, error: 'already_have' };
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [car.mp, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points', need: car.mp };
  const u = await sql().query(`UPDATE drive_progress SET cars = cars || to_jsonb($2::text), car = $2, seq = seq + 1, updated_at = now()
    WHERE student_id = $1 AND NOT (cars @> to_jsonb($2::text)) RETURNING *`, [id, car.id]);
  if (!u.length) { await sql().query('UPDATE students SET points = points + $1 WHERE id = $2', [car.mp, id]); return { ok: false, error: 'already_have' }; }
  try { await logShopPurchase_(id, row, '🚗車 ' + car.name, car.mp); } catch (e) { }
  const row2 = await findStudent(id);
  return Object.assign({ ok: true, bought: car.id, points: Number(up[0].points) || 0, open: true }, view_(u[0], row2));
}

// 乗る車を選ぶ { id, car }（買った車のどれか、または 'rental'＝レンタカーを借りる(今日まだなら5MP)）
async function handleDriveUseCar(body) {
  const id = String(body.id || '').trim();
  const want = String(body.car || '');
  if (!id) return { ok: false, error: 'missing_id' };
  if (!isOpen_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const p = await get_(id);
  let points = Number(row.points) || 0, paid = 0;
  if (want === 'rental') {
    if (p.rental_day !== today_()) {
      const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [RENTAL_MP_, id]);
      if (!up.length) return { ok: false, error: 'insufficient_points', need: RENTAL_MP_ };
      points = Number(up[0].points) || 0; paid = RENTAL_MP_;
      try { await logShopPurchase_(id, row, '🚙レンタカー（' + today_() + '）', RENTAL_MP_); } catch (e) { }
    }
    const u = await sql().query('UPDATE drive_progress SET car = $2, rental_day = $3, seq = seq + 1, updated_at = now() WHERE student_id = $1 RETURNING *', [id, 'rental', today_()]);
    return Object.assign({ ok: true, paid, points, open: true }, view_(u[0], row));
  }
  if (want !== BIKE_ && (!CAR_BY_ID_[want] || arr_(p.cars).indexOf(want) === -1)) return { ok: false, error: 'not_owned' };
  // レンタカーから自転車に乗りかえたら、東京(スタート)からやり直し(2027-01-02 先生の指示)
  const u = await sql().query("UPDATE drive_progress SET pos = CASE WHEN car = 'rental' AND $2 = 'bicycle' THEN 0 ELSE pos END, streak = CASE WHEN car = 'rental' AND $2 = 'bicycle' THEN 0 ELSE streak END, car = $2, seq = seq + 1, updated_at = now() WHERE student_id = $1 RETURNING *", [id, want]);
  return Object.assign({ ok: true, paid: 0, points, open: true }, view_(u[0], row));
}

// レンタカーを返す(ドライブをやめる)。東京(スタート)からやり直しになる(2027-01-02〜)。今日はらった5MPはもどらない(同じ日にまた借りるときは、もうはらわない)。
async function handleDriveReturn(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const row = await findStudent(id);
  const u = await sql().query("UPDATE drive_progress SET pos = CASE WHEN car = 'rental' THEN 0 ELSE pos END, streak = CASE WHEN car = 'rental' THEN 0 ELSE streak END, car = NULL, seq = seq + 1, updated_at = now() WHERE student_id = $1 RETURNING *", [id]);
  if (!u.length) return { ok: false, error: 'not_found' };
  return Object.assign({ ok: true, open: isOpen_(id) }, view_(u[0], row));
}

// 1問答えるたびに { id, correct }
async function handleDriveAnswer(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!isOpen_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const correct = !!body.correct;
  for (let attempt = 0; attempt < 4; attempt++) {
    const p = await get_(id);
    if (!canDrive_(p)) return { ok: false, error: p.car === 'rental' ? 'rental_expired' : 'no_car' };
    let pos = Number(p.pos) || 0, streak = Number(p.streak) || 0, lap = Number(p.lap) || 1;
    let arrived = -1, lapDone = false;
    const isCap = CAP_IDX_.has(pos);
    if (correct) { streak++; if (streak >= need_(p, isCap)) { arrived = pos; pos++; streak = 0; } }
    else if (isCap || !slow_(p)) streak = 0; // 自転車・バイクのふつうの市区町村は、まちがえても数はへらない
    if (pos >= TOWN_COUNT_) { lapDone = true; lap++; pos = 0; streak = 0; }
    const upd = await sql().query(`UPDATE drive_progress SET pos = $2, streak = $3, lap = $4, correct_total = correct_total + $5,
        ticket_at = CASE WHEN $6 THEN COALESCE(ticket_at, now()) ELSE ticket_at END, seq = seq + 1, updated_at = now()
      WHERE student_id = $1 AND seq = $7 RETURNING *`, [id, pos, streak, lap, correct ? 1 : 0, lapDone, p.seq]);
    if (!upd.length) continue; // ほかの端末と同時に答えた：読み直してやり直す
    // 四国と同じく、正解は経験値の上限で戻されないように数える
    if (correct) await sql().query('UPDATE students SET logged_correct_count = COALESCE(logged_correct_count, 0) + 1 WHERE id = $1', [id]);
    let ticketNew = false;
    let row = await findStudent(id);
    if (lapDone) {
      const items = Array.isArray(row && row.items) ? row.items.slice() : [];
      if (items.indexOf(TICKET_ITEM_) === -1) {
        items.push(TICKET_ITEM_); ticketNew = true;
        await sql().query('UPDATE students SET items = $2 WHERE id = $1', [id, JSON.stringify(items)]);
        row = await findStudent(id);
      }
    }
    return Object.assign({ ok: true, arrived, lapDone, ticketNew, open: true }, view_(upd[0], row));
  }
  return { ok: false, error: 'busy' };
}

// 🎫宇宙旅行のチケットをなんでも屋で買う(3月1日から。1000MP。持っている人は買えない)
async function handleBuySpaceTicket(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!id_ticketSaleOpen_(id)) return { ok: false, error: 'not_yet', start: TICKET_SALE_START_ };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const items = Array.isArray(row.items) ? row.items.slice() : [];
  if (items.indexOf(TICKET_ITEM_) !== -1) return { ok: false, error: 'already_have' };
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [TICKET_MP_, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points' };
  items.push(TICKET_ITEM_);
  await sql().query('UPDATE students SET items = $2 WHERE id = $1', [id, JSON.stringify(items)]);
  try { await logShopPurchase_(id, row, '🎫宇宙旅行のチケット', TICKET_MP_); } catch (e) { }
  return { ok: true, remainingPoints: Number(up[0].points) || 0 };
}

// 先生(00001)のテスト用 { id:'00001', set: 通し番号 } / { reset: true }
async function handleDriveAdmin(body) {
  const id = String(body.id || '').trim();
  if (id !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTable_();
  await get_(id);
  if (body.reset) await sql().query("UPDATE drive_progress SET pos = 0, streak = 0, lap = 1, car = NULL, cars = '[]'::jsonb, master_car = NULL, rental_day = NULL, ticket_at = NULL, seq = seq + 1 WHERE student_id = $1", [id]);
  else {
    const n = Math.max(0, Math.min(TOWN_COUNT_ - 1, Math.floor(Number(body.set)) || 0));
    await sql().query('UPDATE drive_progress SET pos = $2, streak = 0, seq = seq + 1 WHERE student_id = $1', [id, n]);
  }
  return handleDriveStatus({ id });
}

// マイホームに飾れる車(買った車)
async function ownedCars(id) {
  await ensureTable_();
  const r = await sql().query('SELECT cars FROM drive_progress WHERE student_id = $1', [id]);
  return r.length ? arr_(r[0].cars).filter((c) => CAR_BY_ID_[c]) : [];
}

module.exports = { chargeDriveRentals_, handleDriveClaimMasterCar, handleDriveStatus, handleDriveBuyCar, handleDriveUseCar, handleDriveReturn, handleDriveAnswer, handleBuySpaceTicket, handleDriveAdmin, ownedCars, DRIVE_CARS_ };
