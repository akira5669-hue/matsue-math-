const { put, del } = require('@vercel/blob');
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo, monthKeyTokyo, mondayKeyTokyo } = require('../util');
const {
  TEST_PHOTO_RETENTION_DAYS, PENA_TEST_MP_PER_SHEET, PENA_TEST_DAILY_CAP_MP,
  RANKING_TEST_TIERS, RANKING_TEST_BLOCKED_GRADES, HYAKUMASU_MP, HYAKUMASU_ALLOWED_GRADES,
  CHALLENGE_TEST_TIERS, TEST_PHOTO_TYPES, WEEKLY_LIMITED_TEST_TYPES, weeklySubmitLimitForTestType,
  PROOF_TEST_MP, PROOF_TEST_ALLOWED_GRADES, PROOF_TEST_DEADLINE, RANKING_TEST_RETENTION_DAYS,
  TEIKI_TEST_TIERS, TEIKI_TEST_LEGACY_TIERS, TEIKI_TEST_TYPES, TEIKI_TEST_TERM_, TEIKI_TEST_RETENTION_DAYS,
} = require('../testPhotoConfig');

// 定期テスト(数学・理科)の提出記録。1回の定期テスト(term)・教科ごとに1人1回。写真が消えても記録は残す。
let teikiReady_ = null;
function ensureTeikiTable_() {
  if (!teikiReady_) {
    teikiReady_ = sql().query('CREATE TABLE IF NOT EXISTS teiki_test_submits (student_id TEXT NOT NULL, test_type TEXT NOT NULL, term TEXT NOT NULL, tier TEXT, mp INTEGER NOT NULL DEFAULT 0, ts TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (student_id, test_type, term))', [])
      // 平均点(書かなくてもよい。平均点を出さない中学もある。2026-12-01 先生の指示)
      .then(() => sql().query('ALTER TABLE teiki_test_submits ADD COLUMN IF NOT EXISTS avg_score NUMERIC', []))
      // 5点きざみになる前(10点きざみ)に出した人の再提出(2026-12-02 先生の指示)。前の記録を残しておく
      .then(() => sql().query('ALTER TABLE teiki_test_submits ADD COLUMN IF NOT EXISTS prev_tier TEXT, ADD COLUMN IF NOT EXISTS prev_mp INTEGER, ADD COLUMN IF NOT EXISTS prev_avg NUMERIC', []))
      .catch((e) => { teikiReady_ = null; throw e; });
  }
  return teikiReady_;
}
async function handleTeikiTestStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTeikiTable_();
  const rows = await sql().query('SELECT test_type, tier, mp, avg_score FROM teiki_test_submits WHERE student_id = $1 AND term = $2', [id, TEIKI_TEST_TERM_]);
  const done = {};
  const legacy = TEIKI_TEST_LEGACY_TIERS.map((t) => t.id);
  rows.forEach((r) => { done[r.test_type] = { tier: r.tier, mp: Number(r.mp) || 0, avg: r.avg_score != null ? Number(r.avg_score) : null, resubmit: legacy.includes(r.tier) }; });
  // 今月の数学ランキングテストを出したかどうか(出したあとも画面で何回も出せるように見えていた。2026-12-03 バグ報告#131)
  let ranking = null;
  const st = await sql().query('SELECT last_ranking_test_month FROM students WHERE id = $1', [id]);
  if (st.length && st[0].last_ranking_test_month === monthKeyTokyo(new Date())) {
    const ph = await sql().query("SELECT score_tier, points_awarded, ts FROM test_photos WHERE student_id = $1 AND test_type = 'ranking' ORDER BY ts DESC LIMIT 1", [id]);
    ranking = ph.length ? { tier: ph[0].score_tier, mp: Number(ph[0].points_awarded) || 0, ts: ph[0].ts } : { tier: null, mp: 0, ts: null };
  }
  // 告知で「もう○人が提出・合計○MP」と出すため(2026-12-05 先生の指示：提出をよびかける)
  const all = await sql().query('SELECT COUNT(DISTINCT student_id)::int AS n, COALESCE(SUM(mp), 0)::int AS mp FROM teiki_test_submits WHERE term = $1', [TEIKI_TEST_TERM_]);
  return { ok: true, term: TEIKI_TEST_TERM_, done, ranking, submitted: Number(all[0].n) || 0, submittedMp: Number(all[0].mp) || 0 };
}
const { recordRankingSubmission } = require('./rankingReview');

// 100マス計算で1分(60秒)以内のタイムを出すと、なんでも屋「すばやさの種」が
// 1個もらえる(2026-10-05〜)。
const HYAKUMASU_SPEED_SEED_TIME_SECONDS = 60;

// チャレンジ問題ランキング(月間)の、月ごと・学年ごとの上限。{ 'YYYY-MM': { 学年: 上限 } }
const CHALLENGE_MONTH_CAPS = { '2026-11': { '中1': 3 } };

async function sumPenaPointsToday(id, today) {
  const rows = await sql().query(
    "SELECT points_awarded, ts FROM test_photos WHERE student_id = $1 AND test_type = 'pena'",
    [id]
  );
  let sum = 0;
  for (const r of rows) {
    if (dateKeyTokyo(new Date(r.ts)) !== today) continue;
    sum += Number(r.points_awarded) || 0;
  }
  return sum;
}

async function countSubmittedTestPhotoThisWeek(id, testType, weekKey) {
  const rows = await sql().query('SELECT ts FROM test_photos WHERE student_id = $1 AND test_type = $2', [id, testType]);
  let count = 0;
  for (const r of rows) {
    if (mondayKeyTokyo(new Date(r.ts)) === weekKey) count++;
  }
  return count;
}

// 期限切れ(TEST_PHOTO_RETENTION_DAYS経過)の提出をBlob・テーブル両方から削除する。
// 定期実行の仕組みを別途用意せず、提出のたびに毎回チェックする遅延クリーンアップ方式
// (GAS版cleanupExpiredTestPhotos_と同じ方針)。
async function cleanupExpiredTestPhotos() {
  const rows = await sql().query('SELECT id, drive_file_id FROM test_photos WHERE expires_at < now()', []);
  for (const r of rows) {
    if (r.drive_file_id) {
      try { await del(r.drive_file_id); } catch (e) { /* 削除失敗は無視して続行 */ }
    }
  }
  if (rows.length) {
    const ids = rows.map((r) => r.id);
    await sql().query(`DELETE FROM test_photos WHERE id = ANY($1)`, [ids]);
  }
}

async function handleSubmitTestPhoto(body) {
  const id = String(body.id || '').trim();
  const testType = String(body.testType || '').trim();
  const scoreTier = String(body.scoreTier || '').trim();
  const imageBase64 = body.imageBase64;
  let mimeType = String(body.mimeType || 'image/jpeg').trim();
  if (!id || !imageBase64 || !TEST_PHOTO_TYPES.includes(testType)) {
    return { ok: false, error: 'missing_fields' };
  }
  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') mimeType = 'image/jpeg';

  let timeSeconds = null;
  if (testType === 'hyakuMasu') {
    timeSeconds = Math.floor(Number(body.timeSeconds));
    if (!Number.isFinite(timeSeconds) || timeSeconds <= 0 || timeSeconds > 5999) {
      return { ok: false, error: 'missing_fields' };
    }
  }

  let tier = null;
  if (testType === 'ranking') {
    tier = RANKING_TEST_TIERS.find((t) => t.id === scoreTier) || null;
  } else if (testType === 'challenge') {
    tier = CHALLENGE_TEST_TIERS.find((t) => t.id === scoreTier) || null;
    if (!tier) return { ok: false, error: 'missing_fields' };
  } else if (TEIKI_TEST_TYPES.includes(testType)) {
    tier = TEIKI_TEST_TIERS.find((t) => t.id === scoreTier) || null;
    if (!tier) return { ok: false, error: 'missing_fields' };
  }

  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  // 00001はAI解説を試すため、学年・月1回の制限なしで提出できる。
  const isAdminTester = id === '00001';
  if (testType === 'ranking' && RANKING_TEST_BLOCKED_GRADES.includes(row.grade) && !isAdminTester) {
    return { ok: false, error: 'elementary_not_allowed' };
  }
  if (testType === 'hyakuMasu' && !HYAKUMASU_ALLOWED_GRADES.includes(row.grade)) {
    return { ok: false, error: 'grade_not_allowed' };
  }
  if (testType === 'proof') {
    if (!PROOF_TEST_ALLOWED_GRADES.includes(row.grade) && id !== '00001') return { ok: false, error: 'grade_not_allowed' };
    if (dateKeyTokyo(new Date()) > PROOF_TEST_DEADLINE) return { ok: false, error: 'submission_closed' };
  }
  const currentMonth = monthKeyTokyo(new Date());
  if (testType === 'ranking' && row.lastRankingTestMonth === currentMonth && !isAdminTester) {
    return { ok: false, error: 'already_submitted_this_month' };
  }
  if (testType === 'proof' && row.lastProofTestMonth === currentMonth) {
    return { ok: false, error: 'already_submitted_this_month' };
  }
  let teikiResubmit = false;
  if (TEIKI_TEST_TYPES.includes(testType)) {
    if (String(row.grade || '').charAt(0) !== '中' && !isAdminTester) return { ok: false, error: 'grade_not_allowed' };
    await ensureTeikiTable_();
    // 先に記録を入れて二重提出を防ぐ(写真の保存に失敗したら消す)
    // 平均点は書かなくてもMPは同じ。書いてあれば0〜100の数(小数第1位まで)だけ受け取る
    const avgRaw = body.avgScore;
    const avgNum = (avgRaw === undefined || avgRaw === null || String(avgRaw).trim() === '') ? null : Number(avgRaw);
    const avgScore = (avgNum != null && Number.isFinite(avgNum) && avgNum >= 0 && avgNum <= 100) ? Math.round(avgNum * 10) / 10 : null;
    // 10点きざみ(前の分け方)で出した人だけ、5点きざみでもう一度出せる。MPももう一度入る(2026-12-02 先生の指示)
    const got = await sql().query(
      'INSERT INTO teiki_test_submits AS t (student_id, test_type, term, tier, mp, avg_score) VALUES ($1, $2, $3, $4, $5, $6) '
      + 'ON CONFLICT (student_id, test_type, term) DO UPDATE SET tier = EXCLUDED.tier, mp = EXCLUDED.mp, avg_score = EXCLUDED.avg_score, ts = now(), prev_tier = t.tier, prev_mp = t.mp, prev_avg = t.avg_score '
      + 'WHERE t.tier = ANY($7::text[]) RETURNING term, prev_tier',
      [id, testType, TEIKI_TEST_TERM_, tier.id, tier.mp, avgScore, TEIKI_TEST_LEGACY_TIERS.map((t) => t.id)]);
    if (!got.length) return { ok: false, error: 'already_submitted_this_term' };
    teikiResubmit = !!got[0].prev_tier;
  }
  const currentWeek = mondayKeyTokyo(new Date());
  if (WEEKLY_LIMITED_TEST_TYPES.includes(testType)) {
    const weeklyLimit = weeklySubmitLimitForTestType(testType, row.grade);
    if (await countSubmittedTestPhotoThisWeek(id, testType, currentWeek) >= weeklyLimit) {
      return { ok: false, error: 'already_submitted_this_week' };
    }
  }

  const bytes = Buffer.from(imageBase64, 'base64');
  const ext = mimeType === 'image/png' ? '.png' : '.jpg';
  const pathname = `test-photos/${id}_${Date.now()}${ext}`;
  let blob;
  try {
    blob = await put(pathname, bytes, { access: 'private', contentType: mimeType, addRandomSuffix: true });
  } catch (e) {
    if (TEIKI_TEST_TYPES.includes(testType)) {
      // 写真を保存できなかったら、出す前にもどす(再提出なら前の記録にもどす)
      if (teikiResubmit) await sql().query('UPDATE teiki_test_submits SET tier = prev_tier, mp = prev_mp, avg_score = prev_avg, prev_tier = NULL, prev_mp = NULL, prev_avg = NULL WHERE student_id = $1 AND test_type = $2 AND term = $3', [id, testType, TEIKI_TEST_TERM_]).catch(() => {});
      else await sql().query('DELETE FROM teiki_test_submits WHERE student_id = $1 AND test_type = $2 AND term = $3', [id, testType, TEIKI_TEST_TERM_]).catch(() => {});
    }
    throw e;
  }

  let pointsAwarded = 0;
  let tierUsed = '';
  let newSpeedSeedCount = null;
  const sets = [];
  const values = [];
  function set(col, val) { values.push(val); sets.push(`${col} = $${values.length}`); }

  if (testType === 'ranking') {
    if (tier) { pointsAwarded = tier.mp; tierUsed = tier.id; }
    set('last_ranking_test_month', currentMonth);
  } else if (testType === 'challenge') {
    pointsAwarded = tier.mp;
    tierUsed = tier.id;
    set('challenge_correct_total', (row.challengeCorrectTotal || 0) + tier.count);
    // チャレンジ問題正解数ランキングは2026-10〜月間集計に変更(賢さの実の月次配布の
    // 対象にするため)。月が変わったら0から数え直す(points_today_calc等と同じ
    // 「月キーが今月と違えば0扱い」の方式)。
    const monthKeyNow = monthKeyTokyo(new Date());
    const prevMonthTotal = row.challengeMonthKey === monthKeyNow ? (row.challengeMonthTotal || 0) : 0;
    set('challenge_month_key', monthKeyNow);
    // その月のチャレンジ問題が3問しかない学年は、月間の数を上限で止める(2026-11は中1が3問まで。先生の指示)。
    const monthCap = (CHALLENGE_MONTH_CAPS[monthKeyNow] || {})[row.grade];
    const nextMonthTotal = prevMonthTotal + tier.count;
    set('challenge_month_total', monthCap ? Math.min(monthCap, nextMonthTotal) : nextMonthTotal);
  } else if (testType === 'hyakuMasu') {
    pointsAwarded = HYAKUMASU_MP;
    // 100マス計算で1分(60秒)以内のタイムを出すと、なんでも屋「すばやさの種」が
    // 1個もらえる(2026-10-05〜、購入以外の入手経路として追加)。
    if (timeSeconds <= HYAKUMASU_SPEED_SEED_TIME_SECONDS) {
      newSpeedSeedCount = (row.speedSeedCount || 0) + 1;
      set('speed_seed_count', newSpeedSeedCount);
    }
  } else if (TEIKI_TEST_TYPES.includes(testType)) {
    pointsAwarded = tier.mp;
    tierUsed = tier.id;
  } else if (testType === 'proof') {
    pointsAwarded = PROOF_TEST_MP;
    set('last_proof_test_month', currentMonth);
  } else {
    const today = dateKeyTokyo(new Date());
    const todayTotal = await sumPenaPointsToday(id, today);
    pointsAwarded = Math.max(0, Math.min(PENA_TEST_MP_PER_SHEET, PENA_TEST_DAILY_CAP_MP - todayTotal));
  }

  const newTotalPoints = row.points + pointsAwarded;
  if (pointsAwarded > 0) set('points', newTotalPoints);

  if (sets.length) {
    values.push(id);
    await sql().query(`UPDATE students SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
  }

  const retentionDays = testType === 'ranking' ? RANKING_TEST_RETENTION_DAYS : TEIKI_TEST_TYPES.includes(testType) ? TEIKI_TEST_RETENTION_DAYS : TEST_PHOTO_RETENTION_DAYS;
  const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);
  const insPhoto = await sql().query(
    'INSERT INTO test_photos (ts, student_id, name, test_type, score_tier, points_awarded, drive_file_id, expires_at) VALUES (now(), $1, $2, $3, $4, $5, $6, $7) RETURNING id',
    [id, row.name, testType, tierUsed, pointsAwarded, blob.url, expiresAt.toISOString()]
  );
  if (testType === 'ranking') {
    // 先生の解説・直しの提出用に残す(失敗しても提出自体は成功扱い)。
    try { await recordRankingSubmission(insPhoto[0].id, row, tierUsed, blob.url); } catch (e) { console.error('ranking review record failed', e); }
  }
  const photoId = insPhoto[0] ? String(insPhoto[0].id) : null;

  if (testType === 'hyakuMasu') {
    await sql().query(
      'INSERT INTO hyakumasu_times (ts, student_id, name, grade, week_key, time_seconds) VALUES (now(), $1, $2, $3, $4, $5)',
      [id, row.name, row.grade, currentWeek, timeSeconds]
    );
  }

  const result = { ok: true, pointsAwarded, newTotalPoints, photoId };
  if (teikiResubmit) result.resubmit = true;
  if (newSpeedSeedCount !== null) result.speedSeedCount = newSpeedSeedCount;
  cleanupExpiredTestPhotos().catch((e) => console.error('cleanup failed', e)); // 応答は待たない
  return result;
}

// 先生(00001)用：定期テスト(数学・理科)の提出の集計。学年ごとの中学生の人数と、提出した人の一覧。
async function handleTeikiTestStats(body) {
  if (String(body.id || '').trim() !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTeikiTable_();
  const subs = await sql().query(
    "SELECT t.student_id, t.test_type, t.tier, t.mp, t.avg_score, t.prev_tier, t.ts, s.name, s.grade FROM teiki_test_submits t LEFT JOIN students s ON s.id = t.student_id WHERE t.term = $1 ORDER BY t.ts DESC",
    [TEIKI_TEST_TERM_]
  );
  const grades = await sql().query("SELECT grade, count(*)::int AS n FROM students WHERE grade LIKE '中%' AND id <> '00001' GROUP BY grade", []);
  const gradeCounts = {};
  grades.forEach((g) => { gradeCounts[g.grade] = Number(g.n) || 0; });
  return {
    ok: true, term: TEIKI_TEST_TERM_, gradeCounts,
    tiers: TEIKI_TEST_TIERS.map((t) => ({ id: t.id, label: t.label, mp: t.mp })),
    legacyTiers: TEIKI_TEST_LEGACY_TIERS.map((t) => ({ id: t.id, label: t.label, mp: t.mp })),
    submissions: subs.map((r) => ({ id: r.student_id, name: r.name || '(退会)', grade: r.grade || '', type: r.test_type, tier: r.tier, mp: Number(r.mp) || 0, avg: r.avg_score != null ? Number(r.avg_score) : null, prevTier: r.prev_tier || null, ts: r.ts })),
  };
}

module.exports = { handleSubmitTestPhoto, handleTeikiTestStatus, handleTeikiTestStats };
