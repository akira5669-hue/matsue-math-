const crypto = require('crypto');
const { sql } = require('../db');
const { findStudent, trialExpired } = require('../students');
const { sha256Hex, dateKeyTokyo, todayScopedDailyFields } = require('../util');

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCK_SECONDS = 15 * 60;
// この日数以上ログインが無いと、次のログイン時にHP・MPを下げる(2026-10-31〜：5日でHP10、8日でMP100。それより少なければそのまま)。
const INACTIVE_HP_RESET_DAYS = 5;
const INACTIVE_MP_RESET_DAYS = 8;
const INACTIVE_HP_RESET_TO = 10;
const INACTIVE_MP_RESET_TO = 100;

async function getLoginAttempts(id) {
  const rows = await sql().query('SELECT attempts, locked_until FROM login_attempts WHERE student_id = $1', [id]);
  if (!rows.length) return { attempts: 0, lockedUntil: null };
  return { attempts: rows[0].attempts, lockedUntil: rows[0].locked_until ? new Date(rows[0].locked_until) : null };
}
async function recordFailedAttempt(id) {
  const { attempts } = await getLoginAttempts(id);
  const next = attempts + 1;
  const lockedUntil = next >= LOGIN_MAX_ATTEMPTS ? new Date(Date.now() + LOGIN_LOCK_SECONDS * 1000) : null;
  await sql().query(
    `INSERT INTO login_attempts (student_id, attempts, locked_until, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (student_id) DO UPDATE SET attempts = $2, locked_until = $3, updated_at = now()`,
    [id, next, lockedUntil]
  );
  return { attempts: next, lockedUntil };
}
async function clearLoginAttempts(id) {
  await sql().query('DELETE FROM login_attempts WHERE student_id = $1', [id]);
}

// GAS版handleLogin_の移植。ID_REASSIGN_NOTICES_(2026-07-28/29の重複ID事故の
// 一時的な案内)は、本番切替時点では対象者が全員新IDへ移行済みの想定のため移植しない。
async function handleLogin(body) {
  const id = String(body.id || '').trim();
  const password = String(body.password || '');
  if (!id || !password) return { ok: false, error: 'missing_fields' };

  const { attempts, lockedUntil } = await getLoginAttempts(id);
  if (lockedUntil && lockedUntil.getTime() > Date.now()) {
    return { ok: false, error: 'locked', retryAfterMinutes: Math.ceil((lockedUntil.getTime() - Date.now()) / 60000) };
  }

  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (!row.passwordHash) return { ok: false, error: isUnclaimed_(row) ? 'unclaimed' : 'no_password' };

  const hash = sha256Hex(password + row.salt);
  if (hash !== row.passwordHash) {
    const result = await recordFailedAttempt(id);
    if (result.lockedUntil) {
      return { ok: false, error: 'locked', retryAfterMinutes: Math.ceil(LOGIN_LOCK_SECONDS / 60) };
    }
    return { ok: false, error: 'wrong_password', attemptsRemaining: LOGIN_MAX_ATTEMPTS - result.attempts };
  }
  await clearLoginAttempts(id);
  if (trialExpired(row)) return { ok: false, error: 'trial_expired' };

  const now = new Date();
  // ログインしていない日数に応じたリセット(2026-10-26〜)：5日以上でHPが10、8日以上でMPが100(それより少なければそのまま)。
  let points = row.points;
  let hp = row.hp;
  let pointsReset = false;
  let hpReset = false;
  if (row.lastLogin) {
    const daysSince = Math.floor((now.getTime() - new Date(row.lastLogin).getTime()) / (1000 * 60 * 60 * 24));
    if (daysSince >= INACTIVE_HP_RESET_DAYS && (Number(hp) || 0) > INACTIVE_HP_RESET_TO) {
      hp = INACTIVE_HP_RESET_TO;
      hpReset = true;
    }
    if (daysSince >= INACTIVE_MP_RESET_DAYS && points > INACTIVE_MP_RESET_TO) {
      points = INACTIVE_MP_RESET_TO;
      pointsReset = true;
    }
  }
  await sql().query('UPDATE students SET last_login = $1, points = $2, hp = $3 WHERE id = $4', [now.toISOString(), points, hp, id]);

  return {
    ok: true, name: row.name, points, pointsReset, hpReset, inactiveHpResetDays: INACTIVE_HP_RESET_DAYS, inactiveMpResetDays: INACTIVE_MP_RESET_DAYS, inactiveHpResetTo: INACTIVE_HP_RESET_TO, inactiveMpResetTo: INACTIVE_MP_RESET_TO, level: row.level, exp: row.exp, scienceExp: row.scienceExp, grade: row.grade,
    prefectureCount: row.prefectureCount, prefectureLap: row.prefectureLap, avatar: row.avatar, pendingItems: [], apologyBonusAwarded: 0,
    items: row.items, rareCollected: row.rareCollected, rareDefeats: row.rareDefeats, thinkerMilestone: row.thinkerMilestone, hp,
    worldLap: row.worldLap, worldLapStartLevel: row.worldLapStartLevel, worldBossDefeated: row.worldBossDefeated, worldAllies: row.worldAllies,
    worldCountry: row.worldCountry, treasureItems: row.treasureItems, treasureRev: row.treasureRev, gemItems: row.gemItems,
    spellbooks: row.spellbooks, photoAvatarConsent: row.photoAvatarConsent,
    forceWithdrawNotice: !!row.forceWithdrawNotice,
    forceBlocked: !!row.forceBlocked,
    categoryRanks: row.categoryRanks, hpLoginBonusDate: row.hpLoginBonusDate,
    studyReportDate: row.studyReportDate, studyReportTotal: row.studyReportTotal, studyReportMinutesTotal: row.studyReportMinutesTotal,
    // 成功は一度きりの実績フラグ群。新しい端末で初めてログインした時にもここで
    // 届かないと、既に達成済みでも「未挑戦」扱いになってしまう(生徒からの
    // 実報告: 富士登山・お鉢巡り・イージーモードを達成済みなのに未達成に見える)。
    fujiSummitReached: !!row.fujiSummitReached,
    fujiStation: row.fujiStation, fujiLegStreak: row.fujiLegStreak, fujiTimeAttackStartedAt: row.fujiTimeAttackStartedAt,
    fujiDescentStation: row.fujiDescentStation, fujiDescentLegStreak: row.fujiDescentLegStreak,
    fujiDescentCompleted: !!row.fujiDescentCompleted,
    yushaSwordCount: row.yushaSwordCount, yushaSwordObtained: !!row.yushaSwordObtained,
    ohachiCompleted: !!row.ohachiCompleted, ohachiEasyCompleted: !!row.ohachiEasyCompleted,
    usaCrossingCompleted: !!row.usaCrossingCompleted, usaCrossingRun: row.usaCrossingRun || null, capitalQuizCorrectTotal: row.capitalQuizCorrectTotal, capitalQuizEasyCorrectTotal: row.capitalQuizEasyCorrectTotal,
    streak7TitleEarned: !!row.streak7TitleEarned, streak15TitleEarned: !!row.streak15TitleEarned, streak30TitleEarned: !!row.streak30TitleEarned,
    // ボン・ミスコの呪い・ゾンビ化(2026-11-12〜、ほかの端末でも続くように。バグ報告#20)
    cursed: !!row.cursed, zombified: !!row.zombified,
    wisdomSeedCount: row.wisdomSeedCount, wisdomFruitCount: row.wisdomFruitCount, effortSeedCount: row.effortSeedCount,
    usaLadyGiftPending: row.usaLadyGiftPending, diamondRingCount: row.diamondRingCount,
    ...todayScopedDailyFields(row),
  };
}

// 欠番の最小値から採番する(GAS版nextStudentId_と同じ方針)。挿入時にPRIMARY KEY
// 違反(23505)が起きたら、それ自体が「他のリクエストと衝突した」証拠なので、
// 採番からやり直す。これによりGAS版で実際に起きたキャッシュ遅延による重複ID事故が
// 構造的に起こり得なくなる(DBの一意制約が最終防衛線になる)。
async function nextStudentId() {
  const rows = await sql().query("SELECT id FROM students WHERE id ~ '^[0-9]{5}$'", []);
  const used = new Set(rows.map((r) => parseInt(r.id, 10)));
  let max = 0;
  used.forEach((n) => { if (n > max) max = n; });
  for (let i = 1; i <= max; i++) {
    if (!used.has(i)) return String(i).padStart(5, '0');
  }
  return String(max + 1).padStart(5, '0');
}

// 通信が不安定な環境で登録フォームを連打/再送信すると、その都度新しいIDが
// 量産されてしまう事故が多発した(例: 同一生徒名義で10分間に10件登録)。
// 同じ名前(空白を除いて比べる・学年は問わない)が既にいれば、作成せずに
// duplicate_nameを返す(IDそのものは他の生徒のプライバシーのため教えない。
// 先生に確認してもらう想定)。2026-11-04から「それでも作る」は廃止。
// 本当に同姓同名の別の生徒の場合は、先生がアカウントを用意する。
function normalizeStudentName_(name) {
  return String(name || '').replace(/[\s　]/g, '');
}
async function nameAlreadyRegistered_(name) {
  const n = normalizeStudentName_(name);
  if (!n) return false;
  const rows = await sql().query("SELECT 1 FROM students WHERE regexp_replace(name, '[[:space:]　]', '', 'g') = $1 LIMIT 1", [n]);
  return rows.length > 0;
}
// 新規登録画面の名前欄で、同じ名前がすでにあるかを確かめる。
async function handleCheckName(body) {
  return { ok: true, exists: await nameAlreadyRegistered_(body.name) };
}

// 2026-11-23〜 新規登録は禁止(先生の指示。IDを2つ以上作ってしまう生徒がいるため)。
// IDを忘れたときや新しく登録したいときは、齋藤先生に連絡してもらう(先生が体験IDを作って入塾で本登録にする)。
const REGISTER_CLOSED_ = true;
// 先生が用意した「空のID」(名前もパスワードもまだない行。scripts/reserve-ids.js で作る)を、
// 生徒本人がログイン画面の「はじめての人」で、名前・学年・パスワードを入れて使い始める(2026-12-16 先生の指示)。
function isUnclaimed_(row) { return !!row && !row.passwordHash && !String(row.name || '').trim(); }
async function claimReservedId_(body) {
  const id = String(body.claimId || '').trim();
  const name = String(body.name || '').trim();
  const grade = String(body.grade || '').trim();
  const guardian = String(body.guardian || '').trim();
  const password = String(body.password || '');
  if (!id || !name || !password) return { ok: false, error: 'missing_fields' };
  if (TRIAL_GRADES_.indexOf(grade) === -1) return { ok: false, error: 'invalid_grade' };
  if (!/^[A-Za-z0-9]{4}$/.test(password)) return { ok: false, error: 'invalid_password' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'claim_not_found' };
  if (!isUnclaimed_(row)) return { ok: false, error: 'claim_used' };
  if (await nameAlreadyRegistered_(name)) return { ok: false, error: 'duplicate_name' };
  const salt = crypto.randomUUID();
  const hash = sha256Hex(password + salt);
  // 同時に2人が同じIDを使おうとしても、先に入れた人だけが使えるように、まだ空のときだけ書きかえる
  const r = await sql().query(
    "UPDATE students SET name = $2, grade = $3, guardian = $4, password_hash = $5, salt = $6, last_login = now() WHERE id = $1 AND password_hash IS NULL AND COALESCE(TRIM(name), '') = '' RETURNING id, name",
    [id, name, grade, guardian, hash, salt]);
  if (!r.length) return { ok: false, error: 'claim_used' };
  return { ok: true, id: r[0].id, name: r[0].name };
}
async function handleRegister(body) {
  if (body && body.claimId) return claimReservedId_(body);
  if (REGISTER_CLOSED_) return { ok: false, error: 'register_closed' };
  const name = String(body.name || '').trim();
  const grade = String(body.grade || '').trim();
  const guardian = String(body.guardian || '').trim();
  const password = String(body.password || '');
  if (!name || !password) return { ok: false, error: 'missing_fields' };
  if (!/^[A-Za-z0-9]{4}$/.test(password)) return { ok: false, error: 'invalid_password' };

  // 同じ名前(空白を除いて同じ。学年は問わない)がすでにあれば作れない(2026-11-04〜。
  // 何度も作り直す人がいるため。以前の「それでも作る」(confirmDuplicate)は廃止)。
  if (await nameAlreadyRegistered_(name)) return { ok: false, error: 'duplicate_name' };

  const salt = crypto.randomUUID();
  const hash = sha256Hex(password + salt);
  const now = new Date().toISOString();

  for (let attempt = 0; attempt < 5; attempt++) {
    const id = await nextStudentId();
    try {
      await sql().query(
        `INSERT INTO students (id, name, password_hash, salt, created_at, grade, points, guardian, level, exp, last_login)
         VALUES ($1, $2, $3, $4, $5, $6, 0, $7, 1, 0, $5)`,
        [id, name, hash, salt, now, grade, guardian]
      );
      return { ok: true, id, name };
    } catch (e) {
      if (e && e.code === '23505') continue; // 他のリクエストと同じIDになった場合は採番し直す
      throw e;
    }
  }
  return { ok: false, error: 'internal_error' };
}

async function handleResetPassword(body) {
  const id = String(body.id || '').trim();
  const password = String(body.password || '');
  if (!id || !password) return { ok: false, error: 'missing_fields' };
  if (!/^[A-Za-z0-9]{4}$/.test(password)) return { ok: false, error: 'invalid_password' };

  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (isUnclaimed_(row)) return { ok: false, error: 'unclaimed' };
  if (row.passwordHash) return { ok: false, error: 'password_already_set' };

  const salt = crypto.randomUUID();
  const hash = sha256Hex(password + salt);
  await sql().query('UPDATE students SET password_hash = $1, salt = $2 WHERE id = $3', [hash, salt, id]);
  await clearLoginAttempts(id);
  return { ok: true, name: row.name };
}

async function handleCheckId(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: true, found: false };
  return { ok: true, found: true, hasPassword: !!row.passwordHash, name: row.name };
}

// ---- 体験ID(2026-11-17〜、先生の指示) ----
// 先生(00001)が作って渡す。体験期間は TRIAL_UNTIL_ まで(全部の機能が使える)。
// 入塾したら先生が「入塾にする」を押すと trial_until が消え、そのIDのまま(MP・レベルなども)使い続けられる。
const TRIAL_UNTIL_ = '2027-02-28';
const TRIAL_GRADES_ = ['小3', '小4', '小5', '小6', '中1', '中2', '中3'];
function isTeacher_(body) { return String(body.id || '').trim() === '00001'; }

async function handleTrialCreate(body) {
  if (!isTeacher_(body)) return { ok: false, error: 'forbidden' };
  const name = String(body.name || '').trim();
  const grade = String(body.grade || '').trim();
  const password = String(body.password || '');
  if (!name || !password) return { ok: false, error: 'missing_fields' };
  if (TRIAL_GRADES_.indexOf(grade) === -1) return { ok: false, error: 'invalid_grade' };
  if (!/^[A-Za-z0-9]{4}$/.test(password)) return { ok: false, error: 'invalid_password' };
  if (await nameAlreadyRegistered_(name)) return { ok: false, error: 'duplicate_name' };
  const salt = crypto.randomUUID();
  const hash = sha256Hex(password + salt);
  const now = new Date().toISOString();
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = await nextStudentId();
    try {
      await sql().query(
        `INSERT INTO students (id, name, password_hash, salt, created_at, grade, points, guardian, level, exp, last_login, trial_until)
         VALUES ($1, $2, $3, $4, $5, $6, 0, '', 1, 0, $5, $7)`,
        [id, name, hash, salt, now, grade, TRIAL_UNTIL_]
      );
      return { ok: true, id, name, grade, trialUntil: TRIAL_UNTIL_ };
    } catch (e) {
      if (e && e.code === '23505') continue;
      throw e;
    }
  }
  return { ok: false, error: 'internal_error' };
}

async function handleTrialList(body) {
  if (!isTeacher_(body)) return { ok: false, error: 'forbidden' };
  const rows = await sql().query(
    'SELECT id, name, grade, level, points, created_at, last_login, trial_until FROM students WHERE trial_until IS NOT NULL ORDER BY id', []);
  return { ok: true, list: rows.map((r) => ({ id: r.id, name: r.name, grade: r.grade || '', level: Number(r.level) || 1, points: Number(r.points) || 0, createdAt: r.created_at, lastLogin: r.last_login, trialUntil: r.trial_until })) };
}

async function handleTrialEnroll(body) {
  if (!isTeacher_(body)) return { ok: false, error: 'forbidden' };
  const target = String(body.target || '').trim();
  if (!target) return { ok: false, error: 'missing_id' };
  const rows = await sql().query('UPDATE students SET trial_until = NULL WHERE id = $1 AND trial_until IS NOT NULL RETURNING id, name', [target]);
  if (!rows.length) return { ok: false, error: 'not_found' };
  return { ok: true, id: rows[0].id, name: rows[0].name };
}

module.exports = {
  handleTrialCreate, handleTrialList, handleTrialEnroll,
  handleLogin, handleRegister, handleResetPassword, handleCheckId, handleCheckName,
  getLoginAttempts, recordFailedAttempt, clearLoginAttempts,
  LOGIN_MAX_ATTEMPTS, LOGIN_LOCK_SECONDS,
};
