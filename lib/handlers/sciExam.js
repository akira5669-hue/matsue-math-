// 🎓 理科 高校入試問題(メニューの項目。2026-12-31 先生の指示。今は00001だけ。生徒に出すときは SCI_EXAM_OPEN_ を true に(app.js も))
// 基本300問・標準200問・応用100問。HPは増えも減りもしない。
// MP：基本は5問連続正解で1MP、標準は3問連続正解で1MP、応用は1問正解で1MP。1日あわせて5MPまで(サーバーで数える)。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

const SCI_EXAM_OPEN_ = false;
const SCI_EXAM_DAY_MAX_ = 5;
const LEVELS_ = ['kihon', 'hyojun', 'ouyou'];
let ready_ = null;
function ensure_() {
  if (!ready_) ready_ = sql().query('CREATE TABLE IF NOT EXISTS sci_exam_day (student_id TEXT NOT NULL, day TEXT NOT NULL, mp INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (student_id, day))', []).catch((e) => { ready_ = null; throw e; });
  return ready_;
}
function open_(id) { return SCI_EXAM_OPEN_ || id === '00001'; }
async function todayMp_(id, day) {
  const r = await sql().query('SELECT mp FROM sci_exam_day WHERE student_id = $1 AND day = $2', [id, day]);
  return r.length ? Number(r[0].mp) || 0 : 0;
}
async function handleSciExamStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensure_();
  return { ok: true, open: open_(id), todayMp: await todayMp_(id, dateKeyTokyo(new Date())), max: SCI_EXAM_DAY_MAX_ };
}
async function handleSciExamReward(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  if (LEVELS_.indexOf(String(body.level || '')) === -1) return { ok: false, error: 'bad_level' };
  await ensure_();
  if (!(await findStudent(id))) return { ok: false, error: 'not_found' };
  const day = dateKeyTokyo(new Date());
  const r = await sql().query(`INSERT INTO sci_exam_day (student_id, day, mp) VALUES ($1, $2, 1)
    ON CONFLICT (student_id, day) DO UPDATE SET mp = sci_exam_day.mp + 1 WHERE sci_exam_day.mp < $3 RETURNING mp`, [id, day, SCI_EXAM_DAY_MAX_]);
  if (!r.length) return { ok: true, granted: 0, todayMp: SCI_EXAM_DAY_MAX_, max: SCI_EXAM_DAY_MAX_ };
  const p = await sql().query('UPDATE students SET points = points + 1 WHERE id = $1 RETURNING points', [id]);
  return { ok: true, granted: 1, todayMp: Number(r[0].mp), max: SCI_EXAM_DAY_MAX_, points: p.length ? Number(p[0].points) : undefined };
}
module.exports = { handleSciExamStatus, handleSciExamReward };
