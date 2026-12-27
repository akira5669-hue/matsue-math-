// 🎓 高校入試の単元のMP(2026-12-28 先生の指示)
// 正解：1問につき+1MP(1日のMPの上限とは別)。1日10MPまで。
// 不正解：MPが5減る(HPの5減はアプリ側)。MPは0より下にはならない。
// MPはサーバーで足し引きする(同期は「大きいほう」を使うので、アプリでへらすだけでは反映されないため)。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

const EXAM_MP_PER_ = 1, EXAM_MP_DAY_MAX_ = 10, EXAM_WRONG_MP_ = 5;

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS exam_reward (
        day TEXT NOT NULL, student_id TEXT NOT NULL, mp INTEGER NOT NULL DEFAULT 0, lost INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, student_id))`, []).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function handleExamReward(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const day = dateKeyTokyo(new Date());
  const correct = body.correct === true;
  await sql().query('INSERT INTO exam_reward (day, student_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [day, id]);
  if (correct) {
    const up = await sql().query('UPDATE exam_reward SET mp = mp + $3 WHERE day = $1 AND student_id = $2 AND mp + $3 <= $4 RETURNING mp', [day, id, EXAM_MP_PER_, EXAM_MP_DAY_MAX_]);
    if (!up.length) {
      const p = await sql().query('SELECT points FROM students WHERE id = $1', [id]);
      return { ok: true, added: 0, today: EXAM_MP_DAY_MAX_, max: EXAM_MP_DAY_MAX_, newTotalPoints: p.length ? Number(p[0].points) : null };
    }
    const p = await sql().query('UPDATE students SET points = points + $2 WHERE id = $1 RETURNING points', [id, EXAM_MP_PER_]);
    return { ok: true, added: EXAM_MP_PER_, today: Number(up[0].mp), max: EXAM_MP_DAY_MAX_, newTotalPoints: Number(p[0].points) };
  }
  const p = await sql().query(
    `WITH o AS (SELECT points AS p0 FROM students WHERE id = $1)
     UPDATE students s SET points = GREATEST(0, s.points - $2) FROM o WHERE s.id = $1 RETURNING s.points, o.p0`, [id, EXAM_WRONG_MP_]);
  const lost = p.length ? Math.max(0, Number(p[0].p0) - Number(p[0].points)) : 0;
  await sql().query('UPDATE exam_reward SET lost = lost + $3 WHERE day = $1 AND student_id = $2', [day, id, lost]);
  return { ok: true, lost, newTotalPoints: p.length ? Number(p[0].points) : null };
}

module.exports = { handleExamReward, EXAM_MP_DAY_MAX_ };
