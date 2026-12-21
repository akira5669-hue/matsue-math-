const { sql } = require('../db');

// √ 2乗・ルート タイムアタック(2026-12-21 先生の指示)：1²〜20²と、ルートを簡単にする(√1〜√64の26問)、全部で46問の4択。
// 全部解いたタイム(まちがえると+5秒)の自己ベストでランキング。MPはなし。まずは00001だけ(app.jsのSQT_OPEN_ALL_と揃えること)。
const SQT_OPEN_ALL = true; // 2026-12-22 先生の指示で全員に公開。ランキングは1か月ごと
const SQT_COUNT = 46;
const SQT_MIN_MS = 23000; // 1問0.5秒より速いのは機械的な送信とみなして記録しない
const SQT_MAX_MS = 60 * 60 * 1000;

let ready = null;
function ensureSqrtTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS sqrt_times (
      id SERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(), student_id TEXT NOT NULL, ms INTEGER NOT NULL, miss INTEGER NOT NULL DEFAULT 0)`, [])
      .then(() => sql().query('CREATE INDEX IF NOT EXISTS sqrt_times_sid ON sqrt_times (student_id)', []))
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}
function sqrtOpen_(id) { return id === '00001' || SQT_OPEN_ALL; }

// 今月(日本時間の1日0時から)
function monthStart_() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }).slice(0, 7) + '-01T00:00:00+09:00'; }
async function best_(id) {
  const r = await sql().query('SELECT ms, miss FROM sqrt_times WHERE student_id = $1 AND ts >= $2 ORDER BY ms ASC, ts ASC LIMIT 1', [id, monthStart_()]);
  return r.length ? { ms: Number(r[0].ms), miss: Number(r[0].miss) } : null;
}

async function handleSqrtTimeStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureSqrtTable_();
  return { ok: true, open: sqrtOpen_(id), best: await best_(id) };
}

async function handleSqrtTimeSubmit(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!sqrtOpen_(id)) return { ok: false, error: 'not_open' };
  const ms = Math.floor(Number(body.ms) || 0), miss = Math.max(0, Math.floor(Number(body.miss) || 0));
  if (Math.floor(Number(body.count) || 0) !== SQT_COUNT) return { ok: false, error: 'invalid' };
  if (ms < SQT_MIN_MS || ms > SQT_MAX_MS || miss > 500) return { ok: false, error: 'invalid', tooFast: ms < SQT_MIN_MS };
  await ensureSqrtTable_();
  const prev = await best_(id);
  await sql().query('INSERT INTO sqrt_times (student_id, ms, miss) VALUES ($1, $2, $3)', [id, ms, miss]);
  const best = await best_(id);
  const rk = await sql().query('SELECT COUNT(*)::int AS c FROM (SELECT student_id, min(ms) AS b FROM sqrt_times WHERE ts >= $2 GROUP BY student_id) t WHERE b < $1', [best.ms, monthStart_()]);
  return { ok: true, ms, best, newBest: !prev || ms < prev.ms, rank: (Number(rk[0].c) || 0) + 1 };
}

module.exports = { handleSqrtTimeStatus, handleSqrtTimeSubmit, ensureSqrtTable_, monthStart_ };
