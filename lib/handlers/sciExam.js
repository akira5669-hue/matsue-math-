// 🎓 理科 高校入試問題(メニューの項目。2026-12-31 先生の指示。2027-01-02 6:00から全員に公開。SCI_EXAM_OPEN_AT_ (app.js も))
// 2027-01-02 先生の指示で作りかえ：
// ・基本300問・標準200問・応用101問。それぞれ1番から順番に全部解く。MPはふえない。正解でHP+1、まちがいでHP-10(HPはクライアントで足し引き)。
// ・3つとも全部解き終わって、それぞれの正答率が80%以上なら、日本一周ドライブの車「ベンシ」が手に入る(1回だけ)。80%未満なら、その難しさを最初からやり直せる(一番よい回の成績を使う)。
// ・そのあと、ボス「お年ダーマ」が出る：過去にまちがえた入試の理科の問題から出題、20問連続正解で【合格のお守り】＋お年玉1000MP。
//   挑戦は1日1回(まちがえたらその日は終わり)。倒すまで毎日挑戦できる。倒したらもう出ない。
// ・正誤はサーバーで判定する(問題データは sci-exam-data-*.js をサーバーでも読む)。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');
const { logShopPurchase_ } = require('./shop');
const { SCI_EXAM_K1 } = require('../../sci-exam-data-k1.js');
const { SCI_EXAM_K2 } = require('../../sci-exam-data-k2.js');
const { SCI_EXAM_H1 } = require('../../sci-exam-data-h1.js');
const { SCI_EXAM_H2 } = require('../../sci-exam-data-h2.js');
const { SCI_EXAM_O1 } = require('../../sci-exam-data-o1.js');

const SCI_EXAM_OPEN_AT_ = Date.parse('2027-01-02T06:00:00+09:00'); // 2027-01-02 6:00から全員に公開(先生の指示)
const POOL_ = { kihon: SCI_EXAM_K1.concat(SCI_EXAM_K2), hyojun: SCI_EXAM_H1.concat(SCI_EXAM_H2), ouyou: SCI_EXAM_O1.slice() };
const LEVELS_ = ['kihon', 'hyojun', 'ouyou'];
const PASS_PCT_ = 80;
const CAR_ = 'benshi';
const BOSS_STREAK_ = 20;
const BOSS_MP_ = 1000;
const AMULET_ITEM_ = 'goukakuOmamori';

function open_(id) { return Date.now() >= SCI_EXAM_OPEN_AT_ || id === '00001'; }
function today_() { return dateKeyTokyo(new Date()); }
let ready_ = null;
function ensure_() {
  if (!ready_) {
    ready_ = sql().query(`CREATE TABLE IF NOT EXISTS sci_exam_prog (student_id TEXT NOT NULL, level TEXT NOT NULL,
        run_idx INTEGER NOT NULL DEFAULT 0, run_correct INTEGER NOT NULL DEFAULT 0, best INTEGER NOT NULL DEFAULT -1, tries INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (student_id, level))`, [])
      .then(() => sql().query('CREATE TABLE IF NOT EXISTS sci_exam_wrong (student_id TEXT NOT NULL, qkey TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (student_id, qkey))', []))
      .then(() => sql().query(`CREATE TABLE IF NOT EXISTS sci_exam_clear (student_id TEXT PRIMARY KEY, car_at TIMESTAMPTZ,
        boss_day TEXT, boss_streak INTEGER NOT NULL DEFAULT 0, boss_failed BOOLEAN NOT NULL DEFAULT false, boss_cur TEXT, boss_used JSONB NOT NULL DEFAULT '[]'::jsonb,
        defeated_at TIMESTAMPTZ)`, []))
      .catch((e) => { ready_ = null; throw e; });
  }
  return ready_;
}
function qOf_(key) {
  const m = /^(kihon|hyojun|ouyou):(\d+)$/.exec(String(key || ''));
  if (!m) return null;
  return POOL_[m[1]][Number(m[2])] || null;
}
async function progRows_(id) {
  const r = await sql().query('SELECT * FROM sci_exam_prog WHERE student_id = $1', [id]);
  const out = {};
  LEVELS_.forEach((lv) => { out[lv] = { runIdx: 0, runCorrect: 0, best: -1, tries: 0 }; });
  r.forEach((x) => { if (out[x.level]) out[x.level] = { runIdx: Number(x.run_idx) || 0, runCorrect: Number(x.run_correct) || 0, best: Number(x.best), tries: Number(x.tries) || 0 }; });
  return out;
}
function pct_(best, n) { return best < 0 || !n ? null : Math.floor(best * 1000 / n) / 10; }
function allPass_(prog) { return LEVELS_.every((lv) => prog[lv].best >= 0 && prog[lv].best * 100 >= PASS_PCT_ * POOL_[lv].length); }
async function clearRow_(id) {
  await sql().query('INSERT INTO sci_exam_clear (student_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  return (await sql().query('SELECT * FROM sci_exam_clear WHERE student_id = $1', [id]))[0];
}
async function view_(id) {
  const prog = await progRows_(id);
  const c = await clearRow_(id);
  const levels = {};
  LEVELS_.forEach((lv) => { const p = prog[lv], n = POOL_[lv].length; levels[lv] = Object.assign({ n, bestPct: pct_(p.best, n), pass: p.best >= 0 && p.best * 100 >= PASS_PCT_ * n }, p); });
  const wrongN = Number((await sql().query('SELECT count(*) AS n FROM sci_exam_wrong WHERE student_id = $1', [id]))[0].n) || 0;
  const t = today_();
  const bossActive = !c.defeated_at && c.boss_day === t && !c.boss_failed && !!c.boss_cur;
  return {
    levels, passPct: PASS_PCT_, allPass: allPass_(prog), car: !!c.car_at, carName: 'ベンシ',
    boss: {
      open: !!c.car_at, defeated: !!c.defeated_at, need: BOSS_STREAK_, mp: BOSS_MP_, wrongN,
      triedToday: c.boss_day === t, active: bossActive, streak: bossActive ? Number(c.boss_streak) || 0 : 0, cur: bossActive ? c.boss_cur : null,
      failedToday: c.boss_day === t && c.boss_failed,
    },
  };
}
// 3つとも80%以上になったら、ベンシをドライブの車に入れる(1回だけ)
async function maybeGiveCar_(id) {
  const prog = await progRows_(id);
  if (!allPass_(prog)) return false;
  const u = await sql().query('UPDATE sci_exam_clear SET car_at = now() WHERE student_id = $1 AND car_at IS NULL RETURNING student_id', [id]);
  if (!u.length) return false;
  try {
    const drive = require('./drive');
    await drive.handleDriveStatus({ id }); // drive_progress の行と列を用意する
    await sql().query(`UPDATE drive_progress SET cars = CASE WHEN cars @> to_jsonb($2::text) THEN cars ELSE cars || to_jsonb($2::text) END,
      car = COALESCE(car, $2), seq = seq + 1, updated_at = now() WHERE student_id = $1`, [id, CAR_]);
    const row = await findStudent(id);
    try { await logShopPurchase_(id, row, '🎓理科入試クリアのごほうび 🚘車 ベンシ（無料）', 0); } catch (e) { }
  } catch (e) { }
  return true;
}

async function handleSciExamStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensure_();
  if (!open_(id)) return { ok: true, open: false };
  return Object.assign({ ok: true, open: true }, await view_(id));
}
// 1問答える { id, level, idx, choice }。idx は今の番号と同じでないとだめ(2台の端末などで順番がずれたとき)
async function handleSciExamAnswer(body) {
  const id = String(body.id || '').trim();
  const level = String(body.level || '');
  const idx = Number(body.idx);
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  if (LEVELS_.indexOf(level) === -1) return { ok: false, error: 'bad_level' };
  await ensure_();
  const n = POOL_[level].length;
  const q = POOL_[level][idx];
  if (!q) return { ok: false, error: 'bad_idx' };
  const correct = String(body.choice) === String(q[2]);
  await sql().query('INSERT INTO sci_exam_prog (student_id, level) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, level]);
  const u = await sql().query(`UPDATE sci_exam_prog SET run_idx = run_idx + 1, run_correct = run_correct + $4
    WHERE student_id = $1 AND level = $2 AND run_idx = $3 RETURNING run_idx, run_correct, best`, [id, level, idx, correct ? 1 : 0]);
  if (!u.length) return Object.assign({ ok: false, error: 'out_of_sync' }, await view_(id));
  if (!correct) await sql().query('INSERT INTO sci_exam_wrong (student_id, qkey) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, level + ':' + idx]);
  let finished = null, carNew = false;
  if (Number(u[0].run_idx) >= n) {
    const got = Number(u[0].run_correct);
    await sql().query('UPDATE sci_exam_prog SET best = GREATEST(best, $3), tries = tries + 1, run_idx = 0, run_correct = 0 WHERE student_id = $1 AND level = $2', [id, level, got]);
    finished = { level, correct: got, n, pct: pct_(got, n), pass: got * 100 >= PASS_PCT_ * n };
    await clearRow_(id);
    carNew = await maybeGiveCar_(id);
  }
  return Object.assign({ ok: true, correct, answer: q[2], finished, carNew }, await view_(id));
}
// やり直す(その難しさを1番から) { id, level }
async function handleSciExamRestart(body) {
  const id = String(body.id || '').trim();
  const level = String(body.level || '');
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  if (LEVELS_.indexOf(level) === -1) return { ok: false, error: 'bad_level' };
  await ensure_();
  await sql().query('UPDATE sci_exam_prog SET run_idx = 0, run_correct = 0 WHERE student_id = $1 AND level = $2', [id, level]);
  return Object.assign({ ok: true }, await view_(id));
}

// お年ダーマの次の問題：まだこの挑戦で出していない「まちがえた問題」から。なくなったら標準・応用から。
async function pickBossQ_(id, used) {
  const w = await sql().query('SELECT qkey FROM sci_exam_wrong WHERE student_id = $1', [id]);
  const usedSet = new Set(used);
  const wrong = w.map((x) => x.qkey).filter((k) => qOf_(k) && !usedSet.has(k));
  if (wrong.length) return wrong[Math.floor(Math.random() * wrong.length)];
  const rest = [];
  ['hyojun', 'ouyou'].forEach((lv) => POOL_[lv].forEach((q, i) => { const k = lv + ':' + i; if (!usedSet.has(k)) rest.push(k); }));
  return rest[Math.floor(Math.random() * rest.length)];
}
// お年ダーマに挑戦する(1日1回)
async function handleSciExamBossStart(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  await ensure_();
  const c = await clearRow_(id);
  if (!c.car_at) return { ok: false, error: 'not_cleared' };
  if (c.defeated_at) return { ok: false, error: 'defeated' };
  const t = today_();
  if (c.boss_day === t && !(id === '00001' && c.boss_failed)) return Object.assign({ ok: false, error: 'already_today' }, await view_(id));
  const first = await pickBossQ_(id, []);
  const u = await sql().query(`UPDATE sci_exam_clear SET boss_day = $2, boss_streak = 0, boss_failed = false, boss_cur = $3, boss_used = jsonb_build_array($3::text)
    WHERE student_id = $1 AND defeated_at IS NULL AND (boss_day IS DISTINCT FROM $2 OR ($4 AND boss_failed)) RETURNING student_id`, [id, t, first, id === '00001']);
  if (!u.length) return Object.assign({ ok: false, error: 'already_today' }, await view_(id));
  return Object.assign({ ok: true }, await view_(id));
}
// お年ダーマの問題に答える { id, key, choice }
async function handleSciExamBossAnswer(body) {
  const id = String(body.id || '').trim();
  const key = String(body.key || '');
  if (!id) return { ok: false, error: 'missing_id' };
  if (!open_(id)) return { ok: false, error: 'closed' };
  await ensure_();
  const c = await clearRow_(id);
  const t = today_();
  if (c.defeated_at || c.boss_day !== t || c.boss_failed || c.boss_cur !== key) return Object.assign({ ok: false, error: 'out_of_sync' }, await view_(id));
  const q = qOf_(key);
  if (!q) return { ok: false, error: 'bad_key' };
  const correct = String(body.choice) === String(q[2]);
  const streak = Number(c.boss_streak) || 0;
  if (!correct) {
    await sql().query('UPDATE sci_exam_clear SET boss_failed = true, boss_cur = NULL WHERE student_id = $1 AND boss_cur = $2', [id, key]);
    return Object.assign({ ok: true, correct: false, answer: q[2] }, await view_(id));
  }
  if (streak + 1 >= BOSS_STREAK_) {
    const u = await sql().query('UPDATE sci_exam_clear SET boss_streak = $3, boss_cur = NULL, defeated_at = now() WHERE student_id = $1 AND boss_cur = $2 AND defeated_at IS NULL RETURNING student_id', [id, key, streak + 1]);
    if (!u.length) return Object.assign({ ok: false, error: 'out_of_sync' }, await view_(id));
    const row = await findStudent(id);
    const items = Array.isArray(row && row.items) ? row.items.slice() : [];
    if (items.indexOf(AMULET_ITEM_) === -1) items.push(AMULET_ITEM_);
    const p = await sql().query('UPDATE students SET items = $2, points = points + $3 WHERE id = $1 RETURNING points', [id, JSON.stringify(items), BOSS_MP_]);
    try { await logShopPurchase_(id, row, '🧧お年ダーマ撃破（合格のお守り・お年玉' + BOSS_MP_ + 'MP）', 0); } catch (e) { }
    return Object.assign({ ok: true, correct: true, answer: q[2], defeated: true, points: p.length ? Number(p[0].points) : undefined, item: AMULET_ITEM_ }, await view_(id));
  }
  const used = Array.isArray(c.boss_used) ? c.boss_used : [];
  const next = await pickBossQ_(id, used);
  const u = await sql().query('UPDATE sci_exam_clear SET boss_streak = $3, boss_cur = $4, boss_used = boss_used || to_jsonb($4::text) WHERE student_id = $1 AND boss_cur = $2 RETURNING student_id', [id, key, streak + 1, next]);
  if (!u.length) return Object.assign({ ok: false, error: 'out_of_sync' }, await view_(id));
  return Object.assign({ ok: true, correct: true, answer: q[2] }, await view_(id));
}
// MPはもうふえない(2027-01-02〜)。古い画面から呼ばれても何もしない
async function handleSciExamReward() { return { ok: true, granted: 0, todayMp: 0, max: 0 }; }
// 先生(00001)のテスト用：{ id:'00001', reset:true } で全部消す
async function handleSciExamAdmin(body) {
  const id = String(body.id || '').trim();
  if (id !== '00001') return { ok: false, error: 'forbidden' };
  await ensure_();
  if (body.reset) {
    await sql().query('DELETE FROM sci_exam_prog WHERE student_id = $1', [id]);
    await sql().query('DELETE FROM sci_exam_wrong WHERE student_id = $1', [id]);
    await sql().query('DELETE FROM sci_exam_clear WHERE student_id = $1', [id]);
  }
  return Object.assign({ ok: true }, await view_(id));
}
module.exports = { handleSciExamStatus, handleSciExamReward, handleSciExamAnswer, handleSciExamRestart, handleSciExamBossStart, handleSciExamBossAnswer, handleSciExamAdmin };
