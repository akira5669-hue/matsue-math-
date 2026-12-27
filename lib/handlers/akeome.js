// 🐑 あけおメェー(2026-12-27 先生の指示)
// 2027-01-01〜01-11 の朝5:00〜9:00だけ出る期間限定レアキャラ。1日1回まで(出たらその日はもう出ない)。
// 問題は1問だけ(過去にまちがえた問題から)。制限時間内に正解すると +30MP(1日の上限とは別)・HP+20。
// まちがえたり時間切れになったりすると逃げる(ペナルティなし)。レアキャラ図鑑には載らない。
// 時間(5〜9時)と1日1回はサーバーの時計で確かめる。先生(00001)はためしにいつでも出せる。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

const AK_START_ = '2027-01-01', AK_END_ = '2027-01-11';
const AK_OPEN_MIN_ = 5 * 60, AK_CLOSE_MIN_ = 9 * 60;
const AK_MP_ = 30;
const AK_MAX_SEC_ = 120 + 15; // いちばん長い制限時間(2分)＋通信のゆとり

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS akeome (
        day TEXT NOT NULL, student_id TEXT NOT NULL, appeared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        result TEXT, mp INTEGER NOT NULL DEFAULT 0, done_at TIMESTAMPTZ,
        PRIMARY KEY (day, student_id))`, []).catch((e) => { ready = null; throw e; });
  }
  return ready;
}
function tokyoMinutes_() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
function windowOpen_(id) {
  if (id === '00001') return true;
  const day = dateKeyTokyo(new Date());
  if (day < AK_START_ || day > AK_END_) return false;
  const m = tokyoMinutes_();
  return m >= AK_OPEN_MIN_ && m < AK_CLOSE_MIN_;
}

async function handleAkeomeAppear(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!windowOpen_(id)) return { ok: true, appear: false, reason: 'closed' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  await ensureTable_();
  const day = dateKeyTokyo(new Date());
  if (id === '00001') await sql().query('DELETE FROM akeome WHERE day = $1 AND student_id = $2', [day, id]);
  const ins = await sql().query('INSERT INTO akeome (day, student_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING day', [day, id]);
  if (!ins.length) return { ok: true, appear: false, reason: 'already' };
  return { ok: true, appear: true, day };
}

async function handleAkeomeResult(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const day = String(body.day || dateKeyTokyo(new Date()));
  const correct = body.correct === true;
  const r = await sql().query(
    `UPDATE akeome SET result = $3, done_at = now(), mp = $4
      WHERE day = $1 AND student_id = $2 AND result IS NULL
        AND ($3 <> 'win' OR now() - appeared_at <= make_interval(secs => $5))
      RETURNING result`,
    [day, id, correct ? 'win' : 'lose', correct ? AK_MP_ : 0, AK_MAX_SEC_]);
  if (!r.length) {
    if (correct) await sql().query("UPDATE akeome SET result = 'late', done_at = now() WHERE day = $1 AND student_id = $2 AND result IS NULL", [day, id]);
    return { ok: true, added: 0, reason: 'none' };
  }
  if (!correct) return { ok: true, added: 0 };
  const up = await sql().query('UPDATE students SET points = points + $2 WHERE id = $1 RETURNING points', [id, AK_MP_]);
  return { ok: true, added: AK_MP_, newTotalPoints: up.length ? Number(up[0].points) : null };
}

module.exports = { handleAkeomeAppear, handleAkeomeResult };
