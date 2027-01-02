// Vercel Functionsの窓口。フロントエンドは今までのGAS(action+POSTボディ)と
// 全く同じ形式で呼び出すため、apiPost自体は書き換えず、API_URLをこのエンドポイントに
// 向けるだけで済むようにしてある。
const { handleGetPoints } = require('../lib/handlers/points');
const { handleLogin, handleRegister, handleResetPassword, handleCheckId, handleCheckName, handleTrialCreate, handleTrialList, handleTrialEnroll } = require('../lib/handlers/auth');
const { handleLog, handleLogBatch, handleHistory } = require('../lib/handlers/logging');
const { handleSyncPoints, handleSaveAvatar, handleXmasAvatarStatus } = require('../lib/handlers/sync');
const {
  handleRanking, handleRankingGrade, handleRankingToday, handleRankingPoints, handleRankingHp, handleChallengeRanking,
  handleRankingGem, handleRankingItem, handleRankingWorld, handleRankingUsa, handleRankingShikoku, handleRankingWordFig, handleRankingSqrt,
  handleHyakuMasuRanking, handleHyakuMasuHistory,
} = require('../lib/handlers/ranking');
const { handleGiftCatalog, handleRedeemGift, handleGrantItems, handleGiftRequestHistory } = require('../lib/handlers/gifts');
const { handleAkrPrayer, handleZombieVaccine, handleSharpenSword, handleBuyOnigiri, handleBuyFestivalFood, handleBuySteak, handleBuyHerb, handleBuyBakuHerb, handleBuyChouHerb, handleBuySeimeiMizu, handleBuyChoshinsui, handleBuySpeedSeed, handleBuyShuriken, handleBuyDragonSword, handleSellDragonSword, handleUseDragonSword, handleBuyGoldNecklace, handleSellGoldNecklace, handleBuyIronWall, handleBuySteelArmor, handleBuyIceSword, handleBuySkySpear, handleBuyRaidenAxe, handleSharpenRaidenAxe, handleBuyTreasureKey, handleSellTreasureRing, handleOpenTreasureChest, handleSellGem, handleSellDiamondRing, handleUsaLadyConvert, handleSellWisdomFruit, handleSellEffortSeed, handleSellSpeedSeed, handleSellWisdomSeed, handleBuySpellbook, handleSuperAkirametalPenalty, handleUsaScamPenalty, handleFujiEntryFee, handleFujiRescuePenalty, handleBuyOxygenCan, handleShopPurchaseHistory } = require('../lib/handlers/shop');
const { handleUsaCrossingEntryFee, handleUsaCrossingSeed, handleUsaCrossingGacha, handleUsaRestaurant, handleUsaPaidGacha, handleUsaHomeParty, handleUsaFriendCelebrate, handleUsaFriends } = require('../lib/handlers/usaCrossing');
const { handleShikokuStatus, handleShikokuAnswer, handleShikokuAdmin, handleShikokuGacha, handleShikokuBasket } = require('../lib/handlers/shikoku');
const { handleRegisterGuardian } = require('../lib/handlers/guardian');
const { handleWithdraw } = require('../lib/handlers/withdraw');
const { handleWeeklyQuizGet, handleWeeklyQuizAnswer } = require('../lib/handlers/weeklyQuiz');
const { handleSubmitTestPhoto, handleTeikiTestStatus, handleTeikiTestStats } = require('../lib/handlers/testPhoto');
const { handleRankingAutoExplain, handleRankingReviewStatus, handleRankingReviewExplImage, handleRankingFixSubmit, handleRankingReviewList, handleRankingReviewPhoto, handleRankingReviewFeedback, handleRankingFixReview } = require('../lib/handlers/rankingReview');
const { handleTeamEventStatus } = require('../lib/handlers/teamEvent');
const { handleLifeStatus, handleLifeEvent, handleLifeAdmin } = require('../lib/handlers/life');
const { handleStudyReport, handleStudyReportRankingToday, handleStudyReportRankingMonth, handleStudyCalendar, handleStudyReportHallOfFame } = require('../lib/handlers/studyReport');
const { handleSubmitReading, handleReadingRanking, handleLikeReading, handleEditReading, handleDistributeWisdomSeeds, handleReadingHallOfFame } = require('../lib/handlers/reading');
const { handleFujiHallOfFame, handleFujiClimbSuccess, handleFujiDistributePool, handleOhachiEntryFee, handleOhachiEasyEntryFee, handleUseYushaSword } = require('../lib/handlers/fuji');
const { handleSaveProfession } = require('../lib/handlers/profession');
const { handleMangaStatus, handleMangaView, handleMangaSubmit, handleMangaSubmissions, handleMangaSubmissionImage, handleMangaReview, handleMangaLike, handleMangaFreeView } = require('../lib/handlers/manga');
const { handleHalloweenStatus, handleHalloweenBuyCandy, handleHalloweenGhost } = require('../lib/handlers/halloween');
const { handleZukeiStatus, handleZukeiAnswer } = require('../lib/handlers/zukei');
const { handleRequestStatus, handleRequestSubmit, handleRequestList, handleRequestAdopted } = require('../lib/handlers/request');
const { handleBugReportStatus, handleBugReportSubmit, handleBugReportList, handleBugReportImage, handleBugReportDone } = require('../lib/handlers/bugReport');
const { handleGachaStatus, handleGachaDraw, handleGachaPkKeep, handleGachaDiceQuiz, handleGachaBbQuiz } = require('../lib/handlers/gacha');
const { handleSakuzuCorrect } = require('../lib/handlers/sakuzu');
const { handleTeamBossStatus, handleTeamBossSignup, handleTeamBossStart, handleTeamBossAnswer, handleTeamBossTempt } = require('../lib/handlers/teamBoss');
const { handleEarlyBirdBonus } = require('../lib/handlers/earlyBird');
const { handleTodayMp } = require('../lib/handlers/todayMp');
const { handleGiftSurveyStatus, handleGiftSurveyAnswer } = require('../lib/handlers/giftSurvey');
const { handleEarlyRiseHit, handleEarlyRiseRanking } = require('../lib/handlers/earlyRise');
const { handleAkeomeAppear, handleAkeomeResult } = require('../lib/handlers/akeome');
const { handleExamReward } = require('../lib/handlers/examReward');
const { handleRt3Reward } = require('../lib/handlers/rt3Reward');
const { handleOndokuStatus, handleOndokuSubmit, handleOndokuList, handleOndokuAudio } = require('../lib/handlers/ondoku');
const { handleSciRareToday, handleSciRareDefeat } = require('../lib/handlers/sciRare');
const { handleDojoStatus, handleDojoEnter, handleDojoAnswer, handleDojoRestart, handleDojoRanking, handleDojoQuit, handleDojoRecentMasters } = require('../lib/handlers/dojo');
const { handleChemEqStatus, handleChemEqReward } = require('../lib/handlers/chemEq');
const { handleSciExamStatus, handleSciExamReward, handleSciExamAnswer, handleSciExamRestart, handleSciExamBossStart, handleSciExamBossAnswer, handleSciExamAdmin } = require('../lib/handlers/sciExam');
const { handleDriveClaimMasterCar, handleDriveStatus, handleDriveBuyCar, handleDriveUseCar, handleDriveReturn, handleDriveAnswer, handleBuySpaceTicket, handleDriveAdmin } = require('../lib/handlers/drive');
const { handleMyhomeRentCancel, handleMyhomeVillaBuy, handleMyhomeStatus, handleMyhomeBuy, handleMyhomeDecor, handleMyhomeTown, handleMyhomeTadaima, handleMyhomeFurniture, handleMyhomeRanking, handleMyhomeGreet } = require('../lib/handlers/myhome');
const { handleHatsumodeStatus, handleHatsumodeThrow, handleHatsumodeAnswer } = require('../lib/handlers/hatsumode');
const { handleOmikujiStatus, handleOmikujiDraw } = require('../lib/handlers/omikuji');
const { handleShatekiStatus, handleShatekiStart, handleShatekiShot } = require('../lib/handlers/shateki');
const { handleZeroDragonReward, handleZeroDragonUfoStatus, handleZeroDragonUfoPlay } = require('../lib/handlers/zeroDragon');
const { handleYuruUfoStatus, handleYuruUfoPlay } = require('../lib/handlers/yuruUfo');
const { handleKenStatus, handleKenClear, handleKenRanking } = require('../lib/handlers/kenken');
const { handleSqrtTimeStatus, handleSqrtTimeSubmit } = require('../lib/handlers/sqrtTime');
const { handleSurveyStatus, handleSurveySubmit } = require('../lib/handlers/survey');
const { handleSqrtQuizNext, handleSqrtQuizAnswer, handleSqrtQuizStatus } = require('../lib/handlers/sqrtQuiz');
const { handleStudyTipsList, handleStudyTipsImage, handleStudyTipsSave, handleStudyTipsDelete, handleStudyTipsLike } = require('../lib/handlers/studyTips');
const { handleDistributeChallengeFruits } = require('../lib/handlers/challengeReward');
const { handleHanteiLog } = require('../lib/handlers/hantei');
const { handleDistributeDailyEffortSeed, handleDistributeMonthlyEffortSeed } = require('../lib/handlers/effortSeedReward');

const ACTIONS = {
  getPoints: handleGetPoints,
  login: handleLogin,
  register: handleRegister,
  trialCreate: handleTrialCreate,
  trialList: handleTrialList,
  trialEnroll: handleTrialEnroll,
  checkName: handleCheckName,
  resetPassword: handleResetPassword,
  checkId: handleCheckId,
  log: handleLog,
  logBatch: handleLogBatch,
  history: handleHistory,
  syncPoints: handleSyncPoints,
  saveAvatar: handleSaveAvatar,
  xmasAvatarStatus: handleXmasAvatarStatus,
  ranking: handleRanking,
  rankingGrade: handleRankingGrade,
  rankingToday: handleRankingToday,
  rankingPoints: handleRankingPoints,
  rankingHp: handleRankingHp,
  rankingGem: handleRankingGem,
  rankingItem: handleRankingItem,
  rankingWorld: handleRankingWorld,
  rankingUsa: handleRankingUsa,
  rankingShikoku: handleRankingShikoku,
  rankingWordFig: handleRankingWordFig,
  challengeRanking: handleChallengeRanking,
  hyakuMasuRanking: handleHyakuMasuRanking,
  hyakuMasuHistory: handleHyakuMasuHistory,
  studyReport: handleStudyReport,
  studyReportRankingToday: handleStudyReportRankingToday,
  studyReportRankingMonth: handleStudyReportRankingMonth,
  studyReportHallOfFame: handleStudyReportHallOfFame,
  lifeStatus: handleLifeStatus,
  lifeEvent: handleLifeEvent,
  lifeAdmin: handleLifeAdmin,
  studyCalendar: handleStudyCalendar,
  submitReading: handleSubmitReading,
  readingRanking: handleReadingRanking,
  readingHallOfFame: handleReadingHallOfFame,
  likeReading: handleLikeReading,
  editReading: handleEditReading,
  giftCatalog: handleGiftCatalog,
  redeemGift: handleRedeemGift,
  giftRequestHistory: handleGiftRequestHistory,
  grantItems: handleGrantItems,
  akrPrayer: handleAkrPrayer,
  zombieVaccine: handleZombieVaccine,
  sharpenSword: handleSharpenSword,
  buyOnigiri: handleBuyOnigiri,
  buyFestivalFood: handleBuyFestivalFood,
  buySteak: handleBuySteak,
  buyHerb: handleBuyHerb,
  buyBakuHerb: handleBuyBakuHerb,
  buyChouHerb: handleBuyChouHerb,
  buySeimeiMizu: handleBuySeimeiMizu,
  buyChoshinsui: handleBuyChoshinsui,
  buySpeedSeed: handleBuySpeedSeed,
  buyShuriken: handleBuyShuriken,
  buyDragonSword: handleBuyDragonSword,
  sellDragonSword: handleSellDragonSword,
  useDragonSword: handleUseDragonSword,
  buyGoldNecklace: handleBuyGoldNecklace,
  sellGoldNecklace: handleSellGoldNecklace,
  buyIronWall: handleBuyIronWall,
  buySteelArmor: handleBuySteelArmor,
  buyIceSword: handleBuyIceSword,
  buySkySpear: handleBuySkySpear,
  buyRaidenAxe: handleBuyRaidenAxe,
  sharpenRaidenAxe: handleSharpenRaidenAxe,
  buyOxygenCan: handleBuyOxygenCan,
  shopPurchaseHistory: handleShopPurchaseHistory,
  buyTreasureKey: handleBuyTreasureKey,
  sellTreasureRing: handleSellTreasureRing,
  sellGem: handleSellGem,
  sellDiamondRing: handleSellDiamondRing,
  usaLadyConvert: handleUsaLadyConvert,
  sellWisdomFruit: handleSellWisdomFruit,
  sellEffortSeed: handleSellEffortSeed,
  sellSpeedSeed: handleSellSpeedSeed,
  sellWisdomSeed: handleSellWisdomSeed,
  usaCrossingEntryFee: handleUsaCrossingEntryFee,
  usaCrossingSeed: handleUsaCrossingSeed,
  usaCrossingGacha: handleUsaCrossingGacha,
  shikokuStatus: handleShikokuStatus,
  shikokuAnswer: handleShikokuAnswer,
  shikokuAdmin: handleShikokuAdmin,
  shikokuGacha: handleShikokuGacha,
  shikokuBasket: handleShikokuBasket,
  usaRestaurant: handleUsaRestaurant,
  usaPaidGacha: handleUsaPaidGacha,
  usaHomeParty: handleUsaHomeParty,
  usaFriendCelebrate: handleUsaFriendCelebrate,
  teamBossStatus: handleTeamBossStatus,
  teamBossSignup: handleTeamBossSignup,
  teamBossStart: handleTeamBossStart,
  teamBossAnswer: handleTeamBossAnswer,
  teamBossTempt: handleTeamBossTempt,
  earlyBirdBonus: handleEarlyBirdBonus,
  earlyRiseHit: handleEarlyRiseHit,
  earlyRiseRanking: handleEarlyRiseRanking,
  akeomeAppear: handleAkeomeAppear,
  akeomeResult: handleAkeomeResult,
  examReward: handleExamReward,
  rt3Reward: handleRt3Reward,
  ondokuStatus: handleOndokuStatus,
  ondokuSubmit: handleOndokuSubmit,
  ondokuList: handleOndokuList,
  ondokuAudio: handleOndokuAudio,
  todayMp: handleTodayMp,
  giftSurveyStatus: handleGiftSurveyStatus,
  giftSurveyAnswer: handleGiftSurveyAnswer,
  myhomeStatus: handleMyhomeStatus,
  myhomeBuy: handleMyhomeBuy,
  myhomeDecor: handleMyhomeDecor,
  myhomeTown: handleMyhomeTown,
  myhomeTadaima: handleMyhomeTadaima,
  myhomeFurniture: handleMyhomeFurniture,
  myhomeRanking: handleMyhomeRanking,
  myhomeGreet: handleMyhomeGreet,
  myhomeVillaBuy: handleMyhomeVillaBuy,
  myhomeRentCancel: handleMyhomeRentCancel,
  sciRareToday: handleSciRareToday,
  sciRareDefeat: handleSciRareDefeat,
  driveStatus: handleDriveStatus,
  driveClaimMasterCar: handleDriveClaimMasterCar,
  driveBuyCar: handleDriveBuyCar,
  driveUseCar: handleDriveUseCar,
  driveReturn: handleDriveReturn,
  driveAnswer: handleDriveAnswer,
  buySpaceTicket: handleBuySpaceTicket,
  driveAdmin: handleDriveAdmin,
  dojoStatus: handleDojoStatus,
  dojoEnter: handleDojoEnter,
  dojoAnswer: handleDojoAnswer,
  dojoRestart: handleDojoRestart,
  dojoRanking: handleDojoRanking,
  dojoQuit: handleDojoQuit,
  dojoRecentMasters: handleDojoRecentMasters,
  chemEqStatus: handleChemEqStatus,
  chemEqReward: handleChemEqReward,
  sciExamStatus: handleSciExamStatus,
  sciExamReward: handleSciExamReward,
  sciExamAnswer: handleSciExamAnswer,
  sciExamRestart: handleSciExamRestart,
  sciExamBossStart: handleSciExamBossStart,
  sciExamBossAnswer: handleSciExamBossAnswer,
  sciExamAdmin: handleSciExamAdmin,
  hatsumodeStatus: handleHatsumodeStatus,
  hatsumodeThrow: handleHatsumodeThrow,
  hatsumodeAnswer: handleHatsumodeAnswer,
  omikujiStatus: handleOmikujiStatus,
  omikujiDraw: handleOmikujiDraw,
  shatekiStatus: handleShatekiStatus,
  shatekiStart: handleShatekiStart,
  shatekiShot: handleShatekiShot,
  usaFriends: handleUsaFriends,
  openTreasureChest: handleOpenTreasureChest,
  buySpellbook: handleBuySpellbook,
  superAkirametalPenalty: handleSuperAkirametalPenalty,
  usaScamPenalty: handleUsaScamPenalty,
  fujiEntryFee: handleFujiEntryFee,
  fujiRescuePenalty: handleFujiRescuePenalty,
  fujiClimbSuccess: handleFujiClimbSuccess,
  fujiDistributePool: handleFujiDistributePool,
  fujiHallOfFame: handleFujiHallOfFame,
  ohachiEntryFee: handleOhachiEntryFee,
  ohachiEasyEntryFee: handleOhachiEasyEntryFee,
  useYushaSword: handleUseYushaSword,
  saveProfession: handleSaveProfession,
  mangaStatus: handleMangaStatus,
  mangaView: handleMangaView,
  mangaFreeView: handleMangaFreeView,
  mangaSubmit: handleMangaSubmit,
  mangaSubmissions: handleMangaSubmissions,
  mangaSubmissionImage: handleMangaSubmissionImage,
  mangaReview: handleMangaReview,
  mangaLike: handleMangaLike,
  halloweenStatus: handleHalloweenStatus,
  halloweenBuyCandy: handleHalloweenBuyCandy,
  halloweenGhost: handleHalloweenGhost,
  zukeiStatus: handleZukeiStatus,
  zukeiAnswer: handleZukeiAnswer,
  gachaStatus: handleGachaStatus,
  bugReportStatus: handleBugReportStatus,
  bugReportSubmit: handleBugReportSubmit,
  bugReportList: handleBugReportList,
  bugReportImage: handleBugReportImage,
  bugReportDone: handleBugReportDone,
  requestStatus: handleRequestStatus,
  requestSubmit: handleRequestSubmit,
  requestList: handleRequestList,
  requestAdopted: handleRequestAdopted,
  gachaDraw: handleGachaDraw,
  gachaPkKeep: handleGachaPkKeep,
  gachaDiceQuiz: handleGachaDiceQuiz,
  gachaBbQuiz: handleGachaBbQuiz,
  sakuzuCorrect: handleSakuzuCorrect,
  zeroDragonReward: handleZeroDragonReward,
  zeroDragonUfoStatus: handleZeroDragonUfoStatus,
  zeroDragonUfoPlay: handleZeroDragonUfoPlay,
  yuruUfoStatus: handleYuruUfoStatus,
  yuruUfoPlay: handleYuruUfoPlay,
  kenStatus: handleKenStatus,
  kenClear: handleKenClear,
  kenRanking: handleKenRanking,
  sqrtTimeStatus: handleSqrtTimeStatus,
  sqrtTimeSubmit: handleSqrtTimeSubmit,
  rankingSqrt: handleRankingSqrt,
  surveyStatus: handleSurveyStatus,
  teikiTestStatus: handleTeikiTestStatus,
  teikiTestStats: handleTeikiTestStats,
  studyTipsList: handleStudyTipsList,
  studyTipsImage: handleStudyTipsImage,
  studyTipsSave: handleStudyTipsSave,
  studyTipsDelete: handleStudyTipsDelete,
  studyTipsLike: handleStudyTipsLike,
  sqrtQuizNext: handleSqrtQuizNext,
  sqrtQuizAnswer: handleSqrtQuizAnswer,
  sqrtQuizStatus: handleSqrtQuizStatus,
  surveySubmit: handleSurveySubmit,
  distributeChallengeFruits: handleDistributeChallengeFruits,
  distributeDailyEffortSeed: handleDistributeDailyEffortSeed,
  distributeMonthlyEffortSeed: handleDistributeMonthlyEffortSeed,
  distributeWisdomSeeds: handleDistributeWisdomSeeds,
  registerGuardian: handleRegisterGuardian,
  withdraw: handleWithdraw,
  weeklyQuizGet: handleWeeklyQuizGet,
  weeklyQuizAnswer: handleWeeklyQuizAnswer,
  submitTestPhoto: handleSubmitTestPhoto,
  rankingReviewStatus: handleRankingReviewStatus,
  rankingAutoExplain: handleRankingAutoExplain,
  rankingReviewExplImage: handleRankingReviewExplImage,
  rankingFixSubmit: handleRankingFixSubmit,
  rankingReviewList: handleRankingReviewList,
  rankingReviewPhoto: handleRankingReviewPhoto,
  rankingReviewFeedback: handleRankingReviewFeedback,
  rankingFixReview: handleRankingFixReview,
  teamEventStatus: handleTeamEventStatus,
  hanteiLog: handleHanteiLog,
};

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.length > 0) return JSON.parse(req.body);
  return {};
}

module.exports = async (req, res) => {
  try { await require('../lib/gradeLabel').refreshGradeLabels(); } catch (eGL) { /* 表示だけなので失敗しても続ける */ }
  try { await require('../lib/dojoBadge').refreshDojoBadges(); } catch (eDB) { /* 表示だけ */ }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method_not_allowed' });
    return;
  }
  let body;
  try {
    body = parseBody(req);
  } catch (e) {
    res.status(200).json({ ok: false, error: 'bad_request' });
    return;
  }
  const action = body.action;
  const handler = ACTIONS[action];
  if (!handler) {
    res.status(200).json({ ok: false, error: 'unknown_action' });
    return;
  }
  try {
    const result = await handler(body);
    res.status(200).json(result);
  } catch (e) {
    console.error('handler error:', action, e);
    res.status(200).json({ ok: false, error: 'internal_error' });
  }
};
