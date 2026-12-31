const { sql } = require('../db');
const { dateKeyTokyo } = require('../util');

// 中3の「√ ルートの中を簡単に」と「2乗の数」(2026-12-02 先生の指示)。どちらも4択で、3秒以内に正解すると+1MP。
//  √ ：1日10MPまで(2027-01-08から5MPまで)。問題は先生のプリント「2乗や√の数 絶対に覚えてね」の√1〜√64の26個から出す。
//  2乗：1日3MPまで。1〜20の2乗。
// どちらも1日のMP上限100とは別。まちがい・時間切れはHP-1。
// 問題はサーバーで出して、出した時刻もサーバーで持つ(3秒の判定をサーバーでするため)。
const MODES_ = {
  sqrt: { mp: 1, daily: 10, col: '' },
  square: { mp: 1, daily: 3, col: 'sq_' },
};
// √は2027-01-08から1日5MPまで(2027-01-01 先生の指示)
const SQRT_DAILY_FROM_0108_ = 5;
function daily_(m) { return m === 'sqrt' && dateKeyTokyo(new Date()) >= '2027-01-08' ? SQRT_DAILY_FROM_0108_ : MODES_[m].daily; }
const SQRT_HP_LOSS_ = 1;
const SQRT_LIMIT_MS_ = 3000;
const SQRT_GRACE_MS_ = 1500; // 通信にかかる時間の分だけ、サーバーでは少しゆるめる
// 先生のプリントの√の表(√1〜√64)
const SQRT_LIST_ = [1, 4, 8, 9, 12, 16, 18, 20, 24, 25, 27, 28, 32, 36, 40, 44, 45, 48, 49, 50, 52, 54, 56, 60, 63, 64];

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS sqrt_quiz (
      student_id TEXT PRIMARY KEY, day TEXT NOT NULL, mp INTEGER NOT NULL DEFAULT 0,
      correct INTEGER NOT NULL DEFAULT 0, wrong INTEGER NOT NULL DEFAULT 0,
      q_n INTEGER, q_ans TEXT, q_choices JSONB, q_ts TIMESTAMPTZ)`, [])
      .then(() => sql().query(`ALTER TABLE sqrt_quiz ADD COLUMN IF NOT EXISTS sq_mp INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS sq_correct INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS sq_wrong INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS q_mode TEXT`, []))
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

function sqf_(m) { if (m < 2) return false; for (let p = 2; p * p <= m; p++) if (m % (p * p) === 0) return false; return true; }
function rnd_(n) { return Math.floor(Math.random() * n); }
function shuffle_(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd_(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function fmt_(k, m) { return m === 1 ? String(k) : (k === 1 ? '' : String(k)) + '√' + m; }
function pick4_(ans, cands) {
  const uniq = shuffle_(Array.from(new Set(cands)).filter((x) => x !== ans));
  return shuffle_([ans].concat(uniq.slice(0, 3)));
}
// √n = a√b(bは2乗を含まない数。bが1なら整数a)。ほかの3つは、値がちがう「よくある形」から選ぶ。
function makeSqrt_() {
  const n = SQRT_LIST_[rnd_(SQRT_LIST_.length)];
  let a = 1;
  for (let k = 2; k * k <= n; k++) if (n % (k * k) === 0) a = k;
  const b = n / (a * a);
  const ans = fmt_(a, b);
  const cands = [];
  const add = (k, m) => { if (k >= 1 && (m === 1 || sqf_(m)) && k * k * m !== n && !(k === 1 && m === 1)) cands.push(fmt_(k, m)); };
  if (b === 1) {
    // 整数になるもの(√49=7)：となりの整数や、√の形をまぜる
    add(a - 1, 1); add(a + 1, 1); add(a + 2, 1); add(Math.floor(n / 2), 1); add(a + 3, 1);
    if (sqf_(a)) add(a, a); add(2, a);
  } else {
    add(a + 1, b); add(a - 1, b); add(b, a); add(a, b + 1); add(a, b * 2); add(a * 2, b); add(a + 2, b);
    [2, 3, 5, 6, 7, 10, 11, 13, 14, 15].forEach((m) => { if (m !== b && Math.abs(m - b) <= 4) add(a, m); });
  }
  return { mode: 'sqrt', n, label: '√' + n, ask: 'を簡単にすると？', ans, choices: pick4_(ans, cands) };
}
// k² の答え。ほかの3つは、となりの数の2乗や、まちがえやすい数(2倍・10ずれ)から選ぶ。
function makeSquare_() {
  const k = 1 + rnd_(20);
  const v = k * k;
  const cands = [];
  const add = (x) => { if (x >= 1 && x !== v) cands.push(String(x)); };
  add((k - 1) * (k - 1)); add((k + 1) * (k + 1)); add(k * 2); add(v + 10); add(v - 10); add(v + 1); add(v - 1);
  return { mode: 'square', n: k, label: k + '²', ask: 'はいくつ？', ans: String(v), choices: pick4_(String(v), cands) };
}

async function getRow_(id, today) {
  await ensureTable_();
  const rows = await sql().query('SELECT * FROM sqrt_quiz WHERE student_id = $1', [id]);
  if (!rows.length) {
    await sql().query('INSERT INTO sqrt_quiz (student_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, today]);
    return { day: today };
  }
  const r = rows[0];
  if (r.day !== today) {
    await sql().query('UPDATE sqrt_quiz SET day = $2, mp = 0, correct = 0, wrong = 0, sq_mp = 0, sq_correct = 0, sq_wrong = 0 WHERE student_id = $1', [id, today]);
    return Object.assign({}, r, { day: today, mp: 0, correct: 0, wrong: 0, sq_mp: 0, sq_correct: 0, sq_wrong: 0 });
  }
  return r;
}
function today_(r) {
  const o = {};
  Object.keys(MODES_).forEach((m) => {
    const c = MODES_[m].col;
    o[m] = { mp: Number(r[c + 'mp']) || 0, correct: Number(r[c + 'correct']) || 0, wrong: Number(r[c + 'wrong']) || 0, mpDaily: daily_(m) };
  });
  return o;
}

async function handleSqrtQuizNext(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const st = await sql().query('SELECT 1 FROM students WHERE id = $1', [id]);
  if (!st.length) return { ok: false, error: 'not_found' };
  const mode = body.mode === 'square' ? 'square' : 'sqrt';
  const today = dateKeyTokyo(new Date());
  let r = await getRow_(id, today);
  // 前の問題を答えずに次へ進んだら(見たのに答えなかった)、時間切れと同じあつかい
  let prev = null;
  if (r.q_ans && r.q_ts && Date.now() - new Date(r.q_ts).getTime() > SQRT_LIMIT_MS_) {
    prev = await handleSqrtQuizAnswer({ id, choice: null });
    r = (await sql().query('SELECT * FROM sqrt_quiz WHERE student_id = $1', [id]))[0] || r;
  }
  const q = mode === 'square' ? makeSquare_() : makeSqrt_();
  await sql().query('UPDATE sqrt_quiz SET q_mode = $2, q_n = $3, q_ans = $4, q_choices = $5::jsonb, q_ts = now() WHERE student_id = $1', [id, mode, q.n, q.ans, JSON.stringify(q.choices)]);
  return { ok: true, mode, n: q.n, label: q.label, ask: q.ask, choices: q.choices, limitMs: SQRT_LIMIT_MS_, today: today_(r), prevTimeout: !!(prev && prev.ok), hp: prev && prev.ok ? prev.hp : null };
}

async function handleSqrtQuizAnswer(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const today = dateKeyTokyo(new Date());
  const r = await getRow_(id, today);
  // 1つの問題に答えられるのは1回だけ(答えたら問題を消す)。RETURNINGは消したあとの値になるので、消す前の値をWITHで取っておく
  const took = await sql().query(
    'WITH old AS (SELECT q_ans, q_ts, q_mode FROM sqrt_quiz WHERE student_id = $1 AND q_ans IS NOT NULL FOR UPDATE) UPDATE sqrt_quiz s SET q_n = NULL, q_ans = NULL, q_choices = NULL, q_ts = NULL, q_mode = NULL FROM old WHERE s.student_id = $1 RETURNING old.q_ans, old.q_mode, (EXTRACT(EPOCH FROM (now() - old.q_ts)) * 1000)::int AS ms',
    [id]);
  if (!took.length) return { ok: false, error: 'no_question' };
  const ans = took[0].q_ans, ms = Number(took[0].ms) || 0;
  const mode = took[0].q_mode === 'square' ? 'square' : 'sqrt';
  const M = MODES_[mode], c = M.col;
  const choice = body.choice == null ? null : String(body.choice);
  const inTime = choice !== null && ms <= SQRT_LIMIT_MS_ + SQRT_GRACE_MS_;
  const correct = inTime && choice === ans;
  if (correct) {
    const canMp = (Number(r[c + 'mp']) || 0) < daily_(mode);
    const up = await sql().query('UPDATE sqrt_quiz SET ' + c + 'correct = ' + c + 'correct + 1' + (canMp ? ', ' + c + 'mp = ' + c + 'mp + ' + M.mp : '') + ' WHERE student_id = $1 RETURNING *', [id]);
    let points = null;
    if (canMp) {
      const p = await sql().query('UPDATE students SET points = points + $2 WHERE id = $1 RETURNING points', [id, M.mp]);
      points = p.length ? Number(p[0].points) : null;
    }
    return { ok: true, mode, correct: true, answer: ans, added: canMp ? M.mp : 0, points, today: today_(up[0]) };
  }
  const up = await sql().query('UPDATE sqrt_quiz SET ' + c + 'wrong = ' + c + 'wrong + 1 WHERE student_id = $1 RETURNING *', [id]);
  const h = await sql().query('UPDATE students SET hp = GREATEST(0, hp - $2) WHERE id = $1 RETURNING hp', [id, SQRT_HP_LOSS_]);
  return { ok: true, mode, correct: false, timeout: choice === null || !inTime, answer: ans, hpLost: SQRT_HP_LOSS_, hp: h.length ? Number(h[0].hp) : null, today: today_(up[0]) };
}

async function handleSqrtQuizStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const r = await getRow_(id, dateKeyTokyo(new Date()));
  return { ok: true, today: today_(r) };
}

module.exports = { handleSqrtQuizNext, handleSqrtQuizAnswer, handleSqrtQuizStatus, _makeSqrt: makeSqrt_, _makeSquare: makeSquare_ };
