// 🥋ことば道場(2026-12-31 先生の指示。今は先生00001だけ。生徒に出すときは DOJO_OPEN_ を true に(app.js の DOJO_OPEN_ も))
// ・中学受験によく出る ことわざ／慣用句／四字熟語／故事成語 の4つの単元(dojo-data.js)。問題はクライアントで作る。
// ・道場に入るのは毎月100MP(その月のうちは何問でも)。正解でHP+1、不正解でHP-1(HPはクライアント)。MPはふえない。
// ・級は算数・数学と同じ：正答率80%以上で 20問=3級 / 40問=2級 / 60問=1級 / 100問=🥋黒帯。一度とった級はなくならない。
// ・黒帯になると称号【〇〇師範】。4つ全部黒帯なら【ことば大師範】。(師範のMP・ガチャのごほうびは、これから先生が決める)
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');
const { logShopPurchase_ } = require('./shop');
const { DOJO_UNITS } = require('../../dojo-data.js');

const DOJO_OPEN_ = false;
const DOJO_FEE_MP_ = 100;
const RANK_AT_ = [20, 40, 60, 100];
const UNIT_IDS_ = DOJO_UNITS.map((u) => u.id);

function open_(id) { return DOJO_OPEN_ || id === '00001'; }
function month_() { return dateKeyTokyo(new Date()).slice(0, 7); }
function rankOf_(total, correct) {
  if (!(total > 0) || correct / total < 0.8) return 0;
  let r = 0;
  RANK_AT_.forEach((n, i) => { if (total >= n) r = i + 1; });
  return r;
}
let ready_ = null;
function ensure_() {
  if (!ready_) {
    ready_ = sql().query(`CREATE TABLE IF NOT EXISTS dojo_pass (student_id TEXT NOT NULL, month TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (student_id, month))`, [])
      .then(() => sql().query(`CREATE TABLE IF NOT EXISTS dojo_stats (student_id TEXT NOT NULL, unit TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0,
        rank INTEGER NOT NULL DEFAULT 0, black_at TIMESTAMPTZ, PRIMARY KEY (student_id, unit))`, []))
      .catch((e) => { ready_ = null; throw e; });
  }
  return ready_;
}
async function view_(id) {
  const rows = await sql().query('SELECT unit, total, correct, rank, black_at FROM dojo_stats WHERE student_id = $1', [id]);
  const by = {};
  rows.forEach((r) => { by[r.unit] = r; });
  const units = DOJO_UNITS.map((u) => { const r = by[u.id] || {}; return { id: u.id, total: Number(r.total) || 0, correct: Number(r.correct) || 0, rank: Number(r.rank) || 0, black: !!r.black_at }; });
  const pass = (await sql().query('SELECT 1 FROM dojo_pass WHERE student_id = $1 AND month = $2', [id, month_()])).length > 0;
  return { units, pass, month: month_(), fee: DOJO_FEE_MP_, rankAt: RANK_AT_, titles: titlesOf_(units) };
}
function titlesOf_(units) {
  const black = units.filter((u) => u.black);
  if (black.length === DOJO_UNITS.length) return ['ことば大師範'];
  return DOJO_UNITS.filter((u) => black.some((b) => b.id === u.id)).map((u) => u.title);
}
async function handleDojoStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensure_();
  return Object.assign({ ok: true, open: open_(id) }, await view_(id));
}
// その月の入門料(100MP)をはらう
async function handleDojoEnter(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  await ensure_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const m = month_();
  if ((await sql().query('SELECT 1 FROM dojo_pass WHERE student_id = $1 AND month = $2', [id, m])).length) return Object.assign({ ok: true, paid: 0, points: Number(row.points) || 0 }, await view_(id));
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [DOJO_FEE_MP_, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points', need: DOJO_FEE_MP_ };
  const ins = await sql().query('INSERT INTO dojo_pass (student_id, month) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING month', [id, m]);
  if (!ins.length) { await sql().query('UPDATE students SET points = points + $1 WHERE id = $2', [DOJO_FEE_MP_, id]); return Object.assign({ ok: true, paid: 0, points: Number(row.points) || 0 }, await view_(id)); }
  try { await logShopPurchase_(id, row, '🥋ことば道場の入門料（' + m + '）', DOJO_FEE_MP_); } catch (e) { }
  return Object.assign({ ok: true, paid: DOJO_FEE_MP_, points: Number(up[0].points) || 0 }, await view_(id));
}
// 1問答えるたび { id, unit, correct }
async function handleDojoAnswer(body) {
  const id = String(body.id || '').trim();
  const unit = String(body.unit || '');
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  if (UNIT_IDS_.indexOf(unit) === -1) return { ok: false, error: 'bad_unit' };
  await ensure_();
  if (!(await sql().query('SELECT 1 FROM dojo_pass WHERE student_id = $1 AND month = $2', [id, month_()])).length) return { ok: false, error: 'no_pass' };
  const correct = body.correct ? 1 : 0;
  const r = (await sql().query(`INSERT INTO dojo_stats (student_id, unit, total, correct) VALUES ($1, $2, 1, $3)
    ON CONFLICT (student_id, unit) DO UPDATE SET total = dojo_stats.total + 1, correct = dojo_stats.correct + $3 RETURNING total, correct, rank`, [id, unit, correct]))[0];
  const before = Number(r.rank) || 0, now = Math.max(before, rankOf_(Number(r.total), Number(r.correct)));
  let rankUp = 0;
  if (now > before) {
    rankUp = now;
    await sql().query('UPDATE dojo_stats SET rank = $3, black_at = CASE WHEN $3 >= 4 THEN COALESCE(black_at, now()) ELSE black_at END WHERE student_id = $1 AND unit = $2', [id, unit, now]);
  }
  if (correct) await sql().query('UPDATE students SET logged_correct_count = COALESCE(logged_correct_count, 0) + 1 WHERE id = $1', [id]);
  return Object.assign({ ok: true, rankUp, unit }, await view_(id));
}
module.exports = { handleDojoStatus, handleDojoEnter, handleDojoAnswer };
