// Vercelのスケジュール実行(vercel.jsonのcrons設定)から、毎日JST 0:00に1回だけ
// GETで叩かれるエンドポイント。努力の種(日次)を前日分、そして月が変わった
// 直後(JST日付が1日)であれば前月分の月次配布(賢さの種+読書いいねHP階層、
// チャレンジ問題正解数ランキングの賢さの実、勉強時間ランキングの努力の種)を
// まとめて自動実行する。00001による手動ボタンは、cronが失敗した場合の
// フォールバック/再実行用としてそのまま残してある(どちらも同じ
// distributed_atテーブルで二重配布を防ぐため、両方叩いても安全)。
const { dateKeyTokyo, previousDateKeyTokyo, previousMonthKeyTokyo } = require('../lib/util');
const { handleDistributeDailyEffortSeed, handleDistributeMonthlyEffortSeed } = require('../lib/handlers/effortSeedReward');
const { handleDistributeChallengeFruits } = require('../lib/handlers/challengeReward');
const { handleDistributeWisdomSeeds, handleSnapshotReadingHallOfFame } = require('../lib/handlers/reading');
const { handleTrimTreasureChests } = require('../lib/handlers/shop');
const { chargeAllRent_ } = require('../lib/handlers/myhome');

async function runSafely_(fn) {
  try {
    return await fn();
  } catch (e) {
    return { ok: false, error: 'internal_error', message: String((e && e.message) || e) };
  }
}

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers['authorization'] || '';
    if (auth !== `Bearer ${secret}`) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }
  }

  const now = new Date();
  const yesterdayDateKey = previousDateKeyTokyo(now);
  const todayDateKey = dateKeyTokyo(now);
  const isFirstOfMonth = todayDateKey.slice(-2) === '01';

  const results = {
    dailyEffortSeed: await runSafely_(() => handleDistributeDailyEffortSeed({ id: '00001', dateKey: yesterdayDateKey })),
  };

  // 📦 2027-01-01〜 宝箱は15個まで。こえている人を15個に減らす(1/1より前は何もしない)
  results.trimTreasureChests = await runSafely_(() => handleTrimTreasureChests());
  // 🔑 マイホームの賃貸：毎月1日に家賃(値段の1/100)を引き落とす。その月にまだ払っていない人だけなので、毎日呼んでも1か月1回(2026-12-27 先生の指示)
  results.myhomeRent = await runSafely_(() => chargeAllRent_());
  // 🚙日本一周ドライブのレンタカーを自動更新(毎日5MP。足りなければ東京からやり直し)
  results.driveRental = await runSafely_(() => require('../lib/handlers/drive').chargeDriveRentals_());

  if (isFirstOfMonth) {
    const prevMonthKey = previousMonthKeyTokyo(now);
    results.monthlyEffortSeed = await runSafely_(() => handleDistributeMonthlyEffortSeed({ id: '00001', monthKey: prevMonthKey }));
    results.challengeFruits = await runSafely_(() => handleDistributeChallengeFruits({ id: '00001', monthKey: prevMonthKey }));
    results.wisdomSeeds = await runSafely_(() => handleDistributeWisdomSeeds({ id: '00001', monthKey: prevMonthKey }));
    // 読書ランキング(冊数)の歴代上位3人を保存する。
    results.readingHallOfFame = await runSafely_(() => handleSnapshotReadingHallOfFame({ monthKey: prevMonthKey }));
    // 🥋 ことば大師範(4つ全部師範)に毎月10MP(2027-01-01 先生の指示)
    results.dojoMasters = await runSafely_(() => require('../lib/handlers/dojo').payDojoMastersMonthly_());
    // 🥋 入門している人から今月の入門料100MPを自動で引き落とす(2027-01-01 先生の指示)
    results.dojoCharge = await runSafely_(() => require('../lib/handlers/dojo').chargeDojoMembersMonthly_());
  }

  // 🎓 2027-03-01：全員の学年を1つ上げる(1回だけ。中3→表示は高1)。月の配布(学年で分ける)のあとに行う。
  results.gradePromotion = await runSafely_(() => require('../lib/gradeLabel').promoteGradesIfDue());

  res.status(200).json({ ok: true, now: now.toISOString(), yesterdayDateKey, isFirstOfMonth, results });
};
