// テスト提出(ペナテスト/抜き打ちテスト/ランキングテスト/100マス計算/チャレンジ問題)の
// 設定。GAS版Code.gsの各定数と同じ内容。
const TEST_PHOTO_RETENTION_DAYS = 21;
const PENA_TEST_MP_PER_SHEET = 30;
const PENA_TEST_DAILY_CAP_MP = 30;
const RANKING_TEST_TIERS = [
  { id: '100', label: '100点', mp: 500 },
  { id: '90s', label: '90点台', mp: 400 },
  { id: '80s', label: '80点台', mp: 300 },
  { id: '70s', label: '70点台', mp: 200 },
  // 2026-10-27〜：60点台=100MP、60点未満も全員50MP。
  { id: '60s', label: '60点台', mp: 100 },
  { id: 'under60', label: '60点未満', mp: 50 },
];
// ランキングテストの写真は解説・直しの確認に使うので長めに残す。
const RANKING_TEST_RETENTION_DAYS = 90;
const RANKING_TEST_BLOCKED_GRADES = ['小3', '小4', '小5', '小6'];
const HYAKUMASU_MP = 20;
const HYAKUMASU_ALLOWED_GRADES = ['小4', '小5', '小6'];
const CHALLENGE_TEST_TIERS = [
  { id: '3plus', label: '3問以上正解', mp: 30, count: 3 },
  { id: '2', label: '2問正解', mp: 20, count: 2 },
  { id: '1', label: '1問正解', mp: 10, count: 1 },
];
const CHALLENGE_WEEKLY_LIMIT_ELEMENTARY = 1;
const CHALLENGE_WEEKLY_LIMIT_MIDDLE = 3;
const HYAKUMASU_WEEKLY_LIMIT = 1;
// 証明の問題(2026-09-19に配布した中2限定の1回きりの問題)満点提出。
// 2026-09-26を過ぎたら提出画面自体を表示しない(client側でも同じ日付を見て隠す)。
const PROOF_TEST_MP = 500;
const PROOF_TEST_ALLOWED_GRADES = ['中2'];
const PROOF_TEST_DEADLINE = '2026-09-26';
// 📝定期テスト(数学・理科)の提出(2026-12-01 先生の指示)。中学生だけ。教科ごとに1回の定期テストにつき1回。
// 今回は「2学期の期末テスト(2学期制の生徒は2学期の中間テスト)」。次のテストのときは TEIKI_TEST_TERM_ と文を変える。
const TEIKI_TEST_TIERS = [
  { id: '100', label: '100点', mp: 500 },
  { id: '90s', label: '90点台', mp: 300 },
  { id: '80s', label: '80点台', mp: 250 },
  { id: '70s', label: '70点台', mp: 200 },
  { id: '60s', label: '60点台', mp: 150 },
  { id: 'under60', label: '60点未満', mp: 100 },
];
const TEIKI_TEST_TYPES = ['teikiMath', 'teikiSci'];
const TEIKI_TEST_TERM_ = '2026-2';
const TEIKI_TEST_RETENTION_DAYS = 90;
const TEST_PHOTO_TYPES = ['pena', 'ranking', 'hyakuMasu', 'challenge', 'proof', 'teikiMath', 'teikiSci'];
const WEEKLY_LIMITED_TEST_TYPES = ['hyakuMasu', 'challenge'];

function weeklySubmitLimitForTestType(testType, grade) {
  if (testType === 'hyakuMasu') return HYAKUMASU_WEEKLY_LIMIT;
  if (testType === 'challenge') {
    return (String(grade || '').charAt(0) === '中') ? CHALLENGE_WEEKLY_LIMIT_MIDDLE : CHALLENGE_WEEKLY_LIMIT_ELEMENTARY;
  }
  return 0;
}

module.exports = {
  TEST_PHOTO_RETENTION_DAYS, PENA_TEST_MP_PER_SHEET, PENA_TEST_DAILY_CAP_MP,
  RANKING_TEST_TIERS, RANKING_TEST_BLOCKED_GRADES, HYAKUMASU_MP, HYAKUMASU_ALLOWED_GRADES,
  CHALLENGE_TEST_TIERS, TEST_PHOTO_TYPES, WEEKLY_LIMITED_TEST_TYPES, weeklySubmitLimitForTestType,
  PROOF_TEST_MP, PROOF_TEST_ALLOWED_GRADES, PROOF_TEST_DEADLINE, RANKING_TEST_RETENTION_DAYS,
  TEIKI_TEST_TIERS, TEIKI_TEST_TYPES, TEIKI_TEST_TERM_, TEIKI_TEST_RETENTION_DAYS,
};
