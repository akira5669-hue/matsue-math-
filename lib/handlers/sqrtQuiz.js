const { sql } = require('../db');
const { dateKeyTokyo } = require('../util');

// √ ルートの中を簡単に(中3、2026-12-02 先生の指示)。
// 4択で、3秒以内に正解すると+1MP(1日10MPまで。1日のMP上限100とは別)。まちがい・時間切れはHP-1。
// 問題はサーバーで出して、出した時刻もサーバーで持つ(3秒の判定をサーバーでするため)。
const SQRT_MP_ = 1;
const SQRT_MP_DAILY_ = 10;
const SQRT_HP_LOSS_ = 1;
const SQRT_LIMIT_MS_ = 3000;
const SQRT_GRACE_MS_ = 1500; // 通信にかかる時間の分だけ、サーバーでは少しゆるめる
const SQUAREFREE_ = [2, 3, 5, 6, 7, 10, 11, 13, 14, 15, 17, 19, 21, 22, 23];

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS sqrt_quiz (
      student_id TEXT PRIMARY KEY, day TEXT NOT NULL, mp INTEGER NOT NULL DEFAULT 0,
      correct INTEGER NOT NULL DEFAULT 0, wrong INTEGER NOT NULL DEFAULT 0,
      q_n INTEGER, q_ans TEXT, q_choices JSONB, q_ts TIMESTAMPTZ)`, [])
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

function sqf_(m) { if (m < 2) return false; for (let p = 2; p * p <= m; p++) if (m % (p * p) === 0) return false; return true; }
function rnd_(n) { return Math.floor(Math.random() * n); }
function fmt_(k, m) { return (k === 1 ? '' : String(k)) + '√' + m; }
// √n(n = a×a×b)を作る。答えは a√b。ほかの3つは、値がちがう「よくある形」から選ぶ。
function makeQuestion_() {
  let a, b, n;
  do {
    a = 2 + rnd_(9); // 2〜10
    b = SQUAREFREE_[rnd_(SQUAREFREE_.length)];
    n = a * a * b;
  } while (n > 300);
  const ans = fmt_(a, b);
  const cands = [];
  const add = (k, m) => { if (k >= 2 && sqf_(m) && k * k * m !== n) cands.push(fmt_(k, m)); };
  add(a + 1, b); add(a - 1, b); add(b, a); add(a, b + 1); add(a, b * 2);
  SQUAREFREE_.forEach((m) => { if (m !== b && Math.abs(m - b) <= 4) add(a, m); });
  add(a * 2, b); add(Math.max(2, Math.floor(a / 2)), b * 2); add(a + 2, b);
  const uniq = Array.from(new Set(cands)).filter((x) => x !== ans);
  for (let i = uniq.length - 1; i > 0; i--) { const j = rnd_(i + 1); [uniq[i], uniq[j]] = [uniq[j], uniq[i]]; }
  const choices = [ans].concat(uniq.slice(0, 3));
  for (let i = choices.length - 1; i > 0; i--) { const j = rnd_(i + 1); [choices[i], choices[j]] = [choices[j], choices[i]]; }
  return { n, ans, choices };
}

async function getRow_(id, today) {
  await ensureTable_();
  const rows = await sql().query('SELECT * FROM sqrt_quiz WHERE student_id = $1', [id]);
  if (!rows.length) {
    await sql().query('INSERT INTO sqrt_quiz (student_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, today]);
    return { day: today, mp: 0, correct: 0, wrong: 0 };
  }
  const r = rows[0];
  if (r.day !== today) {
    await sql().query('UPDATE sqrt_quiz SET day = $2, mp = 0, correct = 0, wrong = 0 WHERE student_id = $1', [id, today]);
    return Object.assign({}, r, { day: today, mp: 0, correct: 0, wrong: 0 });
  }
  return r;
}
function today_(r) { return { mp: Number(r.mp) || 0, correct: Number(r.correct) || 0, wrong: Number(r.wrong) || 0, mpDaily: SQRT_MP_DAILY_ }; }

async function studentOk_(id) {
  const st = await sql().query('SELECT grade, hp, points FROM students WHERE id = $1', [id]);
  return st.length ? st[0] : null;
}

async function handleSqrtQuizNext(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const st = await studentOk_(id);
  if (!st) return { ok: false, error: 'not_found' };
  const today = dateKeyTokyo(new Date());
  let r = await getRow_(id, today);
  // 前の問題を答えずに次へ進んだら(見たのに答えなかった)、時間切れと同じあつかい
  let prev = null;
  if (r.q_ans && r.q_ts && Date.now() - new Date(r.q_ts).getTime() > SQRT_LIMIT_MS_) {
    prev = await handleSqrtQuizAnswer({ id, choice: null });
    if (prev && prev.ok) r = Object.assign({}, r, prev.today);
  }
  const q = makeQuestion_();
  await sql().query('UPDATE sqrt_quiz SET q_n = $2, q_ans = $3, q_choices = $4::jsonb, q_ts = now() WHERE student_id = $1', [id, q.n, q.ans, JSON.stringify(q.choices)]);
  return { ok: true, n: q.n, choices: q.choices, limitMs: SQRT_LIMIT_MS_, today: today_(r), prevTimeout: !!(prev && prev.ok), hp: prev && prev.ok ? prev.hp : null };
}

async function handleSqrtQuizAnswer(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const today = dateKeyTokyo(new Date());
  const r = await getRow_(id, today);
  // 1つの問題に答えられるのは1回だけ(答えたら問題を消す)
  const took = await sql().query(
    // RETURNINGは消したあとの値になるので、消す前の答えと時刻をWITHで取っておく
    'WITH old AS (SELECT q_ans, q_ts FROM sqrt_quiz WHERE student_id = $1 AND q_ans IS NOT NULL FOR UPDATE) UPDATE sqrt_quiz s SET q_n = NULL, q_ans = NULL, q_choices = NULL, q_ts = NULL FROM old WHERE s.student_id = $1 RETURNING old.q_ans, (EXTRACT(EPOCH FROM (now() - old.q_ts)) * 1000)::int AS ms',
    [id]);
  if (!took.length) return { ok: false, error: 'no_question' };
  const ans = took[0].q_ans, ms = Number(took[0].ms) || 0;
  const choice = body.choice == null ? null : String(body.choice);
  const inTime = choice !== null && ms <= SQRT_LIMIT_MS_ + SQRT_GRACE_MS_;
  const correct = inTime && choice === ans;
  if (correct) {
    const canMp = (Number(r.mp) || 0) < SQRT_MP_DAILY_;
    const up = await sql().query('UPDATE sqrt_quiz SET correct = correct + 1' + (canMp ? ', mp = mp + ' + SQRT_MP_ : '') + ' WHERE student_id = $1 RETURNING mp, correct, wrong', [id]);
    let points = null;
    if (canMp) {
      const p = await sql().query('UPDATE students SET points = points + $2 WHERE id = $1 RETURNING points', [id, SQRT_MP_]);
      points = p.length ? Number(p[0].points) : null;
    }
    return { ok: true, correct: true, answer: ans, added: canMp ? SQRT_MP_ : 0, points, today: today_(up[0]) };
  }
  const up = await sql().query('UPDATE sqrt_quiz SET wrong = wrong + 1 WHERE student_id = $1 RETURNING mp, correct, wrong', [id]);
  const h = await sql().query('UPDATE students SET hp = GREATEST(0, hp - $2) WHERE id = $1 RETURNING hp', [id, SQRT_HP_LOSS_]);
  return { ok: true, correct: false, timeout: choice === null || !inTime, answer: ans, hpLost: SQRT_HP_LOSS_, hp: h.length ? Number(h[0].hp) : null, today: today_(up[0]) };
}

async function handleSqrtQuizStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const r = await getRow_(id, dateKeyTokyo(new Date()));
  return { ok: true, today: today_(r) };
}

module.exports = { handleSqrtQuizNext, handleSqrtQuizAnswer, handleSqrtQuizStatus };
