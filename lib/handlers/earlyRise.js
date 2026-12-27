// 🌅 早起きランキング(リクエスト#56、2026-12-27 先生の指示)
// その日いちばん早くアプリを開いた順。朝6:00からスタートで、6:00より前に開いてもカウントしない。
// 時刻はサーバーの時計(日本時間)で記録する(端末の時計を変えてもダメ)。1日1回、最初に開いた時刻だけ。お昼12:00以降は記録しない。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');
const { nicknameForId } = require('./ranking');

const ER_OPEN_MIN_ = 6 * 60;    // 6:00から
const ER_CLOSE_MIN_ = 12 * 60;  // 12:00まで記録

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS early_rise (
        day TEXT NOT NULL, student_id TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (day, student_id))`, []).catch((e) => { ready = null; throw e; });
  }
  return ready;
}
function tokyoMinutes_() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
function hms_(ts) {
  const d = new Date(new Date(ts).getTime() + 9 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCHours() + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
}

async function handleEarlyRiseHit(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const m = tokyoMinutes_();
  if (m < ER_OPEN_MIN_) return { ok: true, recorded: false, reason: 'before6' };
  if (m >= ER_CLOSE_MIN_) return { ok: true, recorded: false, reason: 'late' };
  if (id === '00001') return { ok: true, recorded: false, reason: 'admin' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  await ensureTable_();
  const day = dateKeyTokyo(new Date());
  const ins = await sql().query('INSERT INTO early_rise (day, student_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING ts', [day, id]);
  if (!ins.length) return { ok: true, recorded: false, reason: 'already', day };
  const rk = await sql().query('SELECT count(*)::int AS n FROM early_rise WHERE day = $1 AND ts <= $2', [day, ins[0].ts]);
  return { ok: true, recorded: true, day, time: hms_(ins[0].ts), rank: rk[0].n };
}

async function list_(day, id, limit) {
  const r = await sql().query('SELECT student_id, ts FROM early_rise WHERE day = $1 ORDER BY ts, student_id', [day]);
  let mine = null;
  const all = r.map((x, i) => { const o = { rank: i + 1, name: nicknameForId(x.student_id), time: hms_(x.ts), me: x.student_id === id }; if (o.me) mine = o; return o; });
  return { total: all.length, top: all.slice(0, limit), mine };
}

async function handleEarlyRiseRanking(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const today = dateKeyTokyo(new Date());
  const yest = dateKeyTokyo(new Date(Date.now() - 24 * 3600 * 1000));
  return { ok: true, day: today, today: await list_(today, id, 30), yesterday: await list_(yest, id, 3) };
}

module.exports = { handleEarlyRiseHit, handleEarlyRiseRanking };
