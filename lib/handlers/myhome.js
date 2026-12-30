// 🏠マイホーム購入企画(2026-12-26 先生の指示)
// ・レベル300以上(12/30 500→300)なら、全国の好きな町(lib/myhomeData.js)に家を1軒買える(最大12000MP〜最安2000MP)。
// ・都市部(u)はマンションだけ、農村・過疎部(r)は戸建てだけ、中間(m)はどちらか選べる。
// ・買うと自分の部屋が1つ持てて、持っている武器や小物を飾れる(飾っても使える。飾る物の記録だけ持つ)。
// ・1人1軒。引っ越すと、今の家は買った値段の半分で売れる(飾った物は新しい部屋へそのまま)。
// ・ほかの人がどの町に住んでいるか(ニックネーム)は見られる。部屋の中は見られない。
// ・2026-12-27から全員(それまでは先生00001だけのプレビュー)。
// 2026-12-27 先生の指示(楽しくする①〜⑦)：①カギの演出と住所(番地＝その町で買った順) ②窓の景色(アプリ側) ③表札
// ④ただいまボーナス(1日1回、家に入るとHP+10。HPはアプリ側で足して同期する) ⑤家具ショップ ⑥豪邸ランキング(点数と町だけ。部屋の中は見せない)
// ⑦ご近所あいさつ(同じ町の人に1日1回。送った人・受け取った人とも+1MP)・にぎわい度・名物(同じ町に3人以上で名物がもらえる)
// 🏝️海外の別荘(リクエスト#58、2026-12-27 先生の指示)：世界制覇(世界一周1周以上)＋レベル500以上で買える(12/30 1000→500)。日本に家がある人だけ(別荘だけは買えない)。
// 1人1軒。買いかえるときは今の別荘を半額で売る(日本の家と同じ)。値段は国・地域の物価で1000〜30000MP。
// 🔑賃貸(2026-12-27 先生の指示)：日本の家は買わずに借りることもできる。家賃は値段の1/5(2026-12-30〜。6000MPなら1200MP)。
// 住み始めた時と毎月1日に家賃を引き落とす(cron-daily から chargeAllRent_、本人が開いた時にも念のため)。賃貸は売れない(引っ越しても0MP)。
// 家賃が払えなかったら退去(tenure='out')。家具・飾り物・名物・別荘の記録はのこる。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { MYHOME_TOWNS, MYHOME_TOWN_BY_KEY, MYHOME_MEIBUTSU, MYHOME_FURNITURE, MYHOME_FURNITURE_BY_ID, MYHOME_VILLAS, MYHOME_VILLA_BY_KEY } = require('../myhomeData');
const { nicknameForId } = require('./ranking');
const { logShopPurchase_ } = require('./shop');

const MYHOME_START_ = '2026-12-27'; // 2026-12-26 先生の指示：12月27日から全員が買える
const { dateKeyTokyo } = require('../util');
const MYHOME_MIN_LEVEL_ = 300; // 2026-12-30 先生の指示：500→300
const MYHOME_DECOR_MAX_ = 12;
const DECOR_RE_ = /^(item|flame|ds|gem|fig|mb|car):[A-Za-z0-9_]{0,40}$/; // car:＝🚗ドライブ旅行で買った車(2026-12-31)
const MOVE_FEE_ = 100;        // 引っ越し代(2026-12-27 先生の指示)。はじめて買うときはかからない
const TADAIMA_HP_ = 5;        // 2026-12-27 先生の指示：ただいまボーナスはHP+5(10→5)
const TADAIMA_KOTATSU_HP_ = 5; // こたつを置いていると+5(2026-12-27 先生の指示。1→10→5)
const TADAIMA_BED_HP_ = 8; // ベッドを置いていると+8(2026-12-27 先生の指示。3→8)
const GREET_MP_ = 1;          // あいさつ：送った人・受け取った人とも+1MP(1日1回送れる)
const MEIBUTSU_MIN_ = 3;      // 同じ町に3人以上で名物
const RENT_OPEN_ = false; // (古い設定。今は RENT_START_ で開く)
// 🔑賃貸(2026-12-30 先生の指示)：2027-01-01から全員に。家賃は販売価格の1/5(毎月1日に自動で引き落とし)。
// レベルは関係なく借りられる。ただし、住んでいる人が5人以上の町では借りられない。
const RENT_START_ = '2027-01-01';
const RENT_DIV_ = 5;
const RENT_FULL_ = 5;
function rentOpenFor_(id) { return RENT_OPEN_ || id === '00001' || dateKeyTokyo(new Date()) >= RENT_START_; }
const VILLA_MIN_LEVEL_ = 500; // 別荘：レベル500以上(2026-12-30 先生の指示：1000→500)
function worldDone_(row) { return (Number(row.worldLap) || 1) >= 2; } // 世界制覇＝世界一周を1周以上
const DECOR_SCORE_ = { fig: 4, ds: 5, flame: 4, gem: 3, item: 2, mb: 3 };

function openFor_(id) { return id === '00001' || dateKeyTokyo(new Date()) >= MYHOME_START_; }

let ready_ = null;
function ensureTable_() {
  if (!ready_) {
    ready_ = sql().query(`CREATE TABLE IF NOT EXISTS my_home (
      student_id TEXT PRIMARY KEY, town_key TEXT NOT NULL, home_type TEXT NOT NULL, price INTEGER NOT NULL,
      bought_at TIMESTAMPTZ NOT NULL DEFAULT now(), decor JSONB NOT NULL DEFAULT '[]'::jsonb)`, [])
      .then(() => sql().query(`ALTER TABLE my_home ADD COLUMN IF NOT EXISTS addr_no INTEGER, ADD COLUMN IF NOT EXISTS furniture JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS tadaima_day TEXT, ADD COLUMN IF NOT EXISTS meibutsu JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS villa_key TEXT, ADD COLUMN IF NOT EXISTS villa_price INTEGER, ADD COLUMN IF NOT EXISTS villa_bought_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS tenure TEXT NOT NULL DEFAULT 'own', ADD COLUMN IF NOT EXISTS rent_paid_month TEXT,
        ADD COLUMN IF NOT EXISTS villa_furniture JSONB NOT NULL DEFAULT '[]'::jsonb`, []))
      .then(() => sql().query(`UPDATE my_home m SET addr_no = x.rn FROM (SELECT student_id, row_number() OVER (PARTITION BY town_key ORDER BY bought_at) AS rn FROM my_home) x
        WHERE m.student_id = x.student_id AND m.addr_no IS NULL`, []))
      .then(() => sql().query(`CREATE TABLE IF NOT EXISTS my_home_greet (day TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (day, from_id))`, []))
      .catch((e) => { ready_ = null; throw e; });
  }
  return ready_;
}

function typesFor_(kind) { return kind === 'u' ? ['mansion'] : kind === 'r' ? ['house'] : ['mansion', 'house']; }
function typeLabel_(t) { return t === 'mansion' ? 'マンション' : '戸建て'; }
function prefNo_(townKey) { return Number(String(townKey).split('-')[0]) || 0; }
function arr_(v) { return Array.isArray(v) ? v : []; }
// 豪華さの点数：家の値段/100 ＋ 家具 ＋ 飾った物
function score_(h) {
  let sc = (h.tenure === 'rent' ? 0 : Math.floor((Number(h.price) || 0) / 100)) + Math.floor((Number(h.villa_price) || 0) / 100);
  arr_(h.furniture).forEach((fid) => { const x = MYHOME_FURNITURE_BY_ID[fid]; if (x) sc += x.score; });
  if (h.villa_key) arr_(h.villa_furniture).forEach((fid) => { const x = MYHOME_FURNITURE_BY_ID[fid]; if (x) sc += x.score; });
  arr_(h.decor).forEach((k) => { sc += DECOR_SCORE_[String(k).split(':')[0]] || 0; });
  return sc;
}
function homeOut_(h, today) {
  if (!h) return null;
  const t = MYHOME_TOWN_BY_KEY[h.town_key];
  return {
    key: h.town_key, pref: t ? t.pref : '', city: t ? t.city : '', kind: t ? t.kind : 'm', type: h.home_type, price: Number(h.price) || 0,
    tenure: h.tenure || 'own', rentMp: rentOf_(h.price),
    sellMp: h.tenure === 'rent' ? 0 : Math.floor((Number(h.price) || 0) / 2), boughtAt: h.bought_at, decor: arr_(h.decor),
    addrNo: Number(h.addr_no) || 0, furniture: arr_(h.furniture), meibutsu: arr_(h.meibutsu).map(Number),
    tadaimaDone: !!today && h.tadaima_day === today, score: score_(h),
    villa: villaOut_(h),
  };
}
function rentOf_(price) { return Math.max(1, Math.floor((Number(price) || 0) / RENT_DIV_)); }
function monthKey_() { return dateKeyTokyo(new Date()).slice(0, 7); }
function villaOut_(h) {
  const v = h && h.villa_key ? MYHOME_VILLA_BY_KEY[h.villa_key] : null;
  if (!v) return null;
  const price = Number(h.villa_price) || 0;
  return { key: v.key, region: v.region, country: v.country, place: v.place, flag: v.flag, view: v.view, price, sellMp: Math.floor(price / 2), furniture: arr_(h.villa_furniture) };
}
function nameFor_(sid) { return sid === '00001' ? '先生' : nicknameForId(sid); }
async function myHome_(id) {
  const r = await sql().query("SELECT * FROM my_home WHERE student_id = $1 AND tenure <> 'out'", [id]);
  return r[0] || null;
}
// 家賃の引き落とし(その月にまだ払っていなければ)。払えなければ退去。結果：null(何もなし)・{paid}・{evicted}
async function chargeRent_(id, row) {
  const m = monthKey_();
  const c = await sql().query("UPDATE my_home SET rent_paid_month = $1 WHERE student_id = $2 AND tenure = 'rent' AND (rent_paid_month IS NULL OR rent_paid_month < $1) RETURNING price, town_key", [m, id]);
  if (!c.length) return null;
  const rent = rentOf_(c[0].price), t = MYHOME_TOWN_BY_KEY[c[0].town_key];
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [rent, id]);
  if (!up.length) {
    await sql().query("UPDATE my_home SET tenure = 'out', furniture = '[]'::jsonb, decor = '[]'::jsonb WHERE student_id = $1 AND tenure = 'rent'", [id]);
    return { evicted: true, rent };
  }
  try { await logShopPurchase_(id, row || await findStudent(id), '🔑家賃 ' + (t ? t.pref + t.city : '') + '（' + m + '）', rent); } catch (e) { }
  return { paid: rent, month: m, points: Number(up[0].points) || 0 };
}
// cron-daily から毎日呼ぶ(その月にまだ払っていない人だけ引き落とすので、毎月1日に1回だけ取られる)
async function chargeAllRent_() {
  await ensureTable_();
  const m = monthKey_();
  const rows = await sql().query("SELECT student_id FROM my_home WHERE tenure = 'rent' AND (rent_paid_month IS NULL OR rent_paid_month < $1)", [m]);
  let paid = 0, evicted = 0;
  for (const r of rows) { const x = await chargeRent_(r.student_id); if (x && x.paid) paid++; if (x && x.evicted) evicted++; }
  return { ok: true, month: m, targets: rows.length, paid, evicted };
}

async function handleMyhomeStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  let rentCharge = null;
  try { rentCharge = await chargeRent_(id, row); } catch (eR) { }
  const counts = await sql().query("SELECT town_key, count(*)::int AS n FROM my_home WHERE tenure <> 'out' GROUP BY town_key", []);
  const vcounts = await sql().query('SELECT villa_key, count(*)::int AS n FROM my_home WHERE villa_key IS NOT NULL GROUP BY villa_key', []);
  const vcnt = {};
  vcounts.forEach((c) => { vcnt[c.villa_key] = c.n; });
  const cnt = {};
  counts.forEach((c) => { cnt[c.town_key] = c.n; });
  const today = dateKeyTokyo(new Date());
  let mine = await myHome_(id);
  // 名物：住んでいる町に3人以上いたら、その県の名物がもらえる(一度もらったらずっと持っている)
  if (mine && (cnt[mine.town_key] || 0) >= MEIBUTSU_MIN_) {
    const pn = prefNo_(mine.town_key);
    if (arr_(mine.meibutsu).map(Number).indexOf(pn) === -1) {
      const u = await sql().query(`UPDATE my_home SET meibutsu = meibutsu || to_jsonb($1::int) WHERE student_id = $2 AND NOT (meibutsu @> to_jsonb($1::int)) RETURNING *`, [pn, id]);
      if (u.length) mine = u[0];
    }
  }
  let greet = { sentTo: null, received: [] };
  if (mine) {
    const g1 = await sql().query('SELECT to_id FROM my_home_greet WHERE day = $1 AND from_id = $2', [today, id]);
    const g2 = await sql().query('SELECT from_id FROM my_home_greet WHERE day = $1 AND to_id = $2 ORDER BY ts', [today, id]);
    greet = { sentTo: g1.length ? nameFor_(g1[0].to_id) : null, received: g2.map((x) => nameFor_(x.from_id)) };
  }
  return {
    ok: true, open: openFor_(id), minLevel: MYHOME_MIN_LEVEL_, level: Number(row.level) || 0, points: Number(row.points) || 0,
    home: homeOut_(mine, today), name: nameFor_(id), rentCharge, evicted: !mine && (await sql().query("SELECT 1 FROM my_home WHERE student_id = $1 AND tenure = 'out' AND rent_paid_month IS DISTINCT FROM 'cancel'", [id])).length > 0,
    rentCancelled: !mine && (await sql().query("SELECT 1 FROM my_home WHERE student_id = $1 AND tenure = 'out' AND rent_paid_month = 'cancel'", [id])).length > 0, greet, tadaimaHp: TADAIMA_HP_, moveFee: MOVE_FEE_, greetMp: GREET_MP_, meibutsuMin: MEIBUTSU_MIN_,
    meibutsuList: MYHOME_MEIBUTSU, furnitureList: MYHOME_FURNITURE,
    rentOpen: rentOpenFor_(id), rentStart: RENT_START_, rentDiv: RENT_DIV_, rentFull: RENT_FULL_,
    driveCars: await require('./drive').ownedCars(id).catch(() => []),
    villaMinLevel: VILLA_MIN_LEVEL_, worldDone: worldDone_(row) || id === '00001', worldLap: Number(row.worldLap) || 1,
    villas: MYHOME_VILLAS.map((v) => Object.assign({}, v, { residents: vcnt[v.key] || 0 })),
    towns: MYHOME_TOWNS.map((t) => ({ key: t.key, pref: t.pref, city: t.city, kind: t.kind, mp: t.mp, residents: cnt[t.key] || 0 })),
    decorMax: MYHOME_DECOR_MAX_,
  };
}

async function handleMyhomeBuy(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!openFor_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (id !== '00001' && !body.rent && (Number(row.level) || 0) < MYHOME_MIN_LEVEL_) return { ok: false, error: 'level', minLevel: MYHOME_MIN_LEVEL_ }; // 賃貸はレベル関係なし(2026-12-30)
  const town = MYHOME_TOWN_BY_KEY[String(body.key || '')];
  if (!town) return { ok: false, error: 'bad_town' };
  const type = String(body.type || '');
  if (typesFor_(town.kind).indexOf(type) === -1) return { ok: false, error: 'bad_type' };
  // 2026-12-27 先生の指示：賃貸はまだ出さない(今は先生00001だけ)。出すときは RENT_OPEN_ を true に(app.js の MH_RENT_OPEN_ も)
  if (body.rent && !rentOpenFor_(id)) return { ok: false, error: 'rent_closed', rentStart: RENT_START_ };
  if (body.rent) { // 住んでいる人(自分以外)が5人以上の町は借りられない
    const nr = await sql().query("SELECT count(*)::int AS n FROM my_home WHERE town_key = $1 AND tenure <> 'out' AND student_id <> $2", [town.key, id]);
    if ((nr[0] && nr[0].n || 0) >= RENT_FULL_) return { ok: false, error: 'rent_full', rentFull: RENT_FULL_ };
  }
  const tenure = body.rent ? 'rent' : 'own';
  const cur = await myHome_(id);
  if (cur && cur.town_key === town.key && cur.home_type === type && (cur.tenure || 'own') === tenure) return { ok: false, error: 'same_home' };
  const sell = cur && cur.tenure !== 'rent' ? Math.floor((Number(cur.price) || 0) / 2) : 0; // 賃貸は売れない
  const cost = tenure === 'rent' ? rentOf_(town.mp) : town.mp; // 賃貸は住み始めに家賃(1/5)
  const moveFee = cur ? MOVE_FEE_ : 0;
  const net = cost - sell + moveFee; // 今の家を半額で売って、新しい家を買う(マイナスならMPがふえる)＋引っ越し代100MP
  const out = cur ? null : (await sql().query("SELECT 1 FROM my_home WHERE student_id = $1 AND tenure = 'out'", [id]))[0];
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [net, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points', need: net, points: Number(row.points) || 0 };
  // 前の家の記録が同時に変わっていたら(2台で同時に押したなど)、払ったMPを戻す
  const upd = cur
    ? await sql().query(`UPDATE my_home SET town_key = $1, home_type = $2, price = $3, bought_at = now(), tenure = $7, rent_paid_month = $8,
        addr_no = CASE WHEN town_key = $1 THEN addr_no ELSE (SELECT COALESCE(MAX(addr_no), 0) + 1 FROM my_home WHERE town_key = $1) END
        WHERE student_id = $4 AND town_key = $5 AND home_type = $6 AND tenure = $9 RETURNING *`,
      [town.key, type, town.mp, id, cur.town_key, cur.home_type, tenure, tenure === 'rent' ? monthKey_() : null, cur.tenure || 'own'])
    : out ? await sql().query(`UPDATE my_home SET town_key = $1, home_type = $2, price = $3, bought_at = now(), tenure = $5, rent_paid_month = $6,
        addr_no = (SELECT COALESCE(MAX(addr_no), 0) + 1 FROM my_home WHERE town_key = $1)
        WHERE student_id = $4 AND tenure = 'out' RETURNING *`,
      [town.key, type, town.mp, id, tenure, tenure === 'rent' ? monthKey_() : null])
    : await sql().query(`INSERT INTO my_home (student_id, town_key, home_type, price, addr_no, tenure, rent_paid_month)
        VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(addr_no), 0) + 1 FROM my_home WHERE town_key = $2), $5, $6) ON CONFLICT (student_id) DO NOTHING RETURNING *`,
      [id, town.key, type, town.mp, tenure, tenure === 'rent' ? monthKey_() : null]);
  if (!upd.length) {
    await sql().query('UPDATE students SET points = points + $1 WHERE id = $2', [net, id]);
    return { ok: false, error: 'busy' };
  }
  try { await logShopPurchase_(id, row, (tenure === 'rent' ? '🔑賃貸 ' : '🏠マイホーム ') + town.pref + town.city + 'の' + typeLabel_(type) + (tenure === 'rent' ? '（はじめの家賃）' : '') + (cur ? '（引っ越し' + (sell ? '・前の家を' + sell + 'MPで売却' : '') + '・引っ越し代' + moveFee + 'MP）' : ''), net); } catch (e) { }
  return { ok: true, home: homeOut_(upd[0], dateKeyTokyo(new Date())), name: nameFor_(id), sold: sell, moved: !!cur, moveFee, rent: tenure === 'rent', paid: cost, newTotalPoints: Number(up[0].points) || 0 };
}

async function handleMyhomeDecor(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!openFor_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const list = Array.isArray(body.decor) ? body.decor.map(String).filter((k) => DECOR_RE_.test(k)) : [];
  const uniq = Array.from(new Set(list)).slice(0, MYHOME_DECOR_MAX_);
  const r = await sql().query("UPDATE my_home SET decor = $1::jsonb WHERE student_id = $2 AND tenure <> 'out' RETURNING *", [JSON.stringify(uniq), id]);
  if (!r.length) return { ok: false, error: 'no_home' };
  return { ok: true, home: homeOut_(r[0], dateKeyTokyo(new Date())) };
}

// その町に住んでいる人(ニックネームと家の種類だけ。部屋の中は見せない)
async function handleMyhomeTown(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const vk = MYHOME_VILLA_BY_KEY[String(body.key || '')];
  if (vk) {
    const rv = await sql().query("SELECT student_id FROM my_home WHERE villa_key = $1 ORDER BY villa_bought_at", [vk.key]);
    return { ok: true, villa: true, key: vk.key, pref: vk.flag + ' ' + vk.country, city: '・' + vk.place, iLive: false, greetedToday: true,
      residents: rv.map((x, i) => ({ name: nameFor_(x.student_id), type: 'villa', addrNo: i + 1, me: x.student_id === id, greeted: false })) };
  }
  const town = MYHOME_TOWN_BY_KEY[String(body.key || '')];
  if (!town) return { ok: false, error: 'bad_town' };
  const r = await sql().query("SELECT student_id, home_type, addr_no, tenure FROM my_home WHERE town_key = $1 AND tenure <> 'out' ORDER BY addr_no, bought_at", [town.key]);
  const today = dateKeyTokyo(new Date());
  const g = await sql().query('SELECT to_id FROM my_home_greet WHERE day = $1 AND from_id = $2', [today, id]);
  const iLive = r.some((x) => x.student_id === id);
  return {
    ok: true, key: town.key, pref: town.pref, city: town.city, iLive, greetedToday: g.length > 0,
    residents: r.map((x) => ({ name: nameFor_(x.student_id), type: x.home_type, rent: x.tenure === 'rent', addrNo: Number(x.addr_no) || 0, me: x.student_id === id, greeted: !!g.length && g[0].to_id === x.student_id })),
  };
}

// ④ただいまボーナス：1日1回、家に入るとHP+10(HPはアプリが足して同期する。ここでは1日1回かどうかだけ決める)
async function handleMyhomeTadaima(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!openFor_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const today = dateKeyTokyo(new Date());
  const r = await sql().query("UPDATE my_home SET tadaima_day = $1 WHERE student_id = $2 AND tenure <> 'out' AND tadaima_day IS DISTINCT FROM $1 RETURNING furniture", [today, id]);
  if (!r.length) { const h = await myHome_(id); return { ok: true, added: 0, reason: h ? 'already' : 'no_home' }; }
  const fu = arr_(r[0].furniture);
  const kotatsu = fu.indexOf('kotatsu') !== -1, bed = fu.indexOf('bed') !== -1;
  const kotatsuHp = kotatsu ? TADAIMA_KOTATSU_HP_ : 0, bedHp = bed ? TADAIMA_BED_HP_ : 0;
  return { ok: true, added: TADAIMA_HP_ + kotatsuHp + bedHp, kotatsu, kotatsuHp, bed, bedHp, day: today };
}

// ⑤家具ショップ
async function handleMyhomeFurniture(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!openFor_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const fu = MYHOME_FURNITURE_BY_ID[String(body.fid || '')];
  if (!fu) return { ok: false, error: 'bad_item' };
  const cur = await myHome_(id);
  if (!cur) return { ok: false, error: 'no_home' };
  // 🏝️ 別荘にも家具を置ける(リクエスト#61 2026-12-28 先生のOK)。別荘の家具では、ただいまボーナスは増えない。
  const villa = body.villa === true;
  if (villa && !cur.villa_key) return { ok: false, error: 'no_villa' };
  const col = villa ? 'villa_furniture' : 'furniture';
  if (arr_(cur[col]).indexOf(fu.id) !== -1) return { ok: false, error: 'owned' };
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [fu.mp, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points', need: fu.mp };
  const r = await sql().query(`UPDATE my_home SET ${col} = ${col} || to_jsonb($1::text) WHERE student_id = $2 AND NOT (${col} @> to_jsonb($1::text)) RETURNING *`, [fu.id, id]);
  if (!r.length) { await sql().query('UPDATE students SET points = points + $1 WHERE id = $2', [fu.mp, id]); return { ok: false, error: 'busy' }; }
  try { const row = await findStudent(id); await logShopPurchase_(id, row, (villa ? '🏝️別荘の家具 ' : '🏠家具 ') + fu.name, fu.mp); } catch (e) { }
  return { ok: true, home: homeOut_(r[0], dateKeyTokyo(new Date())), newTotalPoints: Number(up[0].points) || 0 };
}

// ⑥豪邸ランキング(ニックネーム・町・点数だけ。部屋の中は見せない)
async function handleMyhomeRanking(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const rows = await sql().query("SELECT student_id, town_key, home_type, price, decor, furniture, villa_price, tenure FROM my_home WHERE tenure <> 'out'", []);
  const list = rows.map((h) => ({ sid: h.student_id, score: score_(h), t: MYHOME_TOWN_BY_KEY[h.town_key], type: h.home_type }))
    .sort((a, b) => b.score - a.score);
  let myRank = 0, myScore = 0;
  list.forEach((x, i) => { if (x.sid === id) { myRank = i + 1; myScore = x.score; } });
  return {
    ok: true, total: list.length, myRank, myScore,
    top: list.slice(0, 20).map((x, i) => ({ rank: i + 1, name: nameFor_(x.sid), town: x.t ? x.t.pref + x.t.city : '', type: x.type, score: x.score, me: x.sid === id })),
  };
}

// ⑦ご近所あいさつ：同じ町の人に1日1回。送った人・受け取った人とも+1MP
async function handleMyhomeGreet(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!openFor_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const me = await myHome_(id);
  if (!me) return { ok: false, error: 'no_home' };
  const addrNo = Number(body.addrNo) || 0;
  const tg = await sql().query("SELECT student_id FROM my_home WHERE town_key = $1 AND addr_no = $2 AND tenure <> 'out'", [me.town_key, addrNo]);
  if (!tg.length) return { ok: false, error: 'bad_target' };
  const to = tg[0].student_id;
  if (to === id) return { ok: false, error: 'self' };
  const today = dateKeyTokyo(new Date());
  const ins = await sql().query('INSERT INTO my_home_greet (day, from_id, to_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING day', [today, id, to]);
  if (!ins.length) return { ok: false, error: 'already' };
  const up = await sql().query('UPDATE students SET points = points + $1 WHERE id = $2 RETURNING points', [GREET_MP_, id]);
  await sql().query('UPDATE students SET points = points + $1 WHERE id = $2', [GREET_MP_, to]);
  return { ok: true, added: GREET_MP_, to: nameFor_(to), newTotalPoints: up.length ? Number(up[0].points) || 0 : null };
}

// 🏝️ 別荘を買う(買いかえるときは今の別荘を半額で売る)
async function handleMyhomeVillaBuy(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!openFor_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (id !== '00001') {
    if (!worldDone_(row)) return { ok: false, error: 'world' };
    if ((Number(row.level) || 0) < VILLA_MIN_LEVEL_) return { ok: false, error: 'level', minLevel: VILLA_MIN_LEVEL_ };
  }
  const v = MYHOME_VILLA_BY_KEY[String(body.key || '')];
  if (!v) return { ok: false, error: 'bad_villa' };
  const cur = await myHome_(id);
  if (!cur) return { ok: false, error: 'no_home' }; // 日本に家がある人だけ
  if (cur.villa_key === v.key) return { ok: false, error: 'same_villa' };
  const sell = cur.villa_key ? Math.floor((Number(cur.villa_price) || 0) / 2) : 0;
  const net = v.mp - sell;
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [net, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points', need: net };
  const upd = await sql().query('UPDATE my_home SET villa_key = $1, villa_price = $2, villa_bought_at = now() WHERE student_id = $3 AND villa_key IS NOT DISTINCT FROM $4 RETURNING *', [v.key, v.mp, id, cur.villa_key || null]);
  if (!upd.length) { await sql().query('UPDATE students SET points = points + $1 WHERE id = $2', [net, id]); return { ok: false, error: 'busy' }; }
  try { await logShopPurchase_(id, row, '🏝️別荘 ' + v.country + '・' + v.place + (cur.villa_key ? '（買いかえ・前の別荘を' + sell + 'MPで売却）' : ''), net); } catch (e) { }
  return { ok: true, home: homeOut_(upd[0], dateKeyTokyo(new Date())), sold: sell, paid: v.mp, newTotalPoints: Number(up[0].points) || 0 };
}

// 🔑賃貸の解約(2026-12-30 先生の指示)：いつでも解約できる。解約したら家なし(ほかの家に引っ越さなくてよい)。
// MPはもどらない。2026-12-30 先生の指示：賃貸で家がなくなったら(解約・退去)、家の家具と飾り物はなくなる(飾っていた武器・宝石など自体は持ったまま)。名物・別荘はのこる。rent_paid_month='cancel' で解約とわかる。
async function handleMyhomeRentCancel(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const r = await sql().query("UPDATE my_home SET tenure = 'out', rent_paid_month = 'cancel', furniture = '[]'::jsonb, decor = '[]'::jsonb WHERE student_id = $1 AND tenure = 'rent' RETURNING town_key", [id]);
  if (!r.length) return { ok: false, error: 'not_rent' };
  const t = MYHOME_TOWN_BY_KEY[r[0].town_key];
  try { await logShopPurchase_(id, await findStudent(id), '🔑賃貸を解約 ' + (t ? t.pref + t.city : ''), 0); } catch (e) { }
  return { ok: true };
}

module.exports = { handleMyhomeRentCancel, chargeAllRent_, handleMyhomeVillaBuy, handleMyhomeStatus, handleMyhomeBuy, handleMyhomeDecor, handleMyhomeTown, handleMyhomeTadaima, handleMyhomeFurniture, handleMyhomeRanking, handleMyhomeGreet };
