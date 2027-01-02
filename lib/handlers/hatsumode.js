// ⛩️初詣・松江神社(2027-01-03 先生の指示)：1月3日〜10日の間に1回だけ(2027-01-03 先生の指示で「期間に1回」)。お賽銭(5・25・50・100MP)を投げると、AKRの神が現れて
// 「おぬしがお賽銭を入れたのは、100MP以下か？それとも、10000MPか？」と聞く。
// 正直に「100MP以下」→ 入れたお賽銭の倍のMPが返ってくる。「10000MP」→ 嘘つき！50MPを奪われる(お賽銭も返ってこない)。
// 記録はgacha_log(kind='hatsumode', day=HM_KEY)に1人1行(期間に1回なので日付ではなく固定のキー)。result = { amt, stage: 'asked'|'done', honest }, mp = その日の増減(返ってきた分−お賽銭−奪われた分)。
const { sql } = require('../db');
const { dateKeyTokyo } = require('../util');

const HM_START = '2027-01-03';
const HM_END = '2027-01-10';
const AMTS = [5, 25, 50, 100];
const LIAR_MP = 50;
const HM_KEY = '2027-hatsumode';

let ready = null;
function ensure_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS gacha_log (
      student_id TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
      result JSONB NOT NULL DEFAULT '{}', mp INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (student_id, kind, day))`, []).catch((e) => { ready = null; throw e; });
  }
  return ready;
}
function inPeriod_(id, today) { return id === '00001' || (today >= HM_START && today <= HM_END); }
async function get_(id, key) {
  const r = await sql().query("SELECT result, mp FROM gacha_log WHERE student_id = $1 AND kind = 'hatsumode' AND day = $2", [id, key]);
  return r.length ? Object.assign({}, r[0].result, { mp: Number(r[0].mp) || 0 }) : null;
}

async function handleHatsumodeStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };
  await ensure_();
  const today = dateKeyTokyo(new Date());
  if (!inPeriod_(id, today)) return { ok: true, open: false };
  return { ok: true, open: true, start: HM_START, end: HM_END, amts: AMTS, liar: LIAR_MP, today: await get_(id, HM_KEY) };
}

// お賽銭を投げる
async function handleHatsumodeThrow(body) {
  const id = String(body.id || '').trim();
  const amt = Number(body.amt);
  if (!id || AMTS.indexOf(amt) < 0) return { ok: false, error: 'missing_fields' };
  await ensure_();
  const today = dateKeyTokyo(new Date());
  if (!inPeriod_(id, today)) return { ok: false, error: 'out_of_period' };
  if (id === '00001') await sql().query("DELETE FROM gacha_log WHERE student_id = $1 AND kind = 'hatsumode' AND day = $2 AND result->>'stage' = 'done'", [id, HM_KEY]);
  const ins = await sql().query("INSERT INTO gacha_log (student_id, kind, day, result, mp) VALUES ($1, 'hatsumode', $2, $3, $4) ON CONFLICT DO NOTHING RETURNING mp",
    [id, HM_KEY, JSON.stringify({ amt, stage: 'asked' }), -amt]);
  if (!ins.length) return { ok: false, error: 'already', today: await get_(id, HM_KEY) };
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [amt, id]);
  if (!up.length) {
    await sql().query("DELETE FROM gacha_log WHERE student_id = $1 AND kind = 'hatsumode' AND day = $2", [id, HM_KEY]);
    return { ok: false, error: 'insufficient_mp', need: amt };
  }
  return { ok: true, today: await get_(id, HM_KEY), newTotalPoints: Number(up[0].points) || 0 };
}

// AKRの神の質問に答える(honest=true:「100MP以下」、false:「10000MP」)
async function handleHatsumodeAnswer(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };
  await ensure_();
  const today = dateKeyTokyo(new Date());
  const honest = !!body.honest;
  const cur = await get_(id, HM_KEY);
  if (!cur || cur.stage !== 'asked') return { ok: false, error: 'not_asked', today: cur };
  const amt = Number(cur.amt) || 0;
  // 同時に2回押しても1回だけ(stageが'asked'のときだけ'done'にする)
  const upd = await sql().query(
    "UPDATE gacha_log SET result = result || $3::jsonb, mp = mp + $4 WHERE student_id = $1 AND kind = 'hatsumode' AND day = $2 AND result->>'stage' = 'asked' RETURNING mp",
    [id, HM_KEY, JSON.stringify({ stage: 'done', honest }), honest ? amt * 2 : 0]);
  if (!upd.length) return { ok: false, error: 'not_asked', today: await get_(id, HM_KEY) };
  let up;
  if (honest) up = await sql().query('UPDATE students SET points = points + $1 WHERE id = $2 RETURNING points', [amt * 2, id]);
  else {
    up = await sql().query('UPDATE students SET points = GREATEST(0, points - $1) WHERE id = $2 RETURNING points', [LIAR_MP, id]);
    await sql().query("UPDATE gacha_log SET mp = mp - $3 WHERE student_id = $1 AND kind = 'hatsumode' AND day = $2", [id, HM_KEY, LIAR_MP]);
  }
  return { ok: true, honest, back: honest ? amt * 2 : 0, taken: honest ? 0 : LIAR_MP, today: await get_(id, HM_KEY), newTotalPoints: up.length ? Number(up[0].points) || 0 : undefined };
}

module.exports = { handleHatsumodeStatus, handleHatsumodeThrow, handleHatsumodeAnswer };
