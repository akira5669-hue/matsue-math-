const { sql } = require('../db');
const { dateKeyTokyo } = require('../util');
const { SPELLBOOK_ELEMENTS } = require('./shop');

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
function open_(id, today) { return id === '00001' || (today >= YURU_START_ && today <= YURU_END_); }
const MP_PRIZE_ = 10;

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query('CREATE TABLE IF NOT EXISTS yuru_ufo (student_id TEXT PRIMARY KEY, day TEXT NOT NULL, last JSONB)', [])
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
  if (!open_(id, today)) return { ok: true, open: false, playsLeft: 0, start: YURU_START_, end: YURU_END_ };
  return { ok: true, open: true, playsLeft: id === '00001' ? 99 : (played ? 0 : 1), last: played ? r[0].last : null, prizes: PRIZES_ };
}

async function handleYuruUfoPlay(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const arm = ARMS_[body.arm] ? String(body.arm) : 'normal';
  const prize = PRIZES_.includes(body.prize) ? String(body.prize) : null;
  if (!prize) return { ok: false, error: 'bad_prize' };
  await ensureTable_();
  if (!open_(id, dateKeyTokyo(new Date()))) return { ok: false, error: 'closed' };
  const st = await sql().query('SELECT hp FROM students WHERE id = $1', [id]);
  if (!st.length) return { ok: false, error: 'not_found' };
  const A = ARMS_[arm];
  if (A.hp > 0 && !((Number(st[0].hp) || 0) > A.hp)) return { ok: false, error: 'insufficient_hp' };
  const today = dateKeyTokyo(new Date());
  // 1日1回：今日まだなら今日の分を取る(先生は何回でも)
  if (id !== '00001') {
    const took = await sql().query(
      'INSERT INTO yuru_ufo (student_id, day) VALUES ($1, $2) ON CONFLICT (student_id) DO UPDATE SET day = EXCLUDED.day, last = NULL WHERE yuru_ufo.day <> EXCLUDED.day RETURNING student_id',
      [id, today]);
    if (!took.length) return { ok: false, error: 'no_play' };
  }
  let hp = null;
  if (A.hp > 0) {
    const h = await sql().query('UPDATE students SET hp = hp - $1 WHERE id = $2 AND hp > $1 RETURNING hp', [A.hp, id]);
    if (!h.length) {
      if (id !== '00001') await sql().query("UPDATE yuru_ufo SET day = '' WHERE student_id = $1", [id]);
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
  return { ok: true, arm, prize, caught, got, book, hp, points, mp: got && prize === 'mp10' ? MP_PRIZE_ : 0, playsLeft: id === '00001' ? 99 : 0 };
}

module.exports = { handleYuruUfoStatus, handleYuruUfoPlay, YURU_ARMS: ARMS_, YURU_START_, YURU_END_ };
