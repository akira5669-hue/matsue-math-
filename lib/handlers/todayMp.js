// 💰今日のMP(2026-12-25 リクエスト#48・先生OK)：今日もらったMPと、まだもらっていないチャンスを1つの画面に出すための情報をまとめて返す。
// 1日の上限がある分(計算・文章題と図形・理科・時事・作図)は端末のstateで出す。ここでは上限とは別にもらえる分(ガチャ・射的・早起き)を返す。
const { sql } = require('../db');
const { dateKeyTokyo } = require('../util');
const { handleGachaStatus } = require('./gacha');
const { handleShatekiStatus } = require('./shateki');
const { handleOmikujiStatus } = require('./omikuji');
const { EB_START_, EB_END_ } = require('./earlyBird');
const ken = require('./kenken');
const { handleSqrtQuizStatus } = require('./sqrtQuiz');
const { handleChemEqStatus } = require('./chemEq');
const { handleSciExamStatus } = require('./sciExam');

async function one_(q, params) {
  try { const r = await sql().query(q, params); return r[0] || null; } catch (e) { return null; } // テーブルがまだない日はなし扱い
}

async function handleTodayMp(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const today = dateKeyTokyo(new Date());
  const [g, s, sq, ce, sx, om] = await Promise.all([
    handleGachaStatus({ id }).catch(() => null),
    handleShatekiStatus({ id }).catch(() => null),
    handleSqrtQuizStatus({ id }).catch(() => null), // √ルート・2乗(バグ報告#314)
    handleChemEqStatus({ id }).catch(() => null),
    handleSciExamStatus({ id }).catch(() => null),
    handleOmikujiStatus({ id }).catch(() => null), // ⛩️占いガチャ(1/3〜1/7)
  ]);
  let kenMp = null;
  try { kenMp = await ken.todayMp_(id, today); } catch (e) { kenMp = 0; } // 計算パズル(1日の上限は別にKEN_DAILY_MAX)
  const ebOpen = today >= EB_START_ && today <= EB_END_;
  const eb = ebOpen ? await one_('SELECT mp FROM early_bird_bonus WHERE day = $1 AND student_id = $2', [today, id]) : null;
  const ebBasket = ebOpen ? await one_('SELECT 1 AS used FROM early_bird_basket WHERE day = $1 AND student_id = $2', [today, id]) : null;
  const gacha = g && g.ok ? {
    today: g.today || {}, zukeiCorrect: g.zukeiCorrect, diceUnlock: g.diceUnlock, kokoCorrect: g.kokoCorrect, pkUnlock: g.pkUnlock,
    sciCorrect: g.sciCorrect, bbUnlock: g.bbUnlock, sakuzuCorrect: g.sakuzuCorrect, bbSakuzuUnlock: g.bbSakuzuUnlock, pitcherLeft: g.pitcherLeft,
  } : null;
  const shateki = s && s.ok ? { open: s.open, need: s.need, total: s.total, played: !!s.game, done: !!(s.game && s.game.result && Number(s.game.result.shots) <= 0), mp: s.game ? s.game.mp : 0 } : null;
  const omikuji = om && om.ok && om.open ? { need: om.need, total: om.total, draw: om.draw } : null;
  return { ok: true, today, gacha, shateki, omikuji, ken: { mp: Number(kenMp) || 0, max: ken.KEN_DAILY_MAX }, early: { open: ebOpen, got: eb ? Number(eb.mp) || 0 : 0, done: !!eb, basketUsed: !!ebBasket },
    sqrt: sq && sq.ok ? sq.today : null, chemEq: ce && ce.ok ? { mp: ce.todayMp, max: ce.max } : null, sciExam: null /* 2027-01-02〜理科入試はMPなし */ };
}

module.exports = { handleTodayMp };
