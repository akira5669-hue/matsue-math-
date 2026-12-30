// ⚗️ 化学反応式(メニューの項目。2026-12-31 先生の指示)：HPは増えも減りもしない。5問連続正解で1MP、1日3MPまで(サーバーで数える)。
// 連続正解はクライアントで数え、5問連続になったときに chemEqReward を呼ぶ。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

const CHEM_EQ_DAY_MAX_ = 3;
let ready_ = null;
function ensure_() {
  if (!ready_) ready_ = sql().query('CREATE TABLE IF NOT EXISTS chem_eq_day (student_id TEXT NOT NULL, day TEXT NOT NULL, mp INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (student_id, day))', []).catch((e) => { ready_ = null; throw e; });
  return ready_;
}
async function todayMp_(id, day) {
  const r = await sql().query('SELECT mp FROM chem_eq_day WHERE student_id = $1 AND day = $2', [id, day]);
  return r.length ? Number(r[0].mp) || 0 : 0;
}
async function handleChemEqStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensure_();
  return { ok: true, todayMp: await todayMp_(id, dateKeyTokyo(new Date())), max: CHEM_EQ_DAY_MAX_ };
}
async function handleChemEqReward(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensure_();
  if (!(await findStudent(id))) return { ok: false, error: 'not_found' };
  const day = dateKeyTokyo(new Date());
  const r = await sql().query(`INSERT INTO chem_eq_day (student_id, day, mp) VALUES ($1, $2, 1)
    ON CONFLICT (student_id, day) DO UPDATE SET mp = chem_eq_day.mp + 1 WHERE chem_eq_day.mp < $3 RETURNING mp`, [id, day, CHEM_EQ_DAY_MAX_]);
  if (!r.length) return { ok: true, granted: 0, todayMp: CHEM_EQ_DAY_MAX_, max: CHEM_EQ_DAY_MAX_ };
  const p = await sql().query('UPDATE students SET points = points + 1 WHERE id = $1 RETURNING points', [id]);
  return { ok: true, granted: 1, todayMp: Number(r[0].mp), max: CHEM_EQ_DAY_MAX_, points: p.length ? Number(p[0].points) : undefined };
}
module.exports = { handleChemEqStatus, handleChemEqReward };
