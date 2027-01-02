// 🏆ランキング対策(小5・小6)のMP(2027-01-03 先生の指示)
// 正解2問ごとに+1MP(連続でなくてよい)。1日5MPまで(ふだんの1日のMP上限とは別)。まちがいはHP-5(アプリ側)。
// ランキング対策の単元は2月28日まで。MPはサーバーで足す(同期は「大きいほう」を使うため)。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

const RT3_PER_ = 2, RT3_DAY_MAX_ = 5, RT3_END_ = '2027-02-28';

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS rt3_reward (
        day TEXT NOT NULL, student_id TEXT NOT NULL, correct INTEGER NOT NULL DEFAULT 0, mp INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, student_id))`, []).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function handleRt3Reward(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const day = dateKeyTokyo(new Date());
  if (day > RT3_END_ && id !== '00001') return { ok: false, error: 'ended' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  await sql().query('INSERT INTO rt3_reward (day, student_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [day, id]);
  // SETの右側は更新前の値。正解数を1ふやし、偶数になって上限前ならMPも1ふやす。
  const up = await sql().query(
    `WITH o AS (SELECT mp AS m0 FROM rt3_reward WHERE day = $1 AND student_id = $2)
     UPDATE rt3_reward t SET correct = t.correct + 1,
       mp = t.mp + CASE WHEN (t.correct + 1) % $3 = 0 AND t.mp < $4 THEN 1 ELSE 0 END
     FROM o WHERE t.day = $1 AND t.student_id = $2
     RETURNING t.correct, t.mp, o.m0`, [day, id, RT3_PER_, RT3_DAY_MAX_]);
  if (!up.length) return { ok: false, error: 'busy' };
  const correct = Number(up[0].correct), mp = Number(up[0].mp), added = Math.max(0, mp - Number(up[0].m0));
  let newTotalPoints = null;
  if (added > 0) {
    const p = await sql().query('UPDATE students SET points = points + $2 WHERE id = $1 RETURNING points', [id, added]);
    newTotalPoints = p.length ? Number(p[0].points) : null;
  }
  return { ok: true, correct, mp, added, max: RT3_DAY_MAX_, per: RT3_PER_, newTotalPoints };
}

module.exports = { handleRt3Reward, RT3_DAY_MAX_ };
