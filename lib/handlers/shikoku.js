const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

// 🙏四国88ヶ所めぐり(2026-12-26〜2027-01-07。先生00001はいつでも)。2026-12-13 先生の指示。
// ・自分の学年の算数(数学)と理科がランダムに出る。10問連続正解で次の札所へ(1番→88番)。
// ・88番のあとに最後のボス「アキラメソーダ」。30問連続正解で撃破すると「賢者の杖」。
// ・めぐれるのは1回だけ(ボスを倒したらおしまい)。参加は無料。
// ・まちがえると連続が0にもどる(HP-1はクライアントで)。
// ・札所に着いたときの+1MP・国をまわりきったときの宝箱は、ここが返す arrived / provinceDone を見てクライアントで入れる
//   (サーバーで1回しか進まないので、ごほうびが二重にならない)。
const SHIKOKU_START_ = '2026-12-26';
const SHIKOKU_END_ = '2027-01-07';
const PER_TEMPLE_ = 10;
const BOSS_STREAK_ = 30;
const STAFF_ITEM_ = 'kenjaStaff';
// 国の最後の札所(阿波23・土佐39・伊予65・讃岐88)
const PROVINCE_LAST_ = [23, 39, 65, 88];

function isOpen_(id) {
  if (id === '00001') return true;
  const today = dateKeyTokyo(new Date());
  return today >= SHIKOKU_START_ && today <= SHIKOKU_END_;
}

let tablesReady = null;
function ensureTables_() {
  if (!tablesReady) {
    tablesReady = sql().query(`CREATE TABLE IF NOT EXISTS shikoku_progress (
      student_id TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0,
      boss_streak INTEGER NOT NULL DEFAULT 0, boss_best INTEGER NOT NULL DEFAULT 0, boss_defeated_at TIMESTAMPTZ,
      correct_total INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`, [])
      .catch((e) => { tablesReady = null; throw e; });
  }
  return tablesReady;
}

async function getProgress_(id) {
  await sql().query('INSERT INTO shikoku_progress (student_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  const r = (await sql().query('SELECT n, streak, boss_streak, boss_best, boss_defeated_at, correct_total, seq FROM shikoku_progress WHERE student_id = $1', [id]))[0];
  return {
    n: Number(r.n) || 0, streak: Number(r.streak) || 0, bossStreak: Number(r.boss_streak) || 0, bossBest: Number(r.boss_best) || 0,
    bossDefeated: !!r.boss_defeated_at, correctTotal: Number(r.correct_total) || 0, seq: Number(r.seq) || 0,
  };
}
function view_(p) {
  return { n: p.n, streak: p.streak, bossStreak: p.bossStreak, bossBest: p.bossBest, bossDefeated: p.bossDefeated, perTemple: PER_TEMPLE_, bossNeed: BOSS_STREAK_ };
}

async function handleShikokuStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTables_();
  const p = await getProgress_(id);
  return Object.assign({ ok: true, open: isOpen_(id), start: SHIKOKU_START_, end: SHIKOKU_END_ }, view_(p));
}

// 1問答えるたびに呼ぶ。{ id, correct }
async function handleShikokuAnswer(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!isOpen_(id)) return { ok: false, error: 'closed' };
  await ensureTables_();
  const correct = !!body.correct;
  for (let attempt = 0; attempt < 4; attempt++) {
    const p = await getProgress_(id);
    if (p.bossDefeated) return Object.assign({ ok: true, done: true }, view_(p));
    let arrived = 0, provinceDone = -1, bossDefeated = false;
    if (p.n < 88) {
      if (correct) {
        p.streak++;
        if (p.streak >= PER_TEMPLE_) { p.n++; p.streak = 0; arrived = p.n; provinceDone = PROVINCE_LAST_.indexOf(p.n); }
      } else p.streak = 0;
    } else {
      if (correct) {
        p.bossStreak++;
        if (p.bossStreak > p.bossBest) p.bossBest = p.bossStreak;
        if (p.bossStreak >= BOSS_STREAK_) bossDefeated = true;
      } else p.bossStreak = 0;
    }
    const upd = await sql().query(
      `UPDATE shikoku_progress SET n = $2, streak = $3, boss_streak = $4, boss_best = $5, correct_total = correct_total + $6,
         boss_defeated_at = CASE WHEN $7 THEN now() ELSE boss_defeated_at END, seq = seq + 1, updated_at = now()
       WHERE student_id = $1 AND seq = $8 RETURNING seq`,
      [id, p.n, p.streak, p.bossStreak, p.bossBest, correct ? 1 : 0, bossDefeated, p.seq]);
    if (!upd.length) continue; // ほかの端末と同時に答えた：読み直してやり直す
    // 2026-12-21：四国でもレベルが上がる(経験値は端末で足す)。正解を logged_correct_count に数えて、同期の経験値の上限で戻されないようにする。
    if (correct) await sql().query('UPDATE students SET logged_correct_count = COALESCE(logged_correct_count, 0) + 1 WHERE id = $1', [id]);
    if (bossDefeated) {
      p.bossDefeated = true;
      // 賢者の杖をアイテムに入れる(クライアントでも入れるが、サーバーでも入れておく)
      const row = await findStudent(id);
      const items = Array.isArray(row && row.items) ? row.items.slice() : [];
      if (items.indexOf(STAFF_ITEM_) === -1) {
        items.push(STAFF_ITEM_);
        await sql().query('UPDATE students SET items = $2 WHERE id = $1', [id, JSON.stringify(items)]);
      }
    }
    return Object.assign({ ok: true, arrived, provinceDone, bossDefeatedNow: bossDefeated }, view_(p));
  }
  return { ok: false, error: 'busy' };
}

// 先生(00001)のテスト用：進み具合を変える { id:'00001', set: n } または { reset: true }
async function handleShikokuAdmin(body) {
  const id = String(body.id || '').trim();
  if (id !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTables_();
  await getProgress_(id);
  if (body.reset) {
    await sql().query('UPDATE shikoku_progress SET n = 0, streak = 0, boss_streak = 0, boss_best = 0, boss_defeated_at = NULL, seq = seq + 1 WHERE student_id = $1', [id]);
  } else {
    const n = Math.max(0, Math.min(88, Math.floor(Number(body.set)) || 0));
    await sql().query('UPDATE shikoku_progress SET n = $2, streak = 0, boss_streak = CASE WHEN $3 THEN $4 ELSE 0 END, seq = seq + 1 WHERE student_id = $1', [id, n, !!body.bossNear, BOSS_STREAK_ - 1]);
  }
  return handleShikokuStatus({ id });
}

module.exports = { handleShikokuStatus, handleShikokuAnswer, handleShikokuAdmin };
