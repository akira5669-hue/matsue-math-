// 🔬理科のレアキャラ(塩酸君・NaOHさん・ガルファス)を、その日にたおしたかをサーバーで数える(2026-12-31 先生の指示)。
// 2027-01-02から「キャラごとに1日1回まで」。前は端末ごと(localStorage)だったので、別の端末だともう一度たおせた。
const { sql } = require('../db');
const { dateKeyTokyo } = require('../util');

const SCI_RARE_IDS_ = ['ensankun', 'naohsan', 'garufasu'];
let ready_ = null;
function ensureTable_() {
  if (!ready_) {
    ready_ = sql().query(`CREATE TABLE IF NOT EXISTS sci_rare_day (
      student_id TEXT NOT NULL, day TEXT NOT NULL, rare_id TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (student_id, day, rare_id))`, []).catch((e) => { ready_ = null; throw e; });
  }
  return ready_;
}
async function todayIds_(id, day) {
  const r = await sql().query('SELECT rare_id FROM sci_rare_day WHERE student_id = $1 AND day = $2', [id, day]);
  return r.map((x) => x.rare_id);
}
async function handleSciRareToday(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const day = dateKeyTokyo(new Date());
  return { ok: true, day, ids: await todayIds_(id, day) };
}
async function handleSciRareDefeat(body) {
  const id = String(body.id || '').trim();
  const rare = String(body.rare || '');
  if (!id) return { ok: false, error: 'missing_id' };
  if (SCI_RARE_IDS_.indexOf(rare) === -1) return { ok: false, error: 'bad_rare' };
  await ensureTable_();
  const day = dateKeyTokyo(new Date());
  const r = await sql().query('INSERT INTO sci_rare_day (student_id, day, rare_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING rare_id', [id, day, rare]);
  return { ok: true, day, first: r.length > 0, ids: await todayIds_(id, day) };
}
module.exports = { handleSciRareToday, handleSciRareDefeat };
