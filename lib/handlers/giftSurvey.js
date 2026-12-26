// 🎁MP交換のアンケート(2026-12-26 先生の指示)：冬のMP交換で交換する予定の物を1つ選ぶ。答えた人は+10MP(1回だけ)。
// 先生はその数に合わせてギフト(Amazonのコードなど)を用意する。受付は12月29日の夜11時30分まで(先生の指示)。
const { sql } = require('../db');
const { GIFT_CATALOG } = require('../catalog');

const GS_ID_ = 'winter2026';
const GS_END_ = '2026-12-29';
const GS_END_AT_ = Date.parse('2026-12-29T23:30:00+09:00');
const GS_MP_ = 10;
const GS_EXTRA_ = [{ itemId: 'done', label: 'もう交換した' }, { itemId: 'none', label: '交換しない・まだ決めていない' }];
function choices_() { return GIFT_CATALOG.map((it) => ({ itemId: it.itemId, label: it.label, mp: it.mp })).concat(GS_EXTRA_); }

let ready_ = null;
function ensureTable_() {
  if (!ready_) {
    ready_ = sql().query(`CREATE TABLE IF NOT EXISTS gift_survey (
      survey TEXT NOT NULL, student_id TEXT NOT NULL, choice TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (survey, student_id))`, []).catch((e) => { ready_ = null; throw e; });
  }
  return ready_;
}
function open_() { return Date.now() < GS_END_AT_; }

async function handleGiftSurveyStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const mine = await sql().query('SELECT choice FROM gift_survey WHERE survey = $1 AND student_id = $2', [GS_ID_, id]);
  const out = { ok: true, open: open_(), end: GS_END_, mp: GS_MP_, choices: choices_(), answered: mine.length ? mine[0].choice : null };
  if (id === '00001') { // 先生には数だけ(名前は出さない)
    const c = await sql().query("SELECT choice, count(*)::int AS n FROM gift_survey WHERE survey = $1 AND student_id <> '00001' GROUP BY choice", [GS_ID_]);
    out.counts = {};
    c.forEach((r) => { out.counts[r.choice] = r.n; });
  }
  return out;
}

async function handleGiftSurveyAnswer(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_()) return { ok: false, error: 'closed' };
  const choice = String(body.choice || '');
  if (!choices_().some((c) => c.itemId === choice)) return { ok: false, error: 'bad_choice' };
  await ensureTable_();
  const ins = await sql().query('INSERT INTO gift_survey (survey, student_id, choice) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING student_id', [GS_ID_, id, choice]);
  if (!ins.length) return { ok: false, error: 'already' };
  const up = await sql().query('UPDATE students SET points = points + $1 WHERE id = $2 RETURNING points', [GS_MP_, id]);
  return { ok: true, mp: GS_MP_, newTotalPoints: up.length ? Number(up[0].points) || 0 : null };
}

module.exports = { handleGiftSurveyStatus, handleGiftSurveyAnswer };
