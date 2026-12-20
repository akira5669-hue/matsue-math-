const { sql } = require('../db');

// 全国公立高校合格判定サイト(/hantei)の利用回数を数える(2026-12-20〜 先生の指示)。
// 記録するのは「いつ・どの都道府県で・開いた(view)/判定した(judge)」と、ブラウザごとのランダムな番号だけ。
// 偏差値・内申・志望校などの入力内容は記録しない。集計は scripts/hantei-stats.js で見る。
const KINDS = ['view', 'judge'];

let tablesReady = null;
function ensureTables_() {
  if (!tablesReady) {
    tablesReady = sql().query(`CREATE TABLE IF NOT EXISTS hantei_events (
      id SERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
      kind TEXT NOT NULL, pref TEXT, visitor TEXT)`, [])
      .catch((e) => { tablesReady = null; throw e; });
  }
  return tablesReady;
}

async function handleHanteiLog(body) {
  const kind = String(body.kind || '');
  if (!KINDS.includes(kind)) return { ok: false, error: 'bad_kind' };
  const pref = String(body.pref || '').slice(0, 8) || null;
  const v = String(body.v || '');
  const visitor = /^[a-z0-9]{8,32}$/.test(v) ? v : null;
  await ensureTables_();
  await sql().query('INSERT INTO hantei_events (kind, pref, visitor) VALUES ($1, $2, $3)', [kind, pref, visitor]);
  return { ok: true };
}

module.exports = { handleHanteiLog, ensureHanteiTables: ensureTables_ };
