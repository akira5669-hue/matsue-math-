const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');

// ⚔️ドラゴンソードを手に入れた・🌱すばやさの種を使った、のできごと(端末で1つずつIDをつける)。2026-12-30〜
// 同じIDは1回しか数えないので、同時に2回同期しても、足しすぎたり引きすぎたりしない。
let itemEvReady_ = null;
function ensureItemEvents_() {
  if (!itemEvReady_) itemEvReady_ = sql().query('CREATE TABLE IF NOT EXISTS item_events (student_id TEXT NOT NULL, event_id TEXT NOT NULL, kind TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (student_id, event_id))', []).catch((e) => { itemEvReady_ = null; throw e; });
  return itemEvReady_;
}
async function takeItemEvents_(id, body) {
  const clean = (a, max) => (Array.isArray(a) ? a : []).map((x) => String(x || '')).filter((x) => /^[A-Za-z0-9_-]{6,40}$/.test(x)).slice(0, max);
  const swordIds = clean(body.dragonSwordDrops, 10), seedIds = clean(body.speedSeedUses, 50);
  const out = { swordGain: 0, seedUsed: 0, swordIds, seedIds };
  if (!swordIds.length && !seedIds.length) return out;
  await ensureItemEvents_();
  const rows = [], vals = [id];
  swordIds.forEach((e) => { vals.push(e); rows.push(`($1, $${vals.length}, 'swordDrop')`); });
  seedIds.forEach((e) => { vals.push(e); rows.push(`($1, $${vals.length}, 'seedUse')`); });
  const ins = await sql().query(`INSERT INTO item_events (student_id, event_id, kind) VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING RETURNING kind`, vals);
  ins.forEach((r) => { if (r.kind === 'swordDrop') out.swordGain++; else out.seedUsed++; });
  return out;
}

// クライアントの自己申告(points/level/exp等)をそのまま信用すると、localStorageを
// 直接書き換えるだけで無制限に値を水増しできてしまうため、記録されている正解数・
// アカウント作成日から算出した「現実的にあり得る上限」でクランプする。詳しい経緯は
// GAS版Code.gsのhandleSyncPoints_直前のコメントを参照(00025 vs 00124の比較で
// 日数ベースのEXP上限が不適切と判明し、正解数ベースに変更した経緯など)。
const EXP_LOG_BUFFER_MULTIPLIER = 1.4;
// app.js側のHALLOWEEN_AVATAR_COST_MP_と揃えること。
const HALLOWEEN_AVATAR_COST_MP = 50;
// 🎄クリスマス限定アバター(2026-12-24 先生の指示)：1つ100MPで購入、12/24・25だけ買える。
// 買ったものは26日以降もずっと無料で選べる(買っていないものは26日から一覧に出ない)。app.js側のXMAS_AVATAR_*_と揃えること。
const XMAS_AVATAR_COST_MP = 100;
const XMAS_AVATAR_SALE_DAYS = ['2026-12-24', '2026-12-25'];
const XMAS_AVATAR_RE = /^xm(boy|girl)[1-6]$/;
let xmasReady_ = null;
function ensureXmasTable_() {
  if (!xmasReady_) {
    xmasReady_ = sql().query(`CREATE TABLE IF NOT EXISTS xmas_avatar_owned (
        student_id TEXT NOT NULL, preset_id TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (student_id, preset_id))`, []).catch((e) => { xmasReady_ = null; throw e; });
  }
  return xmasReady_;
}
async function xmasOwned_(id) {
  await ensureXmasTable_();
  const rows = await sql().query('SELECT preset_id FROM xmas_avatar_owned WHERE student_id = $1', [id]);
  return rows.map((r) => r.preset_id);
}
async function handleXmasAvatarStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };
  const today = dateKeyTokyo(new Date());
  return { ok: true, owned: await xmasOwned_(id), open: XMAS_AVATAR_SALE_DAYS.includes(today), costMp: XMAS_AVATAR_COST_MP };
}
const EXP_LOG_BUFFER_FLAT = 500;
// app.js側のPOINTS_DAILY_CAP_CALC/POINTS_DAILY_CAP_WORDと必ず揃えること
// (計算問題・文章題それぞれ1日50MPまで、合計で1日100MPのPOINTS_DAILY_CAPになる)。
// 2026-10-31〜：計算40・文章題40・理科20(それまでは計算(理科含む)50・文章題50)。
const POINTS_DAILY_CAP_CALC_SERVER = 40;
const POINTS_DAILY_CAP_WORD_SERVER = 40;
const POINTS_DAILY_CAP_SCIENCE_SERVER = 20;
// 2026-12-26〜(先生の指示 12/21)：計算30・文章題と図形(❤️HP UPの単元)あわせて60・理科20。app.js側の capCalc_/capWord_ と揃えること。
const CAP_CHANGE_DAY_1226_ = '2026-12-26';
function capCalcServer_(today) { return today >= CAP_CHANGE_DAY_1226_ ? 30 : POINTS_DAILY_CAP_CALC_SERVER; }
function capWordServer_(today) { return today >= CAP_CHANGE_DAY_1226_ ? 60 : POINTS_DAILY_CAP_WORD_SERVER; }
// 📰時事問題(2026-11-15〜)：計算などの上限とは別枠で1日10MPまで。app.js側のNEWS_MP_DAILY_と揃えること。
const POINTS_DAILY_CAP_NEWS_SERVER = 5; // 2026-12-17〜 中学生も5MP(先生の指示)
const POINTS_DAILY_CAP_NEWS_SERVER_ELEM = 5; // 📰時事問題の小学生(小4〜小6)の1日上限(2026-12-17 先生の指示)
// 📐作図にチャレンジ(2026-11-27〜)：ほかの上限とは別枠で1日10MPまで。app.js側のSAKUZU_MP_DAILY_と揃えること。
const POINTS_DAILY_CAP_SAKUZU_SERVER = 10;
// MPの妥当性上限は、以前は「アカウント作成からの経過日数×1日100MP」で計算していたが、
// 都道府県ボーナス(300)・大陸制覇ボーナス(500×6、周回ごとにリセットされ再取得可能)・
// レアキャラ討伐ボーナス・宝箱など、1日100MPの枠に収まらないボーナス経路が多数あるため、
// 世界一周を何十周もするような長期プレイのトップ層が正当にこの上限を超えてしまい、
// それ以降のMP加算が一切反映されなくなる不具合が発生した(2026-09-16、00103ほか計14名で
// 確認)。EXPの上限を日数ベースから正解数ベース(loggedCorrectCount、サーバーが/log
// 呼び出しのたびに検証しながら積み上げる、改ざん耐性のある値)に変更した時と同じ理由・
// 同じ対処として、MPの上限も正解数ベースに変更する。既存トップ層(正解数2000〜60000件)の
// 実測MP/正解数比は0.2〜1.85程度だったため、3倍+バッファ1000であれば十分な余裕を持って
// 正当なプレイを通しつつ、正解数の少ない改ざんアカウントの水増しは引き続き弾ける。
const POINTS_LOG_BUFFER_MULTIPLIER = 3;
const POINTS_LOG_BUFFER_FLAT = 1000;

function plausibilityCeilings(row) {
  const loggedCorrectCount = Number(row.loggedCorrectCount) || 0;
  const maxAchievableExp = Math.floor(loggedCorrectCount / 10) * 10;
  return {
    maxExp: maxAchievableExp * EXP_LOG_BUFFER_MULTIPLIER + EXP_LOG_BUFFER_FLAT,
    maxPoints: loggedCorrectCount * POINTS_LOG_BUFFER_MULTIPLIER + POINTS_LOG_BUFFER_FLAT,
  };
}

const PREFECTURE_BONUS_MP = 300;
const PREFECTURE_BONUS_DEADLINE = '2026-08-31';
function isWithinPrefectureBonusWindow() {
  return dateKeyTokyo(new Date()) <= PREFECTURE_BONUS_DEADLINE;
}

// 算数・数学の単元コンプリートボーナス(2026-09-18〜、期間限定)。学年ごとに
// 「その学年+1つ下の学年」の算数・数学の全単元(CATEGORIES、app.js側のidと
// 必ず揃えること)が黒帯(段位レベル4)に到達したら、1回だけ500MPを付与する。
// このidリストはapp.js側でCATEGORIESに単元を追加・削除した場合、手動で
// 追従させる必要がある(サーバー側はCATEGORIESの定義そのものを持たないため)。
const COMPLETION_BONUS_MP = 500;
const CATEGORY_IDS_GRADE3_ = ['mulWritten3', 'largeNum3', 'clockTime3', 'clockWordProblem3', 'addSub3Digit3', 'units3', 'division3', 'boxEquation3', 'fraction3', 'fractionWordProblem3', 'wordProblemMulDiv3'];
const CATEGORY_IDS_GRADE4_ = ['round4', 'fourOps4', 'decAddSub4', 'decMul4', 'frac4', 'unit4', 'mul3x2_4', 'divRemainder4', 'div2by1_4', 'div2by2_4', 'div3by1_4', 'div3by2_4', 'div3by3_4', 'rectArea4', 'largeNum4', 'decAddSubMixed4', 'setSquareAngle4', 'timesWordProblem4', 'divWordProblem4', 'decWordProblem4', 'fracType4', 'sumDiffWordProblem4', 'lineGraphRead4', 'decPlaceValue4', 'crossTab4', 'diffFocus4', 'roundEstimateWordProblem4', 'calcRulesTricks4', 'quadShapes4', 'compositeRectArea4', 'functionTable4', 'protractor4'];
const CATEGORY_IDS_GRADE5_ = ['decStructure5', 'volumeRect5', 'evenOdd5', 'fracAddSub5', 'decFracAddSub5', 'fracReduceConvert5', 'decMul5', 'decDiv5', 'decDivRemainder5', 'decWordProblem5', 'speedRate5', 'speedCompare5', 'speedApp5', 'unitRateWordProblem5', 'timeFraction5', 'percent5', 'percentWordProblem5', 'percentWordProblemAdvanced5', 'figureArea5', 'percentConvert5', 'multiples5', 'divisorMultipleAdvanced5', 'multiplesDivisorsWordProblem5', 'polygonAngle5', 'fracDecConvert5', 'fracDecimal5', 'average5', 'averageWordProblemAdvanced5', 'circumference5', 'figureAreaInverse5', 'prismCylinder5', 'baseAmountPercent5'];
// workMeetingPassage6(仕事算・旅人算・通過算)は意図的にコンプリートボーナス対象
// から除外している。この単元を解かなくても(黒帯にしなくても)、小6/中1の
// コンプリートボーナス判定は他の単元だけで成立する。
const CATEGORY_IDS_GRADE6_ = ['fracMulDiv6', 'symmetry6', 'fracDecIntMulDiv6', 'fracWordProblem6', 'ratioWordProblem6', 'ratio6', 'scale6', 'dataValues6', 'arrangeCombine6', 'patternRelation6', 'circleArea6', 'circleSector6', 'speedFrac6', 'prismVolume6'];
const CATEGORY_IDS_J1_ = ['add2', 'sub2', 'chain3', 'mul2', 'div2', 'mixed', 'allops', 'power', 'brace', 'literal', 'notation', 'subst', 'maxof4', 'equation', 'eqWordProblem1', 'eqWordProblemAdv1', 'proportion', 'linearMul', 'polyMul', 'linearAddSub', 'planeFigure', 'planeFigureComposite1', 'solidFigure', 'coneDevelopment1', 'construction'];
const CATEGORY_IDS_J2_ = ['simul', 'simulEqWordProblem2', 'simulEqWordProblemAdv2', 'linear', 'angle', 'angleApplication2', 'congruence', 'parallelogramCondition2', 'probability', 'quartileBoxplot2', 'polyCalc2'];
const CATEGORY_IDS_J3_ = ['expand2', 'expand3', 'factor', 'sqrt', 'sqrtmd', 'quadratic', 'quadEqWordProblem3', 'quadfunc', 'similarity', 'similarRatio3', 'circleAngle', 'pythagoras', 'samplingSurvey3'];
const COMPLETION_BONUS_BY_GRADE_ = {
  '小4': { ids: CATEGORY_IDS_GRADE3_.concat(CATEGORY_IDS_GRADE4_), deadline: '2026-10-31' },
  '小5': { ids: CATEGORY_IDS_GRADE4_.concat(CATEGORY_IDS_GRADE5_), deadline: '2026-10-31' },
  '小6': { ids: CATEGORY_IDS_GRADE5_.concat(CATEGORY_IDS_GRADE6_), deadline: '2026-10-31' },
  '中1': { ids: CATEGORY_IDS_GRADE6_.concat(CATEGORY_IDS_J1_), deadline: '2026-11-30' },
  '中2': { ids: CATEGORY_IDS_J1_.concat(CATEGORY_IDS_J2_), deadline: '2026-11-30' },
  '中3': { ids: CATEGORY_IDS_J2_.concat(CATEGORY_IDS_J3_), deadline: '2026-11-30' },
};
const CATEGORY_RANK_BLACK_BELT = 4;

// 理科の単元コンプリートボーナス(2026-09-18〜2027-01-31)。算数・数学と違い、
// 学年の階層内(小学:小4〜小6、中学:中1〜中3)で自分の学年以下の各学年の理科を
// 個別に(重複して)申請でき、階層をまたいだ持ち越しはない(中学生は小学理科の
// ボーナス対象外)。金額は学年ごとに固定(SCIENCE_TIER_DEFS_参照)で、達成した
// 生徒の学年に関わらず同じ額になる。
const SCIENCE_CATEGORY_IDS_GRADE4_ = ['electricCircuit4', 'season4', 'weather4', 'moonStar4', 'rainSoil4', 'confinedAirWater4', 'heatSpread4', 'waterForms4', 'bodyMovement4'];
const SCIENCE_CATEGORY_IDS_GRADE5_ = ['dissolveWays5', 'weatherChange5', 'plantGrowth5', 'animalBirth5', 'flowingWater5', 'pendulum5', 'electromagnet5'];
const SCIENCE_CATEGORY_IDS_GRADE6_ = ['combustion6', 'humanBody6', 'plantFunction6', 'foodChain6', 'landChange6', 'lever6', 'electricityUse6', 'aqueousSolution6', 'moonSun6'];
const SCIENCE_CATEGORY_IDS_J1_ = ['matterInvestigation1', 'whitePowder1', 'dissolve1', 'solubility1', 'gasProperties1', 'stateChange1', 'meltingBoiling1', 'distillation1', 'lightReflectionRefraction1', 'convexLens1', 'sound1', 'forceBasics1', 'volcano1', 'earthquake1', 'strataFossil1', 'observationClassification1', 'flowerStructure1', 'leafRootStructure1', 'nonSeedPlantClassification1', 'vertebrates1', 'invertebrates1'];
const SCIENCE_CATEGORY_IDS_J2_ = ['cellBiology2', 'photosynthesis2', 'plantWater2', 'digestion2', 'respiration2', 'stimulusResponse2', 'atmosphericPressureWind2', 'weatherObservation2', 'humidity2', 'cloudWaterCycle2', 'airMassFront2', 'atmosphericCirculation2', 'japanWeather2', 'staticElectricity2', 'circuitCurrentVoltage2', 'electricalEnergy2', 'ohmsLaw2', 'magneticFieldGeneration2', 'atomsMolecules2', 'chemicalDecomposition2', 'elementFormulaDrill2', 'chemicalCombination2', 'massConservation2', 'oxidationReduction2', 'massRatioReaction2', 'chemicalHeat2'];
const SCIENCE_CATEGORY_IDS_J3_ = ['growthReproduction3', 'evolution3', 'motion3', 'forceComposition3', 'genetics3', 'forceAction3', 'energyWork3', 'energyConservation3', 'sunObservation3', 'dailyMotionCelestial3', 'annualMotionSeason3', 'moonVenusEclipse3', 'solarSystemUniverse3', 'aqueousSolutionIon3', 'acidAlkaliSolution3', 'neutralizationSalt3', 'chemistryBattery3', 'ecosystem3', 'decomposerCarbonCycle3', 'naturalEnvironmentConservation3', 'scienceTechnologyHuman3'];
const SCIENCE_TIER_DEFS_ = {
  sci4: { ids: SCIENCE_CATEGORY_IDS_GRADE4_, mp: 100, label: '小4理科' },
  sci5: { ids: SCIENCE_CATEGORY_IDS_GRADE5_, mp: 100, label: '小5理科' },
  sci6: { ids: SCIENCE_CATEGORY_IDS_GRADE6_, mp: 100, label: '小6理科' },
  sciJ1: { ids: SCIENCE_CATEGORY_IDS_J1_, mp: 300, label: '中1理科' },
  sciJ2: { ids: SCIENCE_CATEGORY_IDS_J2_, mp: 400, label: '中2理科' },
  sciJ3: { ids: SCIENCE_CATEGORY_IDS_J3_, mp: 500, label: '中3理科' },
};
const SCIENCE_BONUS_DEADLINE_ = '2027-01-31';
const SCIENCE_ELIGIBLE_TIERS_BY_GRADE_ = {
  '小4': ['sci4'],
  '小5': ['sci4', 'sci5'],
  '小6': ['sci4', 'sci5', 'sci6'],
  '中1': ['sciJ1'],
  '中2': ['sciJ1', 'sciJ2'],
  '中3': ['sciJ1', 'sciJ2', 'sciJ3'],
};

const WORLD_DATA_LENGTH = 100;
const CONTINENT_BONUS_MP = 500;
const CONTINENT_DEFS = [
  { id: 'asia', maxCode: 66 },
  { id: 'europe', maxCode: 28 },
  { id: 'africa', maxCode: 46 },
  { id: 'northamerica', maxCode: 80 },
  { id: 'southamerica', maxCode: 90 },
  { id: 'oceania', maxCode: 100 },
];
// 大陸制覇ボーナスは「1周目でまだその大陸のボーナスを受け取っていなければ」1回だけ
// 付与する(2026-09-18〜：周回上限撤廃に伴い、2周目以降はこのボーナスを付与しない
// ことにした。無制限に周回できるようになったことで、大陸ボーナス(6大陸×500MP)を
// 周回のたびに無限にファームできてしまっていたため)。worldCountryは2026-09-01の
// サイコロ方式導入後は前後に増減するため、直前値との差分(prevCount<maxCode<=
// newCount)で判定すると、閾値を何度もまたぎ直すたびに再awardされてしまう(過去に
// 実際発生したバグ)。そのため「1周目で既に受け取ったか」を専用カラム
// (world_continent_bonus)で管理し、一度受け取った大陸は二度と付与しない。
function continentBonusToAward(worldCountry, alreadyAwarded) {
  const newlyAwarded = {};
  let bonus = 0;
  for (const c of CONTINENT_DEFS) {
    if (worldCountry >= c.maxCode && !alreadyAwarded[c.id]) {
      bonus += CONTINENT_BONUS_MP;
      newlyAwarded[c.id] = true;
    }
  }
  return { bonus, newlyAwarded };
}

async function handleSyncPoints(body) {
  const id = String(body.id || '').trim();
  const points = Number(body.points);
  if (!id || !isFinite(points)) return { ok: false, error: 'missing_fields' };

  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  // 利用禁止(対象外学年の退会未処理者など)の生徒は、進行状況の書き込みを一切
  // 受け付けない(退会以外の操作を止めるため)。
  if (row.forceBlocked) return { ok: false, error: 'force_blocked' };
  const ceilings = plausibilityCeilings(row);

  let bonusAwarded = 0;
  let prefectureBonusAwarded = 0;
  let continentBonusAwarded = 0;
  const completionBonusesAwarded = []; // [{ key, label, mp }]

  // 更新するカラムをまとめて1回のUPDATEで書く
  const sets = [];
  const values = [];
  function set(col, val) { values.push(val); sets.push(`${col} = $${values.length}`); }

  // 単元別の級(3級/2級/1級/黒帯)：クライアントが生涯の出題数・正答率から計算した
  // レベル(0〜4)を、rare_defeatsと同じ「値が大きい方を採用」パターンでマージする。
  // 一度到達した級は、後で正答率が下がってもここでは失われない(モノトニック)。
  let mergedCategoryRanks = row.categoryRanks || {};
  if (body.categoryRanks !== undefined && typeof body.categoryRanks === 'object' && body.categoryRanks !== null) {
    mergedCategoryRanks = Object.assign({}, row.categoryRanks);
    Object.keys(body.categoryRanks).forEach((k) => {
      const lv = Math.max(0, Math.min(CATEGORY_RANK_BLACK_BELT, Math.floor(Number(body.categoryRanks[k])) || 0));
      if (lv > (Number(mergedCategoryRanks[k]) || 0)) mergedCategoryRanks[k] = lv;
    });
    set('category_ranks', JSON.stringify(mergedCategoryRanks));
  }
  // 00001はテスト用アカウントのため、コンプリートボーナスの判定だけ小6扱いで動作を
  // 確認できるようにする(本人の実際のgradeカラムは変更しない)。
  const effectiveGrade = (id === '00001') ? '小6' : row.grade;
  // コンプリートボーナスの判定は、category_ranks(catStats由来。この機能を追加した
  // 時点からローカルで新しく数え始めた値で、生徒によっては本来もっと前から解いて
  // いた単元でも0からカウントされてしまう)を一切信用せず、必ずrecordsテーブルの
  // 生涯累積(=学習記録画面と同じデータ)を直接集計して判定する。
  async function fetchCumulativeCategoryStats_(categoryIds) {
    if (!categoryIds || categoryIds.length === 0) return {};
    const rows = await sql().query(
      `SELECT category, COUNT(*)::int AS total, SUM(CASE WHEN correct THEN 1 ELSE 0 END)::int AS correct
       FROM records WHERE student_id = $1 AND category = ANY($2::text[]) GROUP BY category`,
      [id, categoryIds]
    );
    const map = {};
    rows.forEach((r) => { map[r.category] = { total: Number(r.total) || 0, correct: Number(r.correct) || 0 }; });
    return map;
  }
  function meetsBlackBelt_(stats, minTotal) {
    const total = stats ? stats.total : 0;
    const correct = stats ? stats.correct : 0;
    return total >= minTotal && (total > 0 ? correct / total : 0) >= 0.8;
  }
  // 算数・数学のコンプリートボーナス：自分の学年に対応する単元セット(学年+1つ下の
  // 学年、全てCATEGORY_IDS_*)が全て黒帯(累計100問以上・正答率80%以上)に到達して
  // いて、期限内、かつまだ受け取っていなければ1回だけ500MP付与する。
  const mathBonusReq = COMPLETION_BONUS_BY_GRADE_[effectiveGrade];
  if (mathBonusReq && !row.completionBonus[effectiveGrade] && dateKeyTokyo(new Date()) <= mathBonusReq.deadline) {
    const cumulative = await fetchCumulativeCategoryStats_(mathBonusReq.ids);
    const allBlackBelt = mathBonusReq.ids.every((catId) => meetsBlackBelt_(cumulative[catId], 100));
    if (allBlackBelt) {
      completionBonusesAwarded.push({ key: effectiveGrade, label: effectiveGrade + '算数・数学', mp: COMPLETION_BONUS_MP });
    }
  }
  // 理科のコンプリートボーナス：2027-01-31まで。学年の階層内(小学:小4〜小6、
  // 中学:中1〜中3)で、自分の学年以下の各学年の理科を個別に(重複して)申請
  // できる。金額は学年ごとに固定(SCIENCE_TIER_DEFS_)。黒帯は累計50問以上・
  // 正答率80%以上。
  if (dateKeyTokyo(new Date()) <= SCIENCE_BONUS_DEADLINE_) {
    for (const tierKey of (SCIENCE_ELIGIBLE_TIERS_BY_GRADE_[effectiveGrade] || [])) {
      if (row.completionBonus[tierKey]) continue;
      const tierDef = SCIENCE_TIER_DEFS_[tierKey];
      if (!tierDef) continue;
      const cumulative = await fetchCumulativeCategoryStats_(tierDef.ids);
      const allBlackBelt = tierDef.ids.every((catId) => meetsBlackBelt_(cumulative[catId], 50));
      if (allBlackBelt) completionBonusesAwarded.push({ key: tierKey, label: tierDef.label, mp: tierDef.mp });
    }
  }
  if (completionBonusesAwarded.length > 0) {
    const newCompletionBonus = Object.assign({}, row.completionBonus);
    completionBonusesAwarded.forEach((b) => { newCompletionBonus[b.key] = true; bonusAwarded += b.mp; });
    set('completion_bonus', JSON.stringify(newCompletionBonus));
  }

  // 都道府県制覇は(周回, 県数)のペアで比較する。周回機能(00001専用プレビュー)
  // 導入前は常にlap=1のままなので、従来通り県数の大きい方を採用する挙動と
  // 変わらない。300MPボーナスはprefecture_bonus_claimedで永続的に一度きりに
  // 限定し、周回で47へ再到達しても二度と付与しない。
  if (body.prefectureCount !== undefined) {
    const submittedLap = Math.max(1, Math.floor(Number(body.prefectureLap)) || 1);
    const submittedCount = Math.max(0, Math.min(47, Math.floor(Number(body.prefectureCount)) || 0));
    const serverLap = Math.max(1, Number(row.prefectureLap) || 1);
    const serverCount = Math.max(0, Number(row.prefectureCount) || 0);
    const submittedIsFurther = submittedLap > serverLap || (submittedLap === serverLap && submittedCount > serverCount);
    if (submittedLap === 1 && submittedCount === 47 && !row.prefectureBonusClaimed && isWithinPrefectureBonusWindow()) {
      prefectureBonusAwarded = PREFECTURE_BONUS_MP;
      bonusAwarded += prefectureBonusAwarded;
      set('prefecture_bonus_claimed', true);
    }
    if (submittedIsFurther) {
      set('prefecture_count', submittedCount);
      set('prefecture_lap', submittedLap);
    }
  }

  // レベルは算数の経験値(exp)と理科の経験値(scienceExp)の合算で決まる
  // (client側のEXP_PER_LEVEL計算と同じ)。以前はscienceExpがサーバーに送られて
  // おらず、ここのクランプがexpだけを見てレベルの妥当性を判定していたため、
  // 理科モードで得たレベルアップが同期のたびに破棄される不具合があった。
  let rawExp = null, clampedExp = null, rawScienceExp = null, clampedScienceExp = null, rawLevel = null, clampedLevel = null;
  if (body.level !== undefined && body.exp !== undefined) {
    rawExp = Math.max(0, Math.floor(Number(body.exp)) || 0);
    rawScienceExp = Math.max(0, Math.floor(Number(body.scienceExp)) || 0);
    const combinedRaw = rawExp + rawScienceExp;
    const combinedClamped = Math.min(combinedRaw, ceilings.maxExp);
    // 上限を超えていた場合は、算数・理科の比率を保ったまま按分してクランプする
    const scale = combinedRaw > 0 ? combinedClamped / combinedRaw : 1;
    clampedExp = Math.floor(rawExp * scale);
    clampedScienceExp = Math.floor(rawScienceExp * scale);
    rawLevel = Math.max(1, Math.floor(Number(body.level)) || 1);
    clampedLevel = Math.max(1, Math.min(rawLevel, Math.floor((clampedExp + clampedScienceExp) / 10) + 1));
    const rowScienceExp = Number(row.scienceExp) || 0;
    const levelExpIsBehind = clampedLevel < row.level
      || (clampedLevel === row.level && (clampedExp + clampedScienceExp) < (row.exp + rowScienceExp));
    const finalLevel = levelExpIsBehind ? row.level : clampedLevel;
    const finalExp = levelExpIsBehind ? row.exp : clampedExp;
    const finalScienceExp = levelExpIsBehind ? rowScienceExp : clampedScienceExp;
    set('level', finalLevel);
    set('exp', finalExp);
    set('science_exp', finalScienceExp);
  }

  // 周(lap)が変わったかどうかを先に判定しておく(world_lap自体のSETは後段の
  // worldLapブロックで行うが、大陸ボーナスのフラグリセットはここで使う)。
  const lapIncrementing = body.worldLap !== undefined
    && Math.max(1, Math.floor(Number(body.worldLap)) || 1) > (Number(row.worldLap) || 1);

  // 大陸ボーナスは1周目のみ対象(effectiveLapは今回の同期で反映される周数)。
  const effectiveLap = lapIncrementing ? Math.max(1, Math.floor(Number(body.worldLap)) || 1) : (Number(row.worldLap) || 1);
  if (body.worldCountry !== undefined) {
    const submittedWorldCountry = Math.max(0, Math.min(WORLD_DATA_LENGTH, Math.floor(Number(body.worldCountry)) || 0));
    set('world_country', submittedWorldCountry);
    if (effectiveLap === 1) {
      const baseFlags = (row.worldContinentBonus && typeof row.worldContinentBonus === 'object') ? row.worldContinentBonus : {};
      const { bonus, newlyAwarded } = continentBonusToAward(submittedWorldCountry, baseFlags);
      continentBonusAwarded = bonus;
      bonusAwarded += continentBonusAwarded;
      if (Object.keys(newlyAwarded).length > 0) {
        set('world_continent_bonus', JSON.stringify(Object.assign({}, baseFlags, newlyAwarded)));
      }
    }
  }

  // 1日のMP獲得上限のサーバー側チェック(2026-09-07〜)。以前はここでpointsを
  // 「端末申告値とサーバー保持値の大きい方」に揃えるだけで、1日にどれだけ加算して
  // よいかは一切見ていなかった。1日の獲得上限(計算50・文章題50・ミッションや
  // ダブル成功などのボーナス系は上限なし)自体は端末のlocalStorageだけで管理されて
  // いたため、同じIDを複数端末で使うと、端末ごとに「今日はまだ0MP」から数え始めて
  // しまい、台数分だけ上限を超えて稼げてしまう不具合があった(生徒からの実報告)。
  // ここではpoints_today_calc/word/bonusをサーバー側にも保持し、端末をまたいでも
  // 「大きい方」でマージしたうえで、実際にpointsへ加算してよい増分(legitDelta)を
  // そのマージ後の合計の増分だけに制限することで、端末を何台使っても1日に実際に
  // 加算されるMPの合計が上限を超えないようにする。
  const today = dateKeyTokyo(new Date());
  const serverTodayValid = row.pointsDate === today;
  const serverCalc = serverTodayValid ? row.pointsTodayCalc : 0;
  const serverWord = serverTodayValid ? row.pointsTodayWord : 0;
  const serverBonus = serverTodayValid ? row.pointsTodayBonus : 0;
  const serverScience = serverTodayValid ? row.pointsTodayScience : 0;
  const serverNews = serverTodayValid ? row.pointsTodayNews : 0;
  const serverSakuzu = serverTodayValid ? row.pointsTodaySakuzu : 0;
  const serverCurseBonus = serverTodayValid ? row.curseBonusToday : 0;

  const clientTodayValid = body.pointsDate === today;
  const clientCalc = clientTodayValid ? Math.max(0, Math.floor(Number(body.pointsTodayCalc)) || 0) : 0;
  const clientWord = clientTodayValid ? Math.max(0, Math.floor(Number(body.pointsTodayWord)) || 0) : 0;
  const clientBonus = clientTodayValid ? Math.max(0, Math.floor(Number(body.pointsTodayBonus)) || 0) : 0;
  const clientScience = clientTodayValid ? Math.max(0, Math.floor(Number(body.pointsTodayScience)) || 0) : 0;
  const clientNews = clientTodayValid ? Math.max(0, Math.floor(Number(body.pointsTodayNews)) || 0) : 0;
  const clientSakuzu = clientTodayValid ? Math.max(0, Math.floor(Number(body.pointsTodaySakuzu)) || 0) : 0;
  const clientCurseBonus = clientTodayValid ? Math.max(0, Math.floor(Number(body.curseBonusToday)) || 0) : 0;

  // 上限を下げた日(2026-10-31)に、すでに旧上限まで稼いでいたサーバー値を下回らないよう
  // serverの値は下限として残す(下回るとlegitDeltaが負になり、他の枠の稼ぎが相殺されるため)。
  const newTodayCalc = Math.max(serverCalc, Math.min(capCalcServer_(today), clientCalc));
  const newTodayWord = Math.max(serverWord, Math.min(capWordServer_(today), clientWord));
  const newTodayScience = Math.max(serverScience, Math.min(POINTS_DAILY_CAP_SCIENCE_SERVER, clientScience));
  // 小学生(小4〜小6)は1日5MP、中学生は10MP(2026-12-17 先生の指示)
  const newsCap_ = /^小/.test(String(row.grade || '')) ? POINTS_DAILY_CAP_NEWS_SERVER_ELEM : POINTS_DAILY_CAP_NEWS_SERVER;
  const newTodayNews = Math.max(serverNews, Math.min(newsCap_, clientNews));
  const newTodaySakuzu = Math.max(serverSakuzu, Math.min(POINTS_DAILY_CAP_SAKUZU_SERVER, clientSakuzu));
  // ボーナス系(ダブル成功・今日のミッション)は元々1日上限を経由しない設計のため、
  // 固定の上限値は設けず、端末間の二重加算だけを「大きい方」採用で防ぐ。
  const newTodayBonus = Math.max(serverBonus, clientBonus);
  // 呪い中の稼ぎはpointsTodayBonusの内数だが、端末間の突き合わせ用に別枠でも
  // 保持する(クライアント側でBONMISUKO_CURSE_DAILY_CAP_MPまでに制限済み)。
  const newCurseBonusToday = Math.max(serverCurseBonus, clientCurseBonus);

  const prevLegitTotal = serverTodayValid ? (row.pointsTodayCalc + row.pointsTodayWord + row.pointsTodayBonus + row.pointsTodayScience + row.pointsTodayNews + row.pointsTodaySakuzu) : 0;
  const newLegitTotal = newTodayCalc + newTodayWord + newTodayBonus + newTodayScience + newTodayNews + newTodaySakuzu;
  const legitDelta = Math.max(0, newLegitTotal - prevLegitTotal);

  // 今日のミッション(1日1回、+20MP)の達成状況も同様に端末ローカルのみの管理だった
  // ため、複数端末で2回達成扱いにできてしまっていた。MP自体はpointsTodayBonusで
  // 二重加算を防いでいるが、「今日すでに達成済みか」を端末間で共有するために
  // OR(どちらかの端末で達成していれば達成済み)でマージし、応答で返す。
  const serverMissionValid = row.missionDate === today;
  const serverMissionClaimed = serverMissionValid && !!row.missionClaimed;
  const serverMissionCorrect = serverMissionValid ? row.missionCorrect : 0;
  const clientMissionValid = body.missionDate === today;
  const clientMissionClaimed = clientMissionValid && !!body.missionClaimed;
  const clientMissionCorrect = clientMissionValid ? Math.max(0, Math.floor(Number(body.missionCorrect)) || 0) : 0;
  const newMissionClaimed = serverMissionClaimed || clientMissionClaimed;
  const newMissionCorrect = Math.max(serverMissionCorrect, clientMissionCorrect);

  const rawPoints = Math.max(0, Math.floor(points));
  // 不正防止の上限(正解記録数×3+1000)は、ボーナスやアイテムで得たMPを含まないため、
  // まじめに解いている生徒でも上限を超えることがあり、その場合は問題を解いても
  // MPが一切増えず、画面上で増えた分が元に戻ってしまう不具合があった(2026-10-22)。
  // そこで上限は「式の値」と「現在のMP+今日の正当な増分(1日の上限内)」の大きい方とし、
  // 上限を超えている生徒も1日の上限の範囲でならMPを獲得できるようにする。
  const effectiveMaxPoints = Math.max(ceilings.maxPoints, row.points + legitDelta);
  const clampedPoints = Math.min(rawPoints, effectiveMaxPoints);
  const rawPointsDelta = Math.max(0, clampedPoints - row.points);
  const creditedDelta = Math.min(rawPointsDelta, legitDelta);
  const finalPoints = row.points + creditedDelta + bonusAwarded;
  // 絶対値で書くと、同じ時間に別の通信(アメリカ横断の友達のお祝いなど)で増えたMPを、
  // この同期が読んだ古い値で消してしまう(2026-12-08 川浪さんの報告)。増分で足す。
  const pointsGain = creditedDelta + bonusAwarded;
  values.push(pointsGain); sets.push(`points = points + $${values.length}`);
  set('points_date', today);
  set('points_today_calc', newTodayCalc);
  set('points_today_word', newTodayWord);
  set('points_today_science', newTodayScience);
  set('points_today_news', newTodayNews);
  set('points_today_sakuzu', newTodaySakuzu);
  set('points_today_bonus', newTodayBonus);
  set('curse_bonus_today', newCurseBonusToday);
  set('mission_date', today);
  set('mission_correct', newMissionCorrect);
  set('mission_claimed', newMissionClaimed);

  const pointsWasClamped = rawPoints > clampedPoints || rawPointsDelta > creditedDelta;
  const expWasClamped = rawExp !== null && (rawExp > clampedExp || rawScienceExp > clampedScienceExp);
  if (pointsWasClamped || expWasClamped) {
    await sql().query(
      `INSERT INTO points_anomaly_log (ts, student_id, name, submitted_points, clamped_points, submitted_exp, clamped_exp, submitted_level, clamped_level)
       VALUES (now(), $1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, row.name, rawPoints, clampedPoints, rawExp, clampedExp, rawLevel, clampedLevel]
    );
  }

  if (body.items !== undefined) {
    const submitted = Array.isArray(body.items) ? body.items : [];
    const merged = row.items.slice();
    submitted.forEach((itemId) => { if (!merged.includes(itemId)) merged.push(itemId); });
    set('items', JSON.stringify(merged));
  }
  if (body.rareCollected !== undefined) {
    const submitted = Array.isArray(body.rareCollected) ? body.rareCollected : [];
    const merged = row.rareCollected.slice();
    submitted.forEach((rid) => { if (!merged.includes(rid)) merged.push(rid); });
    set('rare_collected', JSON.stringify(merged));
  }
  if (body.rareDefeats !== undefined) {
    const submitted = (body.rareDefeats && typeof body.rareDefeats === 'object') ? body.rareDefeats : {};
    const merged = Object.assign({}, row.rareDefeats);
    Object.keys(submitted).forEach((k) => {
      const sv = Number(submitted[k]) || 0;
      if (sv > (Number(merged[k]) || 0)) merged[k] = sv;
    });
    set('rare_defeats', JSON.stringify(merged));
  }
  if (body.thinkerMilestone !== undefined) {
    const rank = (v) => (v === 1000 ? 2 : v === 100 ? 1 : 0);
    const finalThinkerMilestone = rank(body.thinkerMilestone) > rank(row.thinkerMilestone) ? body.thinkerMilestone : row.thinkerMilestone;
    set('thinker_milestone', finalThinkerMilestone || '');
  }
  // ログイン成功時の+3HPボーナス(app.jsのHP_LOGIN_GATE_BONUS_)は1日1回まで。
  // missionClaimedと同じ考え方で「今日どちらかの端末で既に受け取っていれば
  // 受け取り済み」としてORマージし、結果を返して端末間で揃える(以前はここに
  // 制限が無く、ログアウト→ログインを繰り返すだけでHPを際限なく稼げていた)。
  const localHpBonusClaimedToday = body.hpLoginBonusDate === today;
  const serverHpBonusClaimedToday = row.hpLoginBonusDate === today;
  const mergedHpLoginBonusDate = (localHpBonusClaimedToday || serverHpBonusClaimedToday) ? today : (row.hpLoginBonusDate || null);
  if (mergedHpLoginBonusDate !== row.hpLoginBonusDate) {
    set('hp_login_bonus_date', mergedHpLoginBonusDate);
  }
  if (body.hp !== undefined) {
    set('hp', Math.max(0, Math.floor(Number(body.hp)) || 0));
  }
  // 🌱すばやさの種(2026-12-30〜)：端末の「全部の数」は受け取らない(古い端末の数で、売った種が戻って何度も売れていた)。
  // 端末で使った(食べた)種を1つずつID付きで受け取って、サーバーの数から引く。増えるのはサーバー(買う・ごほうび)だけ。
  // 同じIDは2回数えない(同時に2回同期しても、2回引いたり足したりしない)。
  const itemEv = await takeItemEvents_(id, body);
  if (itemEv.seedUsed > 0) { values.push(itemEv.seedUsed); sets.push(`speed_seed_count = GREATEST(0, speed_seed_count - $${values.length})`); }
  if (body.shurikenCount !== undefined) {
    set('shuriken_count', Math.max(0, Math.floor(Number(body.shurikenCount)) || 0));
  }
  // ボン・ミスコの呪い・ゾンビ化(2026-11-12〜、バグ報告#20)。同期では「かかった」だけを受け取る(trueにするだけ)。
  // 治すのはAKRの祈り・ゾンビワクチン(shop.js)だけ。治っていない古い端末の同期で、治した呪いが戻らないようにするため。
  const ailmentUp = (body.ailmentUp && typeof body.ailmentUp === 'object') ? body.ailmentUp : {};
  if (ailmentUp.cursed === true && !row.cursed) set('cursed', true);
  if (ailmentUp.zombified === true && !row.zombified) set('zombified', true);
  // ドラゴンソード(ゼロドラゴンを倒すと1/2で手に入る、2026-11-11〜)
  // 2026-11-29〜：同期では減らさない(GREATEST)。古い端末の同期で本数が消える不具合があった(生徒の申告)。
  // 減るのは、売る(shop.js)・チームボス戦(teamBoss.js)・ワールドボスで使う(useDragonSword)のサーバー処理だけ。
  // 2026-12-30〜：端末の「全部の本数」は受け取らない(古い端末の本数で、売った剣が戻って何度も売れていた。00220)。
  // 端末で手に入れた(ゼロドラゴン・アメリカ横断の周のごほうび)剣を1本ずつID付きで受け取って足す。
  if (itemEv.swordGain > 0) { values.push(itemEv.swordGain); sets.push(`dragon_sword_count = dragon_sword_count + $${values.length}`); }
  // 賢さの実・努力の種は、増えるのはサーバー(ランキングの配布)だけで、端末では減る(食べる)だけ。
  // 古い端末の同期で売った数が戻り、何度も売れてしまう不具合があった(2026-11-02 生徒の申告で確認)ので、
  // サーバーより多い数では上書きしない(LEASTで小さい方だけ採用)。結果の数は端末にも返して揃えさせる。
  let syncedWisdomFruitCount = Number(row.wisdomFruitCount) || 0;
  let syncedEffortSeedCount = Number(row.effortSeedCount) || 0;
  let syncedWisdomSeedCount = Number(row.wisdomSeedCount) || 0;
  // 賢さの種も同じ(増えるのは読書いいねランキングの配布だけ)。2026-11-03〜
  if (body.wisdomSeedCount !== undefined) {
    const v = Math.max(0, Math.floor(Number(body.wisdomSeedCount)) || 0);
    values.push(v);
    sets.push(`wisdom_seed_count = LEAST(wisdom_seed_count, $${values.length})`);
    syncedWisdomSeedCount = Math.min(syncedWisdomSeedCount, v);
  }
  if (body.wisdomFruitCount !== undefined) {
    const v = Math.max(0, Math.floor(Number(body.wisdomFruitCount)) || 0);
    values.push(v);
    sets.push(`wisdom_fruit_count = LEAST(wisdom_fruit_count, $${values.length})`);
    syncedWisdomFruitCount = Math.min(syncedWisdomFruitCount, v);
  }
  if (body.effortSeedCount !== undefined) {
    const v = Math.max(0, Math.floor(Number(body.effortSeedCount)) || 0);
    values.push(v);
    sets.push(`effort_seed_count = LEAST(effort_seed_count, $${values.length})`);
    syncedEffortSeedCount = Math.min(syncedEffortSeedCount, v);
  }
  if (body.ironWallCharges !== undefined) {
    set('iron_wall_charges', Math.max(0, Math.min(3, Math.floor(Number(body.ironWallCharges)) || 0)));
  }
  if (body.steelArmorCharges !== undefined) {
    set('steel_armor_charges', Math.max(0, Math.min(10, Math.floor(Number(body.steelArmorCharges)) || 0)));
  }
  if (body.iceSwordCharges !== undefined) {
    set('ice_sword_charges', Math.max(0, Math.min(3, Math.floor(Number(body.iceSwordCharges)) || 0)));
  }
  // 天空の槍は氷の剣と違い保有上限が無いため、クランプの上限だけ大きめにする
  // (念のための異常値ガードで、通常プレイでここまで溜まることはない)。
  if (body.skySpearCharges !== undefined) {
    set('sky_spear_charges', Math.max(0, Math.min(99999, Math.floor(Number(body.skySpearCharges)) || 0)));
  }
  // 雷電の斧も天空の槍と同じく保有上限が無いため、同じ方式でクランプする。
  if (body.raidenAxeCharges !== undefined) {
    set('raiden_axe_charges', Math.max(0, Math.min(99999, Math.floor(Number(body.raidenAxeCharges)) || 0)));
  }
  // 謎のおばさんに渡した宝石(クリスマスまでの保留数)・ダイヤの指輪の所持数。
  // バグ#305(2026-12-29)：前は端末の数をそのまま書いていたので、古い端末(別のスマホなど)が同期すると、売ったダイヤの指輪が戻っていた。
  // アメリカ横断は12/24で終わったので、保留数・指輪の数はサーバーだけで変える(売却 sellDiamondRing・変換 usaLadyConvert)。端末の値は使わない。
  // 県庁所在地クイズの生涯正解数(2026-11-01〜)。増えていくだけの値なので、
  // 既存値より大きいときだけ更新する(複数端末での巻き戻り防止)。
  if (body.capitalQuizCorrectTotal !== undefined) {
    const submittedCapitalQuizTotal = Math.max(0, Math.floor(Number(body.capitalQuizCorrectTotal)) || 0);
    if (submittedCapitalQuizTotal > (Number(row.capitalQuizCorrectTotal) || 0)) {
      set('capital_quiz_correct_total', submittedCapitalQuizTotal);
    }
  }
  // 県庁所在地クイズ・イージーモード(通常版と独立した進捗)の生涯正解数。
  if (body.capitalQuizEasyCorrectTotal !== undefined) {
    const submittedCapitalQuizEasyTotal = Math.max(0, Math.floor(Number(body.capitalQuizEasyCorrectTotal)) || 0);
    if (submittedCapitalQuizEasyTotal > (Number(row.capitalQuizEasyCorrectTotal) || 0)) {
      set('capital_quiz_easy_correct_total', submittedCapitalQuizEasyTotal);
    }
  }
  // 富士登山(2026年10月限定)の山頂到達フラグ・勇者の剣の所持数。山頂到達は
  // 一度trueになったら戻らない実績フラグなのでOR(どちらか一方でも達成済みなら
  // 達成済み)でマージする。剣の所持数はironWallCharges等と同じくクライアントを
  // 信頼してそのままSETする(0または1、1回使うと壊れて消える消費アイテム)。
  if (body.fujiSummitReached !== undefined) {
    const mergedFujiSummit = !!row.fujiSummitReached || !!body.fujiSummitReached;
    if (mergedFujiSummit !== !!row.fujiSummitReached) set('fuji_summit_reached', mergedFujiSummit);
  }
  // 勇者の剣の所持数は、他の消費アイテム(鉄壁の盾等)と違って「端末を信頼して
  // そのままSET」すると、保護者用端末など別セッションが剣を入手する前の古い
  // キャッシュ値(0)を後から送ってしまい、既に入手済みの1を巻き戻す不具合に
  // なる(2026-10-03、00220で確認)。滅多に変化しないフラグ的な性質の値なので、
  // 大きい方を採用するマージ方式にする(実際に使った時の減少はuseYushaSword側の
  // 専用エンドポイントでサーバー確定処理として行う)。
  if (body.yushaSwordCount !== undefined) {
    const submittedSwordCount = Math.max(0, Math.min(1, Math.floor(Number(body.yushaSwordCount)) || 0));
    if (submittedSwordCount > (Number(row.yushaSwordCount) || 0)) set('yusha_sword_count', submittedSwordCount);
  }
  if (body.yushaSwordObtained !== undefined) {
    const mergedYushaSwordObtained = !!row.yushaSwordObtained || !!body.yushaSwordObtained;
    if (mergedYushaSwordObtained !== !!row.yushaSwordObtained) set('yusha_sword_obtained', mergedYushaSwordObtained);
  }
  // 富士登山の到達合目(fujiStation)は進んでいる方(大きい方)を採用する。合目が
  // 進んでいれば今の区間の連続正解数・タイムアタック開始時刻もクライアント側の
  // 値に揃え、同じ合目なら連続正解数だけ大きい方を採用する(端末をまたいでも
  // 進捗が巻き戻らないようにするため)。
  let mergedFujiStation = Number(row.fujiStation) || 0;
  let mergedFujiLegStreak = Number(row.fujiLegStreak) || 0;
  let mergedFujiTimeAttackStartedAt = row.fujiTimeAttackStartedAt || null;
  if (body.fujiStation !== undefined) {
    const bodyFujiStation = Math.max(0, Math.min(10, Math.floor(Number(body.fujiStation)) || 0));
    const rowFujiStation = Number(row.fujiStation) || 0;
    if (bodyFujiStation > rowFujiStation) {
      mergedFujiStation = bodyFujiStation;
      mergedFujiLegStreak = Math.max(0, Math.floor(Number(body.fujiLegStreak)) || 0);
      mergedFujiTimeAttackStartedAt = body.fujiTimeAttackStartedAt ? String(Math.floor(Number(body.fujiTimeAttackStartedAt))) : null;
      set('fuji_station', mergedFujiStation);
      set('fuji_leg_streak', mergedFujiLegStreak);
      set('fuji_time_attack_started_at', mergedFujiTimeAttackStartedAt);
    } else if (bodyFujiStation === rowFujiStation) {
      const bodyLegStreak = Math.max(0, Math.floor(Number(body.fujiLegStreak)) || 0);
      if (bodyLegStreak > (Number(row.fujiLegStreak) || 0)) {
        mergedFujiLegStreak = bodyLegStreak;
        set('fuji_leg_streak', mergedFujiLegStreak);
      }
    }
  }
  // 富士下山(ボーナスステージ)の到達合目・区間連続正解数は、ironWallCharges等と
  // 同じくクライアントを信頼してそのままSETする(簡易な仕様の付随機能のため)。
  if (body.fujiDescentStation !== undefined) {
    set('fuji_descent_station', Math.max(0, Math.min(10, Math.floor(Number(body.fujiDescentStation)) || 0)));
  }
  if (body.fujiDescentLegStreak !== undefined) {
    set('fuji_descent_leg_streak', Math.max(0, Math.floor(Number(body.fujiDescentLegStreak)) || 0));
  }
  // 富士下山の成功(5合目到着)も一度trueになったら戻らない実績フラグ(成功後は再挑戦不可)。
  let mergedFujiDescentCompleted = !!row.fujiDescentCompleted;
  if (body.fujiDescentCompleted !== undefined) {
    mergedFujiDescentCompleted = !!row.fujiDescentCompleted || !!body.fujiDescentCompleted;
    if (mergedFujiDescentCompleted !== !!row.fujiDescentCompleted) set('fuji_descent_completed', mergedFujiDescentCompleted);
  }
  // 入山料を払って今の挑戦を開始した時刻。ironWallCharges等と同じくクライアントを
  // 信頼してそのままSETする(挑戦開始でDate.now()、成功/救助でnullに戻る)。
  if (body.fujiClimbStartedAt !== undefined) {
    set('fuji_climb_started_at', body.fujiClimbStartedAt ? String(Math.floor(Number(body.fujiClimbStartedAt))) : null);
  }
  // 連続学習日数の称号(7日/15日/30日)：一度trueになったら戻らない実績フラグ
  // なので、富士登山の山頂到達と同じくOR(どちらか一方でも達成済みなら達成済み)で
  // マージする(studyStreak自体は「現在の連続日数」で日をまたぐとリセットされうる
  // ため、称号を生の値と直接比較すると過去に達成した称号が消えてしまうバグになる)。
  let mergedStreak7Title = !!row.streak7TitleEarned;
  if (body.streak7TitleEarned !== undefined) {
    mergedStreak7Title = !!row.streak7TitleEarned || !!body.streak7TitleEarned;
    if (mergedStreak7Title !== !!row.streak7TitleEarned) set('streak7_title_earned', mergedStreak7Title);
  }
  let mergedStreak15Title = !!row.streak15TitleEarned;
  if (body.streak15TitleEarned !== undefined) {
    mergedStreak15Title = !!row.streak15TitleEarned || !!body.streak15TitleEarned;
    if (mergedStreak15Title !== !!row.streak15TitleEarned) set('streak15_title_earned', mergedStreak15Title);
  }
  let mergedStreak30Title = !!row.streak30TitleEarned;
  if (body.streak30TitleEarned !== undefined) {
    mergedStreak30Title = !!row.streak30TitleEarned || !!body.streak30TitleEarned;
    if (mergedStreak30Title !== !!row.streak30TitleEarned) set('streak30_title_earned', mergedStreak30Title);
  }
  // お鉢巡り成功も富士登山の山頂到達と同じく一度trueになったら戻らない実績フラグ。
  let mergedOhachiCompleted = !!row.ohachiCompleted;
  if (body.ohachiCompleted !== undefined) {
    mergedOhachiCompleted = !!row.ohachiCompleted || !!body.ohachiCompleted;
    if (mergedOhachiCompleted !== !!row.ohachiCompleted) set('ohachi_completed', mergedOhachiCompleted);
  }
  // お鉢巡りイージーモードの成功も同じく一度trueになったら戻らない実績フラグ
  // (通常版ohachiCompletedとは独立)。
  let mergedOhachiEasyCompleted = !!row.ohachiEasyCompleted;
  if (body.ohachiEasyCompleted !== undefined) {
    mergedOhachiEasyCompleted = !!row.ohachiEasyCompleted || !!body.ohachiEasyCompleted;
    if (mergedOhachiEasyCompleted !== !!row.ohachiEasyCompleted) set('ohachi_easy_completed', mergedOhachiEasyCompleted);
  }
  // アメリカ横断の成功も同じく一度trueになったら戻らない実績フラグ(成功後は再挑戦不可)。
  let mergedUsaCrossingCompleted = !!row.usaCrossingCompleted;
  if (body.usaCrossingCompleted !== undefined) {
    mergedUsaCrossingCompleted = !!row.usaCrossingCompleted || !!body.usaCrossingCompleted;
    if (mergedUsaCrossingCompleted !== !!row.usaCrossingCompleted) set('usa_crossing_completed', mergedUsaCrossingCompleted);
  }
  // アメリカ横断の挑戦中の状態(2026-11-16〜、別の端末でも続きから)。更新時刻が新しいほうを採用する。
  // 周回数(laps)は大きいほう、seed7(7周目の種・実を受け取り済み)はサーバーだけが立てる(2026-11-16〜 周回制)。
  const prevUsaRun = row.usaCrossingRun || null;
  let mergedUsaCrossingRun = prevUsaRun;
  if (body.usaCrossingRun && typeof body.usaCrossingRun === 'object') {
    const r = body.usaCrossingRun;
    const prevLaps = Number(prevUsaRun && prevUsaRun.laps) || 0;
    let laps = Math.max(prevLaps, Math.max(0, Math.min(999, Math.floor(Number(r.laps)) || 0)));
    const run = {
      active: !!r.active,
      paused: !r.active && !!r.paused, // ⏸ お休み中(進んだ州はそのまま。2026-12-17 先生の指示)
      progress: Math.max(0, Math.min(50, Math.floor(Number(r.progress)) || 0)),
      correct: Math.max(0, Math.min(4, Math.floor(Number(r.correct)) || 0)),
      updatedAt: Math.max(0, Math.min(Date.now() + 10 * 60 * 1000, Number(r.updatedAt) || 0)),
      laps,
      seed7: !!(prevUsaRun && prevUsaRun.seed7),
      gachaUsed: Math.max(0, Math.floor(Number(prevUsaRun && prevUsaRun.gachaUsed)) || 0),
      // 最後に周を達成した日(1日1周まで、2026-11-20〜)。新しいほう(今日まで)を採用する。
      lastLapDay: (() => {
        const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? String(d) : '';
        const today = dateKeyTokyo(new Date());
        const p = ok(prevUsaRun && prevUsaRun.lastLapDay);
        let c = ok(r.lastLapDay); if (c > today) c = today;
        return c > p ? c : p;
      })(),
      // 拾ったメダル(この旅の分)は端末の記録、メダルでふえたガチャの回数は大きいほう(1回の同期で+30まで)。2026-11-22〜
      medalsDelivered: Math.max(0, Math.min(99, Math.floor(Number(r.medalsDelivered)) || 0)),
      medalsKept: Math.max(0, Math.min(99, Math.floor(Number(r.medalsKept)) || 0)),
      medalSpins: (() => {
        const p = Math.max(0, Math.floor(Number(prevUsaRun && prevUsaRun.medalSpins)) || 0);
        const c = Math.max(0, Math.floor(Number(r.medalSpins)) || 0);
        return Math.max(p, Math.min(c, p + 30));
      })(),
    };
    // その日に達成した周の数(平日1周・土日3周まで)
    {
      const pDay = String((prevUsaRun && prevUsaRun.lastLapDay) || '');
      const pCnt = Math.max(0, Math.min(3, Math.floor(Number(prevUsaRun && prevUsaRun.lapsOnDay)) || 0)) || (pDay ? 1 : 0);
      const cCnt = Math.max(0, Math.min(3, Math.floor(Number(r.lapsOnDay)) || 0)) || (run.lastLapDay ? 1 : 0);
      run.lapsOnDay = run.lastLapDay !== pDay ? cCnt : (String(r.lastLapDay || '') === pDay ? Math.max(pCnt, cCnt) : pCnt);
      // 1日に達成できる周の数(平日1・土日3)をこえてふえた分は数えない(バグ報告#204：2台の端末で土曜に4周になった)
      const limFor = (d) => { const w = new Date(d + 'T12:00:00+09:00').getUTCDay(); return w === 0 || w === 6 ? 3 : 1; };
      if (id !== '00001' && laps > prevLaps && run.lastLapDay) {
        const allowed = run.lastLapDay === pDay ? Math.max(0, limFor(pDay) - pCnt) : limFor(run.lastLapDay);
        if (laps - prevLaps > allowed) { laps = prevLaps + allowed; run.laps = laps; run.lapsOnDay = Math.min(run.lapsOnDay, limFor(run.lastLapDay)); }
      }
    }
    const cur = Number(prevUsaRun && prevUsaRun.updatedAt) || 0;
    let next = null;
    if (run.updatedAt > cur) next = run;
    else if (laps > prevLaps || run.lastLapDay !== String((prevUsaRun && prevUsaRun.lastLapDay) || '') || run.lapsOnDay !== (Number(prevUsaRun && prevUsaRun.lapsOnDay) || 0) || run.medalSpins !== (Number(prevUsaRun && prevUsaRun.medalSpins) || 0)) next = Object.assign({}, prevUsaRun, { laps, lastLapDay: run.lastLapDay, lapsOnDay: run.lapsOnDay, medalSpins: run.medalSpins });
    if (next) {
      mergedUsaCrossingRun = next;
      values.push(JSON.stringify(next)); sets.push('usa_crossing_run = $' + values.length + '::jsonb');
    }
  }
  // 宝箱・鍵・指輪(所持数)：ironWallCharges/steelArmorChargesと同じく、日常の
  // 増減(宝箱の獲得、指輪をシールドとして使った消費など)はクライアントを信頼して
  // そのままSETする(MPが直接動く購入・開封・売却は専用エンドポイントで
  // サーバー検証のうえ実行されるため、ここではその結果を追認するだけになる)。
  const TREASURE_ITEM_KEYS_ = [
    'chestBronze', 'chestSilver', 'chestGold', 'chestRainbow',
    'keyBronze', 'keySilver', 'keyGold', 'keyRainbow',
    'ringBronze', 'ringSilver', 'ringGold', 'ringRainbow',
    'ringShieldChargesSilver', 'ringShieldChargesGold', 'ringShieldChargesRainbow',
  ];
  // 古い端末の同期で、売った指輪・使った鍵・開けた宝箱の数が戻り、何度も売れてしまう
  // 不具合があった(2026-11-01 treasure_logで確認)。サーバーで宝箱・鍵・指輪を動かすたびに
  // treasure_revを1つ進め、端末が知っている番号より新しい変更がサーバーにあれば
  // その端末の数では上書きせず、サーバーの数を返して端末側を揃えさせる。
  const serverTreasureRev = Number(row.treasureRev) || 0;
  const clientTreasureRev = (body.treasureRev === undefined || body.treasureRev === null) ? -1 : (Math.floor(Number(body.treasureRev)) || 0);
  const treasureStale = body.treasureItems !== undefined && clientTreasureRev < serverTreasureRev;
  if (treasureStale && body.treasureItems && typeof body.treasureItems === 'object') {
    const serverItems = row.treasureItems || {};
    const raisedStale = Object.keys(body.treasureItems).filter((k) => /^(ring|key|chest)(Bronze|Silver|Gold|Rainbow)$/.test(k)
      && (Math.floor(Number(body.treasureItems[k])) || 0) > (Math.floor(Number(serverItems[k])) || 0));
    if (raisedStale.length) {
      try {
        await sql().query(
          "INSERT INTO treasure_log (ts, student_id, name, action, detail, mp, points_after, items_after) VALUES (now(), $1, $2, 'syncStaleBlocked', $3, 0, $4, $5)",
          [id, row.name, raisedStale.map((k) => k + ':' + (Number(serverItems[k]) || 0) + '<' + body.treasureItems[k]).join(',') + ' rev' + clientTreasureRev + '<' + serverTreasureRev, row.points, JSON.stringify(serverItems)]
        );
      } catch (e) { console.error('treasure log failed', e); }
    }
  }
  if (!treasureStale && body.treasureItems !== undefined && typeof body.treasureItems === 'object' && body.treasureItems !== null) {
    const items = {};
    const serverItems = row.treasureItems || {};
    TREASURE_ITEM_KEYS_.forEach((key) => {
      if (body.treasureItems[key] !== undefined) {
        items[key] = Math.max(0, Math.floor(Number(body.treasureItems[key])) || 0);
      }
      // 鍵は端末で減ることがない(減るのは宝箱を開ける専用エンドポイントだけで、そこでサーバーの値も減る)ので、
      // サーバーより少ない値では上書きしない。先生がサーバー側で配った鍵が、開きっぱなしの古い端末の
      // 同期で消えてしまっていた(2026-10-29 おわびの鍵の配布で発覚)。
      if (/^key/.test(key)) {
        const sv = Math.max(0, Math.floor(Number(serverItems[key])) || 0);
        if (sv > (items[key] || 0)) items[key] = sv;
      }
      // 指輪は端末では増えない(宝箱を開ける専用エンドポイントでしか増えない)ので、サーバーより多い値は採用しない。
      if (/^ring(Bronze|Silver|Gold|Rainbow)$/.test(key)) {
        const sv = Math.max(0, Math.floor(Number(serverItems[key])) || 0);
        if ((items[key] || 0) > sv) items[key] = sv;
      }
    });
    // 読み込み後に開封・売却などでtreasure_revが進んでいたら(同時通信)、古い数で上書きしない。
    values.push(JSON.stringify(items));
    sets.push(`treasure_items = CASE WHEN treasure_rev = ${serverTreasureRev} THEN $${values.length}::jsonb ELSE treasure_items END`);
    // 指輪・鍵は端末では増えない(増えるのは宝箱を開ける/鍵を買う専用エンドポイントだけ)ので、
    // 同期でサーバーより増えたら記録しておく(古い端末の同期で数が戻る不具合の調査用、2026-10-31〜)。
    const raised = TREASURE_ITEM_KEYS_.filter((k) => /^(ring|key)(Bronze|Silver|Gold|Rainbow)$/.test(k)
      && (items[k] || 0) > (Math.max(0, Math.floor(Number(serverItems[k])) || 0)));
    if (raised.length) {
      const detail = raised.map((k) => k + ':' + (Number(serverItems[k]) || 0) + '>' + items[k]).join(',');
      try {
        await sql().query(
          "INSERT INTO treasure_log (ts, student_id, name, action, detail, mp, points_after, items_after) VALUES (now(), $1, $2, 'syncRaise', $3, 0, $4, $5)",
          [id, row.name, detail, row.points, JSON.stringify(items)]
        );
      } catch (e) { console.error('treasure log failed', e); }
    }
  }
  // 宝石も宝箱の中身(treasureItems)と同じく、増減(宝箱を開けた時の獲得・売却)は
  // 専用エンドポイントでサーバー検証済みのため、ここではクライアントを信頼して
  // そのままSETする。
  // goldNecklace：金のネックレス(2026-11-13〜、shop.js)。宝石ではないが同じ gem_items に入れている
  const GEM_ITEM_KEYS_ = ['gemRedDiamond', 'gemBlueDiamond', 'gemPinkDiamond', 'gemDiamond', 'gemRuby', 'gemEmerald', 'gemSapphire', 'goldNecklace'];
  // 宝石も宝箱・鍵・指輪と同じtreasure_revで管理する(古い端末の同期で売った宝石が戻らないように、2026-11-01)。
  const gemStale = body.gemItems !== undefined && clientTreasureRev < serverTreasureRev;
  if (!gemStale && body.gemItems !== undefined && typeof body.gemItems === 'object' && body.gemItems !== null) {
    const gems = {};
    GEM_ITEM_KEYS_.forEach((key) => {
      if (body.gemItems[key] !== undefined) {
        gems[key] = Math.max(0, Math.floor(Number(body.gemItems[key])) || 0);
      }
    });
    values.push(JSON.stringify(gems));
    sets.push(`gem_items = CASE WHEN treasure_rev = ${serverTreasureRev} THEN $${values.length}::jsonb ELSE gem_items END`);
  }
  // 魔法の書の所持冊数：ironWallCharges/treasureItemsと同じく、ボス戦での消費は
  // クライアントを信頼してそのままSETする(購入時のMP消費は専用エンドポイントで
  // サーバー検証済み)。
  // app.js側のSPELLBOOKS_のidと揃えること。
  const SPELLBOOK_ELEMENTS_ = [
    'fire', 'ice', 'thunder',
    'rock', 'quake',
    'lightarrow', 'angellight', 'holyburst',
    'darkchain', 'darkwave', 'darkdragon', 'demonwave', 'darkcollapse',
  ];
  if (body.spellbooks !== undefined && typeof body.spellbooks === 'object' && body.spellbooks !== null) {
    const books = {};
    SPELLBOOK_ELEMENTS_.forEach((el) => {
      if (body.spellbooks[el] !== undefined) {
        books[el] = Math.max(0, Math.floor(Number(body.spellbooks[el])) || 0);
      }
    });
    set('spellbooks', JSON.stringify(books));
  }
  if (body.worldLap !== undefined && body.worldLapStartLevel !== undefined) {
    const submittedWorldLap = Math.max(1, Math.floor(Number(body.worldLap)) || 1);
    const submittedWorldLapStartLevel = Math.max(100, Math.floor(Number(body.worldLapStartLevel)) || 100);
    const currentWorldLap = Number(row.worldLap) || 1;
    if (submittedWorldLap > currentWorldLap) {
      set('world_lap', submittedWorldLap);
      set('world_lap_start_level', submittedWorldLapStartLevel);
      if (body.worldBossDefeated !== undefined) {
        const wb = (body.worldBossDefeated && typeof body.worldBossDefeated === 'object') ? body.worldBossDefeated : {};
        set('world_boss_defeated', JSON.stringify(wb));
      }
    } else if (submittedWorldLap === currentWorldLap && body.worldBossDefeated !== undefined) {
      const submitted = (body.worldBossDefeated && typeof body.worldBossDefeated === 'object') ? body.worldBossDefeated : {};
      const merged = Object.assign({}, row.worldBossDefeated);
      Object.keys(submitted).forEach((k) => { if (submitted[k]) merged[k] = true; });
      set('world_boss_defeated', JSON.stringify(merged));
    }
  }
  if (body.worldAllies !== undefined) {
    const submitted = Array.isArray(body.worldAllies) ? body.worldAllies : [];
    // 周が変わった直後は、前の周の仲間(worldAllies)を引きずらないよう和集合ではなく
    // 申告値でそのまま置き換える(world_boss_defeatedのリセットと同じ扱い)。
    const merged = lapIncrementing ? submitted.slice() : row.worldAllies.slice();
    if (!lapIncrementing) {
      submitted.forEach((code) => { if (!merged.includes(code)) merged.push(code); });
    }
    set('world_allies', JSON.stringify(merged));
  }

  // 実際に勉強(進捗の同期)している間はlast_loginも更新し続ける。以前はクライアントが
  // 1時間おきにgetPointsを呼んで更新していたが、放置中のタブからもDBへアクセスが続き
  // Neonがスリープできなかったため、普段の通信に相乗りさせる形に変更した(追加クエリなし)。
  set('last_login', new Date().toISOString());

  values.push(id);
  const pointsRes = await sql().query(`UPDATE students SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING points, dragon_sword_count, speed_seed_count`, values);
  const pointsNow = pointsRes.length ? Number(pointsRes[0].points) || 0 : finalPoints;

  return {
    ok: true, points: pointsNow, bonusAwarded, prefectureBonusAwarded, continentBonusAwarded,
    wisdomFruitCount: syncedWisdomFruitCount, effortSeedCount: syncedEffortSeedCount, wisdomSeedCount: syncedWisdomSeedCount,
    dragonSwordCount: pointsRes.length ? Number(pointsRes[0].dragon_sword_count) || 0 : (Number(row.dragonSwordCount) || 0),
    speedSeedCount: pointsRes.length ? Number(pointsRes[0].speed_seed_count) || 0 : (Number(row.speedSeedCount) || 0),
    itemDelta: true, ackSwordDrops: itemEv.swordIds, ackSeedUses: itemEv.seedIds,
    cursed: !!row.cursed || ailmentUp.cursed === true, zombified: !!row.zombified || ailmentUp.zombified === true,
    treasureRev: serverTreasureRev, treasureStale: treasureStale || gemStale, treasureItems: (treasureStale || gemStale) ? (row.treasureItems || {}) : undefined,
    gemItems: (treasureStale || gemStale) ? (row.gemItems || {}) : undefined,
    completionBonusesAwarded, categoryRanks: mergedCategoryRanks, hpLoginBonusDate: mergedHpLoginBonusDate,
    fujiSummitReached: (body.fujiSummitReached !== undefined) ? (!!row.fujiSummitReached || !!body.fujiSummitReached) : !!row.fujiSummitReached,
    yushaSwordObtained: (body.yushaSwordObtained !== undefined) ? (!!row.yushaSwordObtained || !!body.yushaSwordObtained) : !!row.yushaSwordObtained,
    fujiStation: mergedFujiStation, fujiLegStreak: mergedFujiLegStreak, fujiTimeAttackStartedAt: mergedFujiTimeAttackStartedAt,
    streak7TitleEarned: mergedStreak7Title, streak15TitleEarned: mergedStreak15Title, streak30TitleEarned: mergedStreak30Title,
    ohachiCompleted: mergedOhachiCompleted,
    ohachiEasyCompleted: mergedOhachiEasyCompleted,
    usaCrossingCompleted: mergedUsaCrossingCompleted,
    usaCrossingRun: mergedUsaCrossingRun,
    fujiDescentCompleted: mergedFujiDescentCompleted,
    // マージ後の「今日の状態」を呼び出し元の端末へ返す。これにより、その端末が
    // 他の端末より遅れていた場合(例: 別端末で先に今日の上限まで稼いでいた場合)でも、
    // 次の描画からは正しい残り上限・ミッション達成状況にすぐ揃う。
    pointsDate: today, pointsTodayCalc: newTodayCalc, pointsTodayWord: newTodayWord, pointsTodayBonus: newTodayBonus, pointsTodayScience: newTodayScience, pointsTodayNews: newTodayNews, pointsTodaySakuzu: newTodaySakuzu,
    missionDate: today, missionCorrect: newMissionCorrect, missionClaimed: newMissionClaimed,
  };
}

async function handleSaveAvatar(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_fields' };

  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  // アバター作成は2026-08-27から全生徒に開放(以前はレベル300またはMP10000が必要
  // だった)。MPの消費も無いため、ここでの条件判定は行わない。

  const sel = body.avatar;
  if (!sel || typeof sel !== 'object') return { ok: false, error: 'invalid_avatar' };

  // 写真アバター：保護者の同意(photo_avatar_consent)がある生徒だけが使える。
  // 写真は外部に公開URLを作らず、画像データそのものをこの列に保存する。avatarは
  // 本人へのログイン応答でしか返さないため、他の生徒やランキングには出ない。
  if (sel.photo !== undefined) {
    if (!row.photoAvatarConsent) return { ok: false, error: 'photo_not_allowed' };
    const photo = String(sel.photo || '');
    if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(photo)) {
      return { ok: false, error: 'invalid_avatar' };
    }
    if (photo.length > 220000) return { ok: false, error: 'photo_too_large' };
    await sql().query('UPDATE students SET avatar = $1 WHERE id = $2', [JSON.stringify({ photo }), id]);
    return { ok: true };
  }

  // イラストプリセット方式(2026-08〜)：組み合わせ式のパーツではなく、完成イラストの
  // 一覧から1つ選ぶだけの形式。presetが指定されていればこちらを優先する。
  if (sel.preset !== undefined) {
    const presetId = String(sel.preset || '').trim();
    if (!/^[a-zA-Z0-9]{1,20}$/.test(presetId)) return { ok: false, error: 'invalid_avatar' };
    if (XMAS_AVATAR_RE.test(presetId)) {
      const owned = await xmasOwned_(id);
      if (!owned.includes(presetId)) {
        if (!XMAS_AVATAR_SALE_DAYS.includes(dateKeyTokyo(new Date()))) return { ok: false, error: 'xmas_closed' };
        if ((Number(row.points) || 0) < XMAS_AVATAR_COST_MP) return { ok: false, error: 'insufficient_points' };
        const ins = await sql().query(
          'INSERT INTO xmas_avatar_owned (student_id, preset_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING preset_id', [id, presetId]);
        if (ins.length === 0) { // 同時に2回押したとき：もう買えているので無料で切りかえ
          await sql().query('UPDATE students SET avatar = $1 WHERE id = $2', [JSON.stringify({ preset: presetId }), id]);
          return { ok: true, owned: await xmasOwned_(id) };
        }
        const up = await sql().query(
          'UPDATE students SET avatar = $1, points = points - $2 WHERE id = $3 AND points >= $2 RETURNING points',
          [JSON.stringify({ preset: presetId }), XMAS_AVATAR_COST_MP, id]
        );
        if (up.length === 0) {
          await sql().query('DELETE FROM xmas_avatar_owned WHERE student_id = $1 AND preset_id = $2', [id, presetId]);
          return { ok: false, error: 'insufficient_points' };
        }
        await require('./shop').logShopPurchase_(id, row, 'クリスマスアバター', XMAS_AVATAR_COST_MP);
        return { ok: true, costMp: XMAS_AVATAR_COST_MP, remainingPoints: Number(up[0].points) || 0, owned: owned.concat([presetId]) };
      }
      await sql().query('UPDATE students SET avatar = $1 WHERE id = $2', [JSON.stringify({ preset: presetId }), id]);
      return { ok: true, owned };
    }
    // ハロウィン用アバター(2026-10-25〜)：変更するたびに50MP。今と同じものを保存し直すだけなら無料。
    if (/^hw(boy|girl)[1-6]$/.test(presetId)) {
      const current = row.avatar && row.avatar.preset;
      if (current !== presetId) {
        if ((Number(row.points) || 0) < HALLOWEEN_AVATAR_COST_MP) return { ok: false, error: 'insufficient_points' };
        const up = await sql().query(
          'UPDATE students SET avatar = $1, points = points - $2 WHERE id = $3 AND points >= $2 RETURNING points',
          [JSON.stringify({ preset: presetId }), HALLOWEEN_AVATAR_COST_MP, id]
        );
        if (up.length === 0) return { ok: false, error: 'insufficient_points' };
        await require('./shop').logShopPurchase_(id, row, 'ハロウィンアバター', HALLOWEEN_AVATAR_COST_MP);
        return { ok: true, costMp: HALLOWEEN_AVATAR_COST_MP, remainingPoints: Number(up[0].points) || 0 };
      }
    }
    await sql().query('UPDATE students SET avatar = $1 WHERE id = $2', [JSON.stringify({ preset: presetId }), id]);
    return { ok: true };
  }

  const keys = ['hair', 'face', 'skin', 'hairColor', 'outfitColor'];
  const clean = {};
  for (const k of keys) {
    const v = String(sel[k] || '').trim();
    if (!/^[a-zA-Z0-9]{1,20}$/.test(v)) return { ok: false, error: 'invalid_avatar' };
    clean[k] = v;
  }

  await sql().query('UPDATE students SET avatar = $1 WHERE id = $2', [JSON.stringify(clean), id]);
  return { ok: true };
}

module.exports = { handleSyncPoints, handleSaveAvatar, handleXmasAvatarStatus };
