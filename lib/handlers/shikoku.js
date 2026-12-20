const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

// 🙏四国88ヶ所めぐり(2026-12-26〜2027-01-07。先生00001はいつでも)。2026-12-13 先生の指示。
// ・自分の学年の算数(数学)と理科がランダムに出る。5問連続正解で次の札所へ(1番→88番。12/21に10→5)。
// ・88番のあとに最後のボス「アキラメソーダ」。30問連続正解で撃破すると「賢者の杖」。
// ・めぐれるのは1回だけ(ボスを倒したらおしまい)。参加は無料。
// ・まちがえると連続が0にもどる(HP-1はクライアントで)。
// ・札所に着いたときの+1MP・国をまわりきったときの宝箱は、ここが返す arrived / provinceDone を見てクライアントで入れる
//   (サーバーで1回しか進まないので、ごほうびが二重にならない)。
const SHIKOKU_START_ = '2026-12-26';
const SHIKOKU_END_ = '2027-01-07';
const PER_TEMPLE_ = 5; // 2026-12-21 先生の指示で10→5
const BOSS_STREAK_ = 30;
const STAFF_ITEM_ = 'kenjaStaff';
// 国の最後の札所(阿波23・土佐39・伊予65・讃岐88)
const PROVINCE_LAST_ = [23, 39, 65, 88];

function isOpen_(id) {
  if (id === '00001') return true;
  const today = dateKeyTokyo(new Date());
  return today >= SHIKOKU_START_ && today <= SHIKOKU_END_;
}

let tablesReady = null;
function ensureTables_() {
  if (!tablesReady) {
    tablesReady = sql().query(`CREATE TABLE IF NOT EXISTS shikoku_progress (
      student_id TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0,
      boss_streak INTEGER NOT NULL DEFAULT 0, boss_best INTEGER NOT NULL DEFAULT 0, boss_defeated_at TIMESTAMPTZ,
      correct_total INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`, [])
      .then(() => sql().query('ALTER TABLE shikoku_progress ADD COLUMN IF NOT EXISTS gacha_used INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS yuru_used INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS ufo_used INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS basket_used INTEGER NOT NULL DEFAULT 0', []))
      .catch((e) => { tablesReady = null; throw e; });
  }
  return tablesReady;
}

async function getProgress_(id) {
  await sql().query('INSERT INTO shikoku_progress (student_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  const r = (await sql().query('SELECT n, streak, boss_streak, boss_best, boss_defeated_at, correct_total, seq FROM shikoku_progress WHERE student_id = $1', [id]))[0];
  return {
    n: Number(r.n) || 0, streak: Number(r.streak) || 0, bossStreak: Number(r.boss_streak) || 0, bossBest: Number(r.boss_best) || 0,
    bossDefeated: !!r.boss_defeated_at, correctTotal: Number(r.correct_total) || 0, seq: Number(r.seq) || 0,
  };
}
function view_(p) {
  return { n: p.n, streak: p.streak, bossStreak: p.bossStreak, bossBest: p.bossBest, bossDefeated: p.bossDefeated, perTemple: PER_TEMPLE_, bossNeed: BOSS_STREAK_ };
}

// 🎁 国をまわりきったごほうび(2026-12-21 先生の指示。前は宝箱)：国ごとに1つ。
//   阿波(23番)→🕹️アームユルユルUFOキャッチャー1回 / 土佐(39番)→🛸超高速UFOキャッチャー1回 /
//   伊予(65番)→🗾日本のごほうびガチャ1回 / 讃岐(88番)→🏀バスケ1回(バスケはこれから作る。回数だけ先に数えておく)。
// 使った回数は shikoku_progress の *_used。期間(1/7)が終わっても使える。
const BONUS_KINDS_ = { yuru: { col: 'yuru_used', at: 23 }, ufo: { col: 'ufo_used', at: 39 }, gacha: { col: 'gacha_used', at: 65 }, basket: { col: 'basket_used', at: 88 } };
async function bonusLeft(id) {
  await ensureTables_();
  const r = await sql().query('SELECT n, gacha_used, yuru_used, ufo_used, basket_used FROM shikoku_progress WHERE student_id = $1', [id]);
  const out = { yuru: 0, ufo: 0, gacha: 0, basket: 0 };
  if (!r.length) return out;
  const n = Number(r[0].n) || 0;
  for (const kind in BONUS_KINDS_) { const b = BONUS_KINDS_[kind]; out[kind] = Math.max(0, (n >= b.at ? 1 : 0) - (Number(r[0][b.col]) || 0)); }
  return out;
}
// 1回使う(同時に押しても、もらった回数より多く使えないように1つの文で)。使えたら true
async function takeBonus(id, kind) {
  const b = BONUS_KINDS_[kind];
  if (!b) return false;
  await ensureTables_();
  const r = await sql().query('UPDATE shikoku_progress SET ' + b.col + ' = ' + b.col + ' + 1 WHERE student_id = $1 AND n >= $2 AND ' + b.col + ' < 1 RETURNING student_id', [id, b.at]);
  return r.length > 0;
}
async function refundBonus(id, kind) {
  const b = BONUS_KINDS_[kind];
  if (b) await sql().query('UPDATE shikoku_progress SET ' + b.col + ' = GREATEST(0, ' + b.col + ' - 1) WHERE student_id = $1', [id]);
}
// 🗾日本のごほうびガチャ：アメリカ横断のごほうびガチャと同じ中身・同じ確率(usaCrossing.js)。先生(00001)は何回でも。
async function handleShikokuGacha(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const usa = require('./usaCrossing');
  if (id !== '00001' && !(await takeBonus(id, 'gacha'))) return { ok: false, error: 'no_spins' };
  const prize = usa.pickUsaGachaPrize_();
  let seedKind = null, dsCount = null;
  if (prize === 'seed') {
    const pick = usa.pickGachaSeed_();
    seedKind = pick.kind;
    await sql().query('UPDATE students SET ' + pick.column + ' = ' + pick.column + ' + 1 WHERE id = $1', [id]);
  } else if (prize === 'dragonSword') {
    const d = await sql().query('UPDATE students SET dragon_sword_count = dragon_sword_count + 1 WHERE id = $1 RETURNING dragon_sword_count', [id]);
    dsCount = d.length ? Number(d[0].dragon_sword_count) : null;
  }
  return { ok: true, prize, seedKind, dragonSwordCount: dsCount, bonus: await bonusLeft(id) };
}

async function handleShikokuStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTables_();
  const p = await getProgress_(id);
  return Object.assign({ ok: true, open: isOpen_(id), start: SHIKOKU_START_, end: SHIKOKU_END_, bonus: await bonusLeft(id) }, view_(p));
}

// 1問答えるたびに呼ぶ。{ id, correct }
async function handleShikokuAnswer(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!isOpen_(id)) return { ok: false, error: 'closed' };
  await ensureTables_();
  const correct = !!body.correct;
  for (let attempt = 0; attempt < 4; attempt++) {
    const p = await getProgress_(id);
    if (p.bossDefeated) return Object.assign({ ok: true, done: true }, view_(p));
    let arrived = 0, provinceDone = -1, bossDefeated = false;
    if (p.n < 88) {
      if (correct) {
        p.streak++;
        if (p.streak >= PER_TEMPLE_) { p.n++; p.streak = 0; arrived = p.n; provinceDone = PROVINCE_LAST_.indexOf(p.n); }
      } else p.streak = 0;
    } else {
      if (correct) {
        p.bossStreak++;
        if (p.bossStreak > p.bossBest) p.bossBest = p.bossStreak;
        if (p.bossStreak >= BOSS_STREAK_) bossDefeated = true;
      } else p.bossStreak = 0;
    }
    const upd = await sql().query(
      `UPDATE shikoku_progress SET n = $2, streak = $3, boss_streak = $4, boss_best = $5, correct_total = correct_total + $6,
         boss_defeated_at = CASE WHEN $7 THEN now() ELSE boss_defeated_at END, seq = seq + 1, updated_at = now()
       WHERE student_id = $1 AND seq = $8 RETURNING seq`,
      [id, p.n, p.streak, p.bossStreak, p.bossBest, correct ? 1 : 0, bossDefeated, p.seq]);
    if (!upd.length) continue; // ほかの端末と同時に答えた：読み直してやり直す
    // 2026-12-21：四国でもレベルが上がる(経験値は端末で足す)。正解を logged_correct_count に数えて、同期の経験値の上限で戻されないようにする。
    if (correct) await sql().query('UPDATE students SET logged_correct_count = COALESCE(logged_correct_count, 0) + 1 WHERE id = $1', [id]);
    if (bossDefeated) {
      p.bossDefeated = true;
      // 賢者の杖をアイテムに入れる(クライアントでも入れるが、サーバーでも入れておく)
      const row = await findStudent(id);
      const items = Array.isArray(row && row.items) ? row.items.slice() : [];
      if (items.indexOf(STAFF_ITEM_) === -1) {
        items.push(STAFF_ITEM_);
        await sql().query('UPDATE students SET items = $2 WHERE id = $1', [id, JSON.stringify(items)]);
      }
    }
    return Object.assign({ ok: true, arrived, provinceDone, bossDefeatedNow: bossDefeated, bonus: provinceDone >= 0 ? await bonusLeft(id) : undefined }, view_(p));
  }
  return { ok: false, error: 'busy' };
}

// 先生(00001)のテスト用：進み具合を変える { id:'00001', set: n } または { reset: true }
async function handleShikokuAdmin(body) {
  const id = String(body.id || '').trim();
  if (id !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTables_();
  await getProgress_(id);
  if (body.reset) {
    await sql().query('UPDATE shikoku_progress SET n = 0, streak = 0, boss_streak = 0, boss_best = 0, boss_defeated_at = NULL, seq = seq + 1 WHERE student_id = $1', [id]);
  } else {
    const n = Math.max(0, Math.min(88, Math.floor(Number(body.set)) || 0));
    await sql().query('UPDATE shikoku_progress SET n = $2, streak = 0, boss_streak = CASE WHEN $3 THEN $4 ELSE 0 END, seq = seq + 1 WHERE student_id = $1', [id, n, !!body.bossNear, BOSS_STREAK_ - 1]);
  }
  return handleShikokuStatus({ id });
}

module.exports = { handleShikokuStatus, handleShikokuAnswer, handleShikokuAdmin, handleShikokuGacha, bonusLeft, takeBonus, refundBonus };
