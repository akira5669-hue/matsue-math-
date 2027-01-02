// ⛩️占いガチャ(おみくじ)(2027-01-03 先生の指示)：1月3日〜7日だけ。その日に自分の学年以上の文章題・図形(❤️HP UPの単元、
// 文章題・図形ランキングと同じ単元)を50問以上解くと1日1回引ける。結果とMPはサーバーで決める。
// 末吉1MP(10%)・吉3MP(15%)・小吉5MP(20%)・中吉8MP(25%)・大吉10MP(30%)。MPは1日の上限とは別。
// 記録はgacha_log(kind='omikuji')に1日1行。app.jsのOMIKUJI_と順番を揃えること。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');
const { WF_WORD_IDS_, WF_FIG_IDS_ } = require('./ranking');

const OMI_START = '2027-01-03';
const OMI_END = '2027-01-07';
const OMI_NEED = 50;
// [名前, MP, 確率(%)]
const OMI_ = [['末吉', 1, 10], ['吉', 3, 15], ['小吉', 5, 20], ['中吉', 8, 25], ['大吉', 10, 30]];

let ready = null;
function ensure_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS gacha_log (
      student_id TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
      result JSONB NOT NULL DEFAULT '{}', mp INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (student_id, kind, day))`, []).catch((e) => { ready = null; throw e; });
  }
  return ready;
}
function inPeriod_(id, today) { return id === '00001' || (today >= OMI_START && today <= OMI_END); }
// 2027-01-03 先生の指示：自分の学年以上の文章題・図形だけを数える。単元の学年はidの最後の数字(4〜6=小4〜小6、1〜3=中1〜中3)。
// 算数のまとめ(小4〜小6)は小4〜小6の人だけ数える。
const RANK_ = { '小3': 1, '小4': 2, '小5': 3, '小6': 4, '中1': 5, '中2': 6, '中3': 7 };
function unitRank_(cid) { if (cid === 'mathSummary456') return 4; const d = cid.slice(-1); return ({ 4: 2, 5: 3, 6: 4, 1: 5, 2: 6, 3: 7 })[d] || 0; }
function idsFor_(grade) { const g = RANK_[grade] || 7; return WF_WORD_IDS_.concat(WF_FIG_IDS_).filter((cid) => unitRank_(cid) >= g); }
async function wfToday_(id, today, grade) {
  const r = await sql().query('SELECT COUNT(*)::int AS n FROM records WHERE student_id = $1 AND category = ANY($2) AND ts >= $3',
    [id, idsFor_(grade), today + 'T00:00:00+09:00']);
  return r.length ? Number(r[0].n) || 0 : 0;
}
async function getDraw_(id, today) {
  const r = await sql().query("SELECT result, mp FROM gacha_log WHERE student_id = $1 AND kind = 'omikuji' AND day = $2", [id, today]);
  return r.length ? { idx: Number(r[0].result.idx) || 0, name: r[0].result.name, mp: Number(r[0].mp) || 0 } : null;
}

async function handleOmikujiStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };
  await ensure_();
  const today = dateKeyTokyo(new Date());
  const open = inPeriod_(id, today);
  if (!open) return { ok: true, open: false };
  const row = await findStudent(id);
  return { ok: true, open: true, start: OMI_START, end: OMI_END, need: OMI_NEED, total: await wfToday_(id, today, row && row.grade), draw: await getDraw_(id, today) };
}

async function handleOmikujiDraw(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };
  await ensure_();
  const today = dateKeyTokyo(new Date());
  if (!inPeriod_(id, today)) return { ok: false, error: 'out_of_period' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (id === '00001') await sql().query("DELETE FROM gacha_log WHERE student_id = $1 AND kind = 'omikuji' AND day = $2", [id, today]);
  else {
    const total = await wfToday_(id, today, row.grade);
    if (total < OMI_NEED) return { ok: false, error: 'locked', total, need: OMI_NEED };
  }
  let x = Math.random() * 100, idx = 0;
  for (let i = 0; i < OMI_.length; i++) { if (x < OMI_[i][2]) { idx = i; break; } x -= OMI_[i][2]; idx = i; }
  const [name, mp] = OMI_[idx];
  const ins = await sql().query("INSERT INTO gacha_log (student_id, kind, day, result, mp) VALUES ($1, 'omikuji', $2, $3, $4) ON CONFLICT DO NOTHING RETURNING mp",
    [id, today, JSON.stringify({ idx, name }), mp]);
  if (!ins.length) return { ok: false, error: 'already_played', draw: await getDraw_(id, today) };
  const up = await sql().query('UPDATE students SET points = points + $1 WHERE id = $2 RETURNING points', [mp, id]);
  return { ok: true, draw: { idx, name, mp }, newTotalPoints: up.length ? Number(up[0].points) || 0 : undefined };
}

module.exports = { handleOmikujiStatus, handleOmikujiDraw };
