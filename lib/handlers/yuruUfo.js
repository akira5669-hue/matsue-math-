const { sql } = require('../db');
const { dateKeyTokyo } = require('../util');
const { SPELLBOOK_ELEMENTS } = require('./shop');
const { MATH_CATEGORY_IDS, SCIENCE_CATEGORY_IDS } = require('../categoryIds');

// 🕹️ アームユルユルUFOキャッチャー(2026-12-04 先生の指示)。だれでも1日1回無料(先生00001は何回でも)。
// 床に落ちているアイテムを1つえらんでアームを落とす。キャッチできるか・穴まで運べるかはサーバーで決める。
//  ふつうのアーム(ユルユル)：無料。キャッチ 9/10、穴まで運べる 1/5
//  強力アーム              ：HP20。キャッチ 10/10、穴まで 1/2
//  超絶バリカタアーム      ：HP100。キャッチ 10/10、穴まで 9/10
// ごほうびは軽めのものだけ(先生の指示)：おにぎり・ステーキ・銅/銀の宝箱・銅/銀の鍵・10MP。
// MPはここで足す(1日の上限とは別)。ほかのアイテムは端末で足して、いつもの同期で保存する(USAのごほうびガチャと同じ)。
const ARMS_ = {
  normal: { hp: 0, catchP: 0.9, carryP: 0.2 },
  strong: { hp: 20, catchP: 1, carryP: 0.5 },
  hard: { hp: 100, catchP: 1, carryP: 0.9 },
};
// 魔法の書も入れる(2026-12-04 先生の指示。どの書かはここでランダムに決める。超高速UFOキャッチャーと同じ)
const PRIZES_ = ['onigiri', 'steak', 'chestBronze', 'chestSilver', 'keyBronze', 'keySilver', 'mp10', 'spellbook'];
// 生徒が遊べるのは12月10日〜13日だけ(先生の指示)。先生00001はいつでも
const YURU_START_ = '2026-12-10', YURU_END_ = '2026-12-13';
function freeOpen_(today) { return today >= YURU_START_ && today <= YURU_END_; }
// 🥋 2027-01-08〜01-20だけ：算数・数学の単元を1つ黒帯にするごとに1回できる(リクエスト#17、2026-12-16 先生の指示)。
// 黒帯は学習記録と同じ「累計100問以上・正答率80%以上」を records で数える(端末の値は使わない)。
// 1月8日0時(日本時間)より前から黒帯だった単元は数えない。使った回数は yuru_ufo.bb_used。
const BB_FROM_ = '2027-01-08', BB_TO_ = '2027-01-20';
const BB_FROM_TS_ = '2027-01-07T15:00:00Z'; // 2027-01-08 0:00 JST
const BB_MIN_TOTAL_ = 100, BB_MIN_ACC_ = 0.8;
function bbOpen_(today) { return today >= BB_FROM_ && today <= BB_TO_; }
function open_(id, today) { return id === '00001' || freeOpen_(today) || bbOpen_(today); }
const SCIENCE_SET_ = new Set(SCIENCE_CATEGORY_IDS);
// 算数・数学の単元：サーバーの一覧＋端末が送ってきた一覧(新しく足した単元のため。理科の単元は入れない)
function mathIds_(body) {
  const ids = new Set(MATH_CATEGORY_IDS);
  (Array.isArray(body.mathIds) ? body.mathIds : []).slice(0, 500).forEach((x) => {
    const k = String(x || '');
    if (/^[A-Za-z0-9_]{1,60}$/.test(k) && !SCIENCE_SET_.has(k)) ids.add(k);
  });
  return Array.from(ids).filter((k) => !/^rt3[A-Z]/.test(k)); // 🏆ランキング対策は黒帯の数に入れない
}
// 1/8からあとに黒帯になった算数・数学の単元の数
async function bbEarned_(id, body) {
  const r = await sql().query(
    `SELECT category,
       COUNT(*)::int AS total, SUM(CASE WHEN correct THEN 1 ELSE 0 END)::int AS ok,
       SUM(CASE WHEN ts < $3 THEN 1 ELSE 0 END)::int AS total0, SUM(CASE WHEN ts < $3 AND correct THEN 1 ELSE 0 END)::int AS ok0
     FROM records WHERE student_id = $1 AND category = ANY($2::text[]) GROUP BY category`,
    [id, mathIds_(body), BB_FROM_TS_]);
  const black = (t, o) => t >= BB_MIN_TOTAL_ && o / t >= BB_MIN_ACC_;
  return r.filter((x) => black(Number(x.total) || 0, Number(x.ok) || 0) && !black(Number(x.total0) || 0, Number(x.ok0) || 0)).length;
}
async function bbUsed_(id) {
  const r = await sql().query('SELECT bb_used FROM yuru_ufo WHERE student_id = $1', [id]);
  return r.length ? Number(r[0].bb_used) || 0 : 0;
}
const MP_PRIZE_ = 10;

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query('CREATE TABLE IF NOT EXISTS yuru_ufo (student_id TEXT PRIMARY KEY, day TEXT NOT NULL, last JSONB)', [])
      .then(() => sql().query('ALTER TABLE yuru_ufo ADD COLUMN IF NOT EXISTS bb_used INTEGER NOT NULL DEFAULT 0', []))
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function handleYuruUfoStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const today = dateKeyTokyo(new Date());
  const r = await sql().query('SELECT day, last FROM yuru_ufo WHERE student_id = $1', [id]);
  const played = !!(r.length && r[0].day === today);
  // 🙏四国88ヶ所の阿波をまわりきったごほうびの1回(2026-12-21)。ほかの回数より先に使う
  const skLeft = id === '00001' ? 0 : ((await require('./shikoku').bonusLeft(id)).yuru || 0);
  if (skLeft > 0) return { ok: true, open: true, mode: 'shikoku', playsLeft: skLeft, last: null, prizes: PRIZES_ };
  if (!open_(id, today)) return { ok: true, open: false, playsLeft: 0, start: YURU_START_, end: YURU_END_, bbFrom: BB_FROM_, bbTo: BB_TO_ };
  if (id !== '00001' && !freeOpen_(today)) {
    const earned = await bbEarned_(id, body), used = await bbUsed_(id);
    return { ok: true, open: true, mode: 'bb', playsLeft: Math.max(0, earned - used), bbEarned: earned, bbUsed: used, last: r.length ? r[0].last : null, prizes: PRIZES_ };
  }
  return { ok: true, open: true, mode: 'free', playsLeft: id === '00001' ? 99 : (played ? 0 : 1), last: played ? r[0].last : null, prizes: PRIZES_ };
}

async function handleYuruUfoPlay(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const arm = ARMS_[body.arm] ? String(body.arm) : 'normal';
  const prize = PRIZES_.includes(body.prize) ? String(body.prize) : null;
  if (!prize) return { ok: false, error: 'bad_prize' };
  await ensureTable_();
  const skMode = id !== '00001' && ((await require('./shikoku').bonusLeft(id)).yuru || 0) > 0;
  if (!skMode && !open_(id, dateKeyTokyo(new Date()))) return { ok: false, error: 'closed' };
  const st = await sql().query('SELECT hp FROM students WHERE id = $1', [id]);
  if (!st.length) return { ok: false, error: 'not_found' };
  const A = ARMS_[arm];
  if (A.hp > 0 && !((Number(st[0].hp) || 0) > A.hp)) return { ok: false, error: 'insufficient_hp' };
  const today = dateKeyTokyo(new Date());
  const bbMode = !skMode && id !== '00001' && !freeOpen_(today);
  let bbLeft = 0;
  if (skMode) {
    if (!(await require('./shikoku').takeBonus(id, 'yuru'))) return { ok: false, error: 'no_play' };
  } else if (bbMode) {
    // 黒帯の回数を1つ使う(同時に押しても、もらった回数より多く使えないように1つの文で)
    const earned = await bbEarned_(id, body);
    await sql().query("INSERT INTO yuru_ufo (student_id, day) VALUES ($1, '') ON CONFLICT (student_id) DO NOTHING", [id]);
    const took = await sql().query('UPDATE yuru_ufo SET bb_used = bb_used + 1, last = NULL WHERE student_id = $1 AND bb_used < $2 RETURNING bb_used', [id, earned]);
    if (!took.length) return { ok: false, error: 'no_play' };
    bbLeft = Math.max(0, earned - Number(took[0].bb_used));
  } else if (id !== '00001') {
    // 1日1回：今日まだなら今日の分を取る(先生は何回でも)
    const took = await sql().query(
      'INSERT INTO yuru_ufo (student_id, day) VALUES ($1, $2) ON CONFLICT (student_id) DO UPDATE SET day = EXCLUDED.day, last = NULL WHERE yuru_ufo.day <> EXCLUDED.day RETURNING student_id',
      [id, today]);
    if (!took.length) return { ok: false, error: 'no_play' };
  }
  let hp = null;
  if (A.hp > 0) {
    const h = await sql().query('UPDATE students SET hp = hp - $1 WHERE id = $2 AND hp > $1 RETURNING hp', [A.hp, id]);
    if (!h.length) {
      if (skMode) await require('./shikoku').refundBonus(id, 'yuru');
      else if (bbMode) await sql().query('UPDATE yuru_ufo SET bb_used = GREATEST(0, bb_used - 1) WHERE student_id = $1', [id]);
      else if (id !== '00001') await sql().query("UPDATE yuru_ufo SET day = '' WHERE student_id = $1", [id]);
      return { ok: false, error: 'insufficient_hp' };
    }
    hp = Number(h[0].hp) || 0;
  }
  const caught = Math.random() < A.catchP;
  const got = caught && Math.random() < A.carryP;
  let points = null;
  if (got && prize === 'mp10') {
    const p = await sql().query('UPDATE students SET points = points + $1 WHERE id = $2 RETURNING points', [MP_PRIZE_, id]);
    points = p.length ? Number(p[0].points) : null;
  }
  const book = got && prize === 'spellbook' ? SPELLBOOK_ELEMENTS[Math.floor(Math.random() * SPELLBOOK_ELEMENTS.length)] : null;
  const last = { arm, prize, caught, got, book };
  if (id !== '00001') await sql().query('UPDATE yuru_ufo SET last = $2::jsonb WHERE student_id = $1', [id, JSON.stringify(last)]);
  return { ok: true, arm, prize, caught, got, book, hp, points, mp: got && prize === 'mp10' ? MP_PRIZE_ : 0, playsLeft: id === '00001' ? 99 : bbMode ? bbLeft : 0 };
}

module.exports = { handleYuruUfoStatus, handleYuruUfoPlay, YURU_ARMS: ARMS_, YURU_START_, YURU_END_, BB_FROM_, BB_TO_ };
