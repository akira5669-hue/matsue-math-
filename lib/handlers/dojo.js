// 🥋ことば道場(2026-12-31 先生の指示。今は先生00001だけ。生徒に出すときは DOJO_OPEN_ を true に(app.js の DOJO_OPEN_ も))
// ・中学受験によく出る ことわざ／慣用句／四字熟語／故事成語 の4つの単元(dojo-data.js)。問題はクライアントで作る。
// ・道場に入るのは毎月100MP(その月のうちは何回でも挑戦できる)。正解でHP+1、不正解でHP-1(HPはクライアント)。
// ・2027-01-01 先生の指示で級の決め方を変更：単元のことばに1番から順に番号をつけ、1回の挑戦で全部(64問など)を順に解く。
//   全部解いたときの正答率で　80%以上=3級／85%=2級／90%=1級／95%=🥋黒帯／98%以上=師範。1回目から師範もとれる。一度とった級はなくならない(いちばん良い記録)。
//   師範になると称号【〇〇師範】。4つ全部師範なら【ことば大師範】になり、毎月10MPが自動で入る(cron)・毎月の入門料100MPもいらない。
//   師範の生徒は「師範ランキング」に載る(ニックネームと学年だけ。本名は出さない)。
// ・2027-01-01 先生の指示：入門すると毎月1日に100MPを自動で引き落とす(cron)。「道場をやめる」で引き落としが止まる(その月はそのまま挑戦できる)。
//   MPが足りなくて引き落とせなかった月は、お知らせを出す(入門は続いたまま。道場で「入門する」を押せばその月も入れる)。
//   師範になると、上の告知に1週間、アプリの名前(ニックネーム)が載る(本名は出さない)。
// ・挑戦のとちゅう(何番まで解いたか・何問正解か)はサーバーに残るので、あとから続きができる。「最初から」でやりなおせる。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');
const { logShopPurchase_ } = require('./shop');
const { DOJO_UNITS } = require('../../dojo-data.js');

const DOJO_OPEN_ = true; // 2027-01-01 先生の指示で全員に公開
const DOJO_FEE_MP_ = 100;
const RANK_PCT_ = [80, 85, 90, 95, 98]; // 3級・2級・1級・黒帯・師範
const MASTER_RANK_ = 5;
const MASTER_MONTHLY_MP_ = 10;
const UNIT_IDS_ = DOJO_UNITS.map((u) => u.id);
const UNIT_LEN_ = {};
DOJO_UNITS.forEach((u) => { UNIT_LEN_[u.id] = u.items.length; });

function open_(id) { return DOJO_OPEN_ || id === '00001'; }
function month_() { return dateKeyTokyo(new Date()).slice(0, 7); }
function rankOf_(correct, n) {
  if (!(n > 0)) return 0;
  let r = 0;
  RANK_PCT_.forEach((p, i) => { if (correct * 100 >= p * n) r = i + 1; });
  return r;
}
let ready_ = null;
function ensure_() {
  if (!ready_) {
    ready_ = sql().query(`CREATE TABLE IF NOT EXISTS dojo_pass (student_id TEXT NOT NULL, month TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (student_id, month))`, [])
      .then(() => sql().query(`CREATE TABLE IF NOT EXISTS dojo_stats (student_id TEXT NOT NULL, unit TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0, correct INTEGER NOT NULL DEFAULT 0,
        rank INTEGER NOT NULL DEFAULT 0, black_at TIMESTAMPTZ, PRIMARY KEY (student_id, unit))`, []))
      .then(() => sql().query(`ALTER TABLE dojo_stats ADD COLUMN IF NOT EXISTS run_idx INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS run_correct INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS best_correct INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS tries INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS master_at TIMESTAMPTZ`, []))
      .then(() => sql().query(`CREATE TABLE IF NOT EXISTS dojo_member (student_id TEXT PRIMARY KEY, active BOOLEAN NOT NULL DEFAULT true, since TIMESTAMPTZ NOT NULL DEFAULT now(), quit_at TIMESTAMPTZ)`, []))
      .then(() => sql().query(`CREATE TABLE IF NOT EXISTS dojo_master_pay (student_id TEXT NOT NULL, month TEXT NOT NULL, mp INTEGER NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (student_id, month))`, []))
      .catch((e) => { ready_ = null; throw e; });
  }
  return ready_;
}
function isMaster_(units) { return units.every((u) => u.rank >= MASTER_RANK_); }
async function view_(id) {
  const rows = await sql().query('SELECT unit, rank, run_idx, run_correct, best_correct, tries FROM dojo_stats WHERE student_id = $1', [id]);
  const by = {};
  rows.forEach((r) => { by[r.unit] = r; });
  const units = DOJO_UNITS.map((u) => {
    const r = by[u.id] || {};
    return { id: u.id, n: u.items.length, rank: Number(r.rank) || 0, runIdx: Number(r.run_idx) || 0, runCorrect: Number(r.run_correct) || 0, best: Number(r.best_correct) || 0, tries: Number(r.tries) || 0 };
  });
  const master = isMaster_(units);
  const paid = (await sql().query('SELECT 1 FROM dojo_pass WHERE student_id = $1 AND month = $2', [id, month_()])).length > 0;
  const mem = await sql().query('SELECT active FROM dojo_member WHERE student_id = $1', [id]);
  return { units, pass: paid || master, master, member: !!(mem.length && mem[0].active), month: month_(), fee: DOJO_FEE_MP_, rankPct: RANK_PCT_, masterMp: MASTER_MONTHLY_MP_, titles: titlesOf_(units) };
}
function titlesOf_(units) {
  if (isMaster_(units)) return ['ことば大師範'];
  return DOJO_UNITS.filter((u) => units.some((x) => x.id === u.id && x.rank >= MASTER_RANK_)).map((u) => u.title);
}
async function hasPass_(id) {
  if ((await sql().query('SELECT 1 FROM dojo_pass WHERE student_id = $1 AND month = $2', [id, month_()])).length) return true;
  const m = await sql().query('SELECT count(*) AS n FROM dojo_stats WHERE student_id = $1 AND rank >= $2', [id, MASTER_RANK_]);
  return Number(m[0].n) >= DOJO_UNITS.length;
}
async function handleDojoStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensure_();
  return Object.assign({ ok: true, open: open_(id) }, await view_(id));
}
// その月の入門料(100MP)をはらう(ことば大師範は、はらわなくてよい)
async function handleDojoEnter(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  await ensure_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const join_ = () => sql().query('INSERT INTO dojo_member (student_id, active) VALUES ($1, true) ON CONFLICT (student_id) DO UPDATE SET active = true, quit_at = NULL', [id]);
  if (await hasPass_(id)) { await join_(); return Object.assign({ ok: true, paid: 0, points: Number(row.points) || 0 }, await view_(id)); }
  const m = month_();
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [DOJO_FEE_MP_, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points', need: DOJO_FEE_MP_ };
  const ins = await sql().query('INSERT INTO dojo_pass (student_id, month) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING month', [id, m]);
  if (!ins.length) { await sql().query('UPDATE students SET points = points + $1 WHERE id = $2', [DOJO_FEE_MP_, id]); return Object.assign({ ok: true, paid: 0, points: Number(row.points) || 0 }, await view_(id)); }
  try { await logShopPurchase_(id, row, '🥋ことば道場の入門料（' + m + '）', DOJO_FEE_MP_); } catch (e) { }
  await join_();
  return Object.assign({ ok: true, paid: DOJO_FEE_MP_, points: Number(up[0].points) || 0 }, await view_(id));
}
// 道場をやめる(来月からの引き落としが止まる。今月はそのまま挑戦できる)
async function handleDojoQuit(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensure_();
  await sql().query('UPDATE dojo_member SET active = false, quit_at = now() WHERE student_id = $1', [id]);
  return Object.assign({ ok: true }, await view_(id));
}
// 📣 この1週間に師範になった人(上の告知用)。ニックネームと学年だけ。00001はのせない
async function handleDojoRecentMasters() {
  await ensure_();
  const { nicknameWithProfession_ } = require('./ranking');
  const { gradeLabelFor } = require('../gradeLabel');
  const rows = await sql().query(`SELECT d.student_id AS id, d.unit, d.master_at, s.grade, s.desired_profession AS prof FROM dojo_stats d JOIN students s ON s.id = d.student_id
    WHERE d.master_at > now() - interval '7 days' AND d.student_id <> '00001' ORDER BY d.master_at DESC LIMIT 20`, []);
  return { ok: true, list: rows.map((r) => { const u = DOJO_UNITS.find((x) => x.id === r.unit); return { nickname: nicknameWithProfession_(r.id, r.prof || '').replace(/(🎖️|👑)$/, ''), grade: gradeLabelFor(r.id, r.grade || ''), title: u ? u.title : '', icon: u ? u.icon : '' }; }) };
}
// 📅 毎月1日(cron)：入門している人(ことば大師範はのぞく)から100MPを引き落とす。足りない人にはお知らせ
async function chargeDojoMembersMonthly_() {
  await ensure_();
  const m = month_();
  const okNote = '🥋 ことば道場：今月（' + Number(m.slice(5)) + '月）の入門料' + DOJO_FEE_MP_ + 'MPを引き落としたよ。今月も何回でも挑戦できるよ！（やめるときは道場の「道場をやめる」を押してね）';
  const ngNote = '🥋 ことば道場：MPが足りなくて、今月の入門料' + DOJO_FEE_MP_ + 'MPを引き落とせなかったよ。MPがたまったら、道場で「入門する」を押してね。';
  const r = await sql().query(`WITH masters AS (
      SELECT student_id FROM dojo_stats WHERE rank >= $1 AND unit = ANY($2) GROUP BY student_id HAVING count(DISTINCT unit) >= $3),
    due AS (SELECT mm.student_id FROM dojo_member mm WHERE mm.active AND mm.student_id NOT IN (SELECT student_id FROM masters)
      AND NOT EXISTS (SELECT 1 FROM dojo_pass p WHERE p.student_id = mm.student_id AND p.month = $4)),
    ins AS (INSERT INTO dojo_pass (student_id, month) SELECT s.id, $4 FROM students s WHERE s.id IN (SELECT student_id FROM due) AND s.points >= $5 ON CONFLICT DO NOTHING RETURNING student_id),
    charged AS (UPDATE students SET points = points - $5,
        pending_notice = CASE WHEN pending_notice IS NULL OR pending_notice = '' THEN $6 ELSE pending_notice || E'\\n\\n' || $6 END
      WHERE id IN (SELECT student_id FROM ins) RETURNING id, name, grade),
    failed AS (UPDATE students SET pending_notice = CASE WHEN pending_notice IS NULL OR pending_notice = '' THEN $7 ELSE pending_notice || E'\\n\\n' || $7 END
      WHERE id IN (SELECT student_id FROM due) AND points < $5 RETURNING id)
    SELECT 'ok' AS k, id, name, grade FROM charged UNION ALL SELECT 'ng', id, NULL, NULL FROM failed`,
    [MASTER_RANK_, UNIT_IDS_, UNIT_IDS_.length, m, DOJO_FEE_MP_, okNote, ngNote]);
  const charged = r.filter((x) => x.k === 'ok');
  for (const c of charged) { try { await logShopPurchase_(c.id, c, '🥋ことば道場の入門料（' + m + '・自動）', DOJO_FEE_MP_); } catch (e) { } }
  return { ok: true, month: m, charged: charged.length, failed: r.length - charged.length };
}
// 最初から挑戦しなおす { id, unit }
async function handleDojoRestart(body) {
  const id = String(body.id || '').trim();
  const unit = String(body.unit || '');
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  if (UNIT_IDS_.indexOf(unit) === -1) return { ok: false, error: 'bad_unit' };
  await ensure_();
  await sql().query(`INSERT INTO dojo_stats (student_id, unit) VALUES ($1, $2) ON CONFLICT (student_id, unit) DO UPDATE SET run_idx = 0, run_correct = 0`, [id, unit]);
  return Object.assign({ ok: true, unit }, await view_(id));
}
// 1問答えるたび { id, unit, idx(0から), correct }。idx がサーバーの「次に解く番号」と同じときだけ数える(2回数えない)
async function handleDojoAnswer(body) {
  const id = String(body.id || '').trim();
  const unit = String(body.unit || '');
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  if (UNIT_IDS_.indexOf(unit) === -1) return { ok: false, error: 'bad_unit' };
  await ensure_();
  if (!(await hasPass_(id))) return { ok: false, error: 'no_pass' };
  const n = UNIT_LEN_[unit];
  const idx = Math.floor(Number(body.idx));
  const correct = body.correct ? 1 : 0;
  await sql().query('INSERT INTO dojo_stats (student_id, unit) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, unit]);
  const r = await sql().query(`UPDATE dojo_stats SET run_idx = run_idx + 1, run_correct = run_correct + $4, total = total + 1, correct = correct + $4
    WHERE student_id = $1 AND unit = $2 AND run_idx = $3 AND run_idx < $5 RETURNING run_idx, run_correct, rank`, [id, unit, idx, correct, n]);
  if (!r.length) return Object.assign({ ok: false, error: 'out_of_sync', unit }, await view_(id));
  if (correct) await sql().query('UPDATE students SET logged_correct_count = COALESCE(logged_correct_count, 0) + 1 WHERE id = $1', [id]);
  let finished = null;
  const runIdx = Number(r[0].run_idx), runCorrect = Number(r[0].run_correct);
  if (runIdx >= n) {
    // 全部解いた：正答率で級を決める(いちばん良い記録を残す)。挑戦は0にもどす
    const before = Number(r[0].rank) || 0, got = rankOf_(runCorrect, n), now = Math.max(before, got);
    const fin = await sql().query(`UPDATE dojo_stats SET run_idx = 0, run_correct = 0, tries = tries + 1, best_correct = GREATEST(best_correct, $3), rank = $4,
      black_at = CASE WHEN $4 >= 4 THEN COALESCE(black_at, now()) ELSE black_at END, master_at = CASE WHEN $4 >= 5 THEN COALESCE(master_at, now()) ELSE master_at END
      WHERE student_id = $1 AND unit = $2 AND run_idx = $5 RETURNING rank`, [id, unit, runCorrect, now, n]);
    if (fin.length) finished = { correct: runCorrect, n, pct: Math.floor(runCorrect * 1000 / n) / 10, got, rankUp: now > before ? now : 0 };
  }
  return Object.assign({ ok: true, unit, finished }, await view_(id));
}
// 🏆 師範ランキング：師範になった単元が多い順→早く師範になった順。ニックネーム(職業つき)と学年だけ(本名は出さない)。先生00001はのせない
async function handleDojoRanking(body) {
  const myId = String(body.id || '').trim();
  await ensure_();
  const { nicknameWithProfession_ } = require('./ranking');
  const { gradeLabelFor } = require('../gradeLabel');
  const rows = await sql().query(`SELECT d.student_id AS id, s.grade, s.desired_profession AS prof, array_agg(d.unit) AS units, count(*) AS n, max(d.master_at) AS last_at
    FROM dojo_stats d JOIN students s ON s.id = d.student_id
    WHERE d.rank >= $1 AND d.student_id <> '00001' GROUP BY d.student_id, s.grade, s.desired_profession ORDER BY count(*) DESC, max(d.master_at) ASC LIMIT 100`, [MASTER_RANK_]);
  const list = rows.map((r, i) => ({
    rank: i + 1, nickname: nicknameWithProfession_(r.id, r.prof || '').replace(/(🎖️|👑)$/, ''), grade: gradeLabelFor(r.id, r.grade || ''),
    units: DOJO_UNITS.filter((u) => (r.units || []).indexOf(u.id) !== -1).map((u) => u.id), grand: Number(r.n) >= DOJO_UNITS.length, isYou: r.id === myId,
  }));
  return { ok: true, list };
}
// 📅 毎月1日(cron)：4つ全部師範(ことば大師範)の人に10MP。その月に1回だけ(dojo_master_pay)
async function payDojoMastersMonthly_() {
  await ensure_();
  const m = month_();
  const note = '🥋 ことば大師範のごほうび：今月の' + MASTER_MONTHLY_MP_ + 'MPが入ったよ！（道場の入門料もいらないよ）';
  const r = await sql().query(`WITH masters AS (
      SELECT student_id FROM dojo_stats WHERE rank >= $1 AND unit = ANY($2) GROUP BY student_id HAVING count(DISTINCT unit) >= $3),
    ins AS (INSERT INTO dojo_master_pay (student_id, month, mp) SELECT student_id, $4, $5 FROM masters ON CONFLICT DO NOTHING RETURNING student_id)
    UPDATE students SET points = points + $5,
      pending_notice = CASE WHEN pending_notice IS NULL OR pending_notice = '' THEN $6 ELSE pending_notice || E'\\n\\n' || $6 END
    WHERE id IN (SELECT student_id FROM ins) RETURNING id`,
    [MASTER_RANK_, UNIT_IDS_, UNIT_IDS_.length, m, MASTER_MONTHLY_MP_, note]);
  return { ok: true, month: m, paid: r.length };
}
module.exports = { handleDojoStatus, handleDojoEnter, handleDojoAnswer, handleDojoRestart, handleDojoRanking, handleDojoQuit, handleDojoRecentMasters, payDojoMastersMonthly_, chargeDojoMembersMonthly_ };
