// 🎯射的(リクエスト#45、2026-12-24 先生の指示)。冬休み(12/25〜1/7)の間、その日に問題を100問以上解いた人が1日1回できる。
// コルクの玉は5発。どの景品をねらったかはアプリから送られ、倒れるかどうか(確率)とMPはサーバーで決める。
// MPは、ふだんの1日の上限とは別に入る。記録はgacha_log(kind='shateki')に1日1行。app.jsのSHATEKI_PRIZES_と順番を揃えること。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

const SHATEKI_START = '2026-12-25';
const SHATEKI_END = '2027-01-07';
const SHATEKI_NEED = 100; // その日に解いた問題数
const SHATEKI_SHOTS = 5;
// コルクの追加(2026-12-24 先生の指示)：はじめるときに「30HPで3発」か「50HPで6発」のどちらか1つだけ選べる(選ばなくてもよい)。
const CORK_PACKS = { 3: 30, 6: 50 };
// 玉のえらび方(リクエスト#78、2027-01-01 先生OK)：はじめるときに特別な玉を1つ選べる(コルクの追加といっしょに選んでもよい)。
// その日の玉は全部その玉になり、どの景品も「その玉の確率」より倒れにくくはならない(もともと高い景品はそのまま)。
// [HP, 倒れる確率の最低]
// 2027-01-01 先生の指示で変更：30HP・30%、50HP・40%、100HP・50%
const BALLS = { 1: [30, 0.3], 2: [50, 0.4], 3: [100, 0.5] };
// [名前, 倒れる確率, MP]
const PRIZES = [
  ['あめ', 0.9, 1], ['アヒル', 0.7, 2], ['サイコロ', 0.7, 2], ['ヨーヨー', 0.7, 2],
  ['チョコ', 0.7, 2], ['プレゼント', 0.25, 5], ['ロボット', 0.5, 3],
  ['くまのぬいぐるみ', 0.5, 3], ['ゲーム機', 0.25, 5],
];

let ready = null;
function ensure_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS gacha_log (
      student_id TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
      result JSONB NOT NULL DEFAULT '{}', mp INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (student_id, kind, day))`, []).catch((e) => { ready = null; throw e; });
  }
  return ready;
}
function inPeriod_(id, today) { return id === '00001' || (today >= SHATEKI_START && today <= SHATEKI_END); }
// バグ#308(12/30〜)：🔒(MP・HPが変わらない単元)の問題(fz)は数えない
function todayTotal_(row, today) { return row && row.todayStats && row.todayStats.date === today ? Math.max(0, (Number(row.todayStats.total) || 0) - (Number(row.todayStats.fz) || 0)) : 0; }
async function getGame_(id, today) {
  const r = await sql().query("SELECT result, mp FROM gacha_log WHERE student_id = $1 AND kind = 'shateki' AND day = $2", [id, today]);
  return r.length ? { result: r[0].result, mp: Number(r[0].mp) || 0 } : null;
}

async function handleShatekiStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };
  await ensure_();
  const today = dateKeyTokyo(new Date());
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  return { ok: true, open: inPeriod_(id, today), start: SHATEKI_START, end: SHATEKI_END, need: SHATEKI_NEED, total: todayTotal_(row, today), game: await getGame_(id, today) };
}

async function handleShatekiStart(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };
  await ensure_();
  const today = dateKeyTokyo(new Date());
  if (!inPeriod_(id, today)) return { ok: false, error: 'out_of_period' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (id !== '00001' && todayTotal_(row, today) < SHATEKI_NEED) return { ok: false, error: 'locked', total: todayTotal_(row, today), need: SHATEKI_NEED };
  if (id === '00001') await sql().query("DELETE FROM gacha_log WHERE student_id = $1 AND kind = 'shateki' AND day = $2 AND (result->>'shots')::int <= 0", [id, today]);
  const cur = await getGame_(id, today);
  if (cur) {
    if ((Number(cur.result.shots) || 0) > 0) return { ok: true, game: cur }; // とちゅうから続ける
    return { ok: false, error: 'already_played', game: cur };
  }
  const pack = CORK_PACKS[Number(body.pack)] ? Number(body.pack) : 0;
  const ball = BALLS[Number(body.ball)] ? Number(body.ball) : 0;
  const cost = (pack ? CORK_PACKS[pack] : 0) + (ball ? BALLS[ball][0] : 0);
  let hp;
  if (cost) {
    const h = await sql().query('UPDATE students SET hp = hp - $1 WHERE id = $2 AND hp > $1 RETURNING hp', [cost, id]);
    if (!h.length) return { ok: false, error: 'insufficient_hp', need: cost };
    hp = Number(h[0].hp) || 0;
  }
  const st = { shots: SHATEKI_SHOTS + pack, down: [], got: [], pack, ball };
  const ins = await sql().query("INSERT INTO gacha_log (student_id, kind, day, result, mp) VALUES ($1, 'shateki', $2, $3, 0) ON CONFLICT DO NOTHING RETURNING mp", [id, today, JSON.stringify(st)]);
  if (!ins.length && cost) { await sql().query('UPDATE students SET hp = hp + $1 WHERE id = $2', [cost, id]); hp = undefined; } // 同時に2回押したとき：HPを返す
  return { ok: true, game: await getGame_(id, today), hp };
}

async function handleShatekiShot(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };
  await ensure_();
  const today = dateKeyTokyo(new Date());
  const cur = await getGame_(id, today);
  if (!cur || (Number(cur.result.shots) || 0) <= 0) return { ok: false, error: 'no_game', game: cur };
  const st = cur.result;
  const prevShots = Number(st.shots) || 0;
  const t = Number(body.target);
  const target = Number.isInteger(t) && t >= 0 && t < PRIZES.length && !(st.down || []).includes(t) ? t : -1;
  let fell = false, add = 0;
  const minP = BALLS[Number(st.ball)] ? BALLS[Number(st.ball)][1] : 0;
  if (target >= 0 && Math.random() < Math.max(PRIZES[target][1], minP)) {
    fell = true; add = PRIZES[target][2];
    st.down = (st.down || []).concat([target]);
    st.got = (st.got || []).concat([target]);
  }
  st.shots = prevShots - 1;
  const w = await sql().query(
    "UPDATE gacha_log SET result = $3, mp = mp + $4 WHERE student_id = $1 AND kind = 'shateki' AND day = $2 AND (result->>'shots')::int = $5 RETURNING mp",
    [id, today, JSON.stringify(st), add, prevShots]);
  if (!w.length) return { ok: false, error: 'busy', game: await getGame_(id, today) };
  let points;
  if (add > 0) {
    const r2 = await sql().query('UPDATE students SET points = points + $1 WHERE id = $2 RETURNING points', [add, id]);
    points = r2.length ? Number(r2[0].points) || 0 : undefined;
  }
  return { ok: true, target, fell, add, shots: st.shots, game: { result: st, mp: Number(w[0].mp) || 0 }, points };
}

module.exports = { handleShatekiStatus, handleShatekiStart, handleShatekiShot };
