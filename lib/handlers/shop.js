const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo, monthKeyTokyo } = require('../util');
// app.js側のPOINTS_DAILY_CAP_CALC+WORD+SCIENCEと必ず揃えること。
const POINTS_DAILY_CAP_TOTAL_SERVER = 100;

// なんでも屋での購入履歴を00001が確認できるよう記録する(2026-09-30〜)。
// 保持期間は直近2ヶ月分のみ(handleShopPurchaseHistory側で古い分をふるい落とす
// だけで、行自体の自動削除は行っていない。将来的に容量が気になれば別途
// クリーンアップを検討する)。
async function logShopPurchase_(id, row, itemLabel, costMp) {
  await sql().query(
    'INSERT INTO shop_purchase_log (ts, student_id, name, grade, item_label, cost_mp) VALUES (now(), $1, $2, $3, $4, $5)',
    [id, row.name, row.grade, itemLabel, costMp]
  );
}

// 00001限定：直近2ヶ月分のなんでも屋購入履歴を新しい順に返す。
async function handleShopPurchaseHistory(body) {
  const adminId = String(body.id || '').trim();
  if (adminId !== '00001') return { ok: false, error: 'forbidden' };
  const rows = await sql().query(
    "SELECT ts, student_id, name, grade, item_label, cost_mp FROM shop_purchase_log WHERE ts >= now() - interval '2 months' ORDER BY ts DESC LIMIT 500"
  );
  return { ok: true, rows };
}

// ボン・ミスコの呪いを解くための「AKRの祈り」。呪い状態自体はバトル演出用の
// フラグでクライアント側(localStorage)だけが持っており、サーバー側では
// MPの消費だけを検証・実行する(MP交換=redeemGiftと同じ、サーバー確定方式)。
const AKR_PRAYER_COST_MP = 30; // 2026-11-01〜(それまでは100MP)。app.jsと揃えること。

async function handleAkrPrayer(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < AKR_PRAYER_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remaining = row.points - AKR_PRAYER_COST_MP;
  // 呪いが解けたことも記録する(2026-11-12〜、ほかの端末でも解けるように)
  await sql().query('UPDATE students SET points = $1, cursed = false WHERE id = $2', [remaining, id]);
  await logShopPurchase_(id, row, 'AKRの祈り', AKR_PRAYER_COST_MP);
  return { ok: true, remainingPoints: remaining };
}

// ゾンビ化を治す「ゾンビワクチン」。ゾンビ化状態自体はAKRの祈り/呪いと同じく
// バトル演出用のフラグでクライアント側(localStorage)だけが持っており、
// サーバー側ではMPの消費だけを検証・実行する。
const ZOMBIE_VACCINE_COST_MP = 30; // 2026-11-12〜(それまでは100MP)。app.jsと揃えること。

async function handleZombieVaccine(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < ZOMBIE_VACCINE_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remaining = row.points - ZOMBIE_VACCINE_COST_MP;
  // ゾンビ化が治ったことも記録する(2026-11-12〜、ほかの端末でも治るように)
  await sql().query('UPDATE students SET points = $1, zombified = false WHERE id = $2', [remaining, id]);
  await logShopPurchase_(id, row, 'ゾンビワクチン', ZOMBIE_VACCINE_COST_MP);
  return { ok: true, remainingPoints: remaining };
}

// 酸素缶：富士登山の高山病を治す。ゾンビワクチンと同じく、高山病状態自体は
// バトル演出用のフラグでクライアント側(localStorage)だけが持っており、
// サーバー側ではMPの消費だけを検証・実行する。
const OXYGEN_CAN_COST_MP = 100;

async function handleBuyOxygenCan(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < OXYGEN_CAN_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remaining = row.points - OXYGEN_CAN_COST_MP;
  await sql().query('UPDATE students SET points = $1 WHERE id = $2', [remaining, id]);
  await logShopPurchase_(id, row, '酸素缶', OXYGEN_CAN_COST_MP);
  return { ok: true, remainingPoints: remaining };
}

// 刀を研ぐ：使用済みで壊れた「勇者の剣」を、再び1回使えるように直す。100MP(2026-11-26〜、前は500MP)。
// 剣を一度も手に入れていない、またはまだ壊れていない(所持数が1のまま)場合は
// 研ぐ必要がないのでエラーを返す。
const SHARPEN_SWORD_COST_MP = 100; // 2026-11-26 先生の指示で500→100MP

async function handleSharpenSword(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (!row.yushaSwordObtained) return { ok: false, error: 'no_sword' };
  if (row.yushaSwordCount > 0) return { ok: false, error: 'already_usable' };
  if (row.points < SHARPEN_SWORD_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remaining = row.points - SHARPEN_SWORD_COST_MP;
  await sql().query('UPDATE students SET points = $1, yusha_sword_count = 1 WHERE id = $2', [remaining, id]);
  await logShopPurchase_(id, row, '刀を研ぐ', SHARPEN_SWORD_COST_MP);
  return { ok: true, remainingPoints: remaining, yushaSwordCount: 1 };
}

// 薬草：300MPでHPを100増やせる、なんでも屋の常設アイテム。
const HERB_COST_MP = 300;
const HERB_HP_GAIN = 100;

async function handleBuyHerb(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < HERB_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - HERB_COST_MP;
  const newHp = (Number(row.hp) || 0) + HERB_HP_GAIN;
  await sql().query('UPDATE students SET points = $1, hp = $2 WHERE id = $3', [remainingPoints, newHp, id]);
  await logShopPurchase_(id, row, '薬草', HERB_COST_MP);
  return { ok: true, remainingPoints, hp: newHp };
}

// 爆裂薬草：薬草の上位版。1000MPでHPを400増やせる。
const BAKUHERB_COST_MP = 1000;
const BAKUHERB_HP_GAIN = 400;

async function handleBuyBakuHerb(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < BAKUHERB_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - BAKUHERB_COST_MP;
  const newHp = (Number(row.hp) || 0) + BAKUHERB_HP_GAIN;
  await sql().query('UPDATE students SET points = $1, hp = $2 WHERE id = $3', [remainingPoints, newHp, id]);
  await logShopPurchase_(id, row, '爆裂薬草', BAKUHERB_COST_MP);
  return { ok: true, remainingPoints, hp: newHp };
}

// 超絶薬草：爆裂薬草のさらに上位版。3000MPでHPを1500増やせる。
const CHOUHERB_COST_MP = 3000;
const CHOUHERB_HP_GAIN = 1500;

async function handleBuyChouHerb(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < CHOUHERB_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - CHOUHERB_COST_MP;
  const newHp = (Number(row.hp) || 0) + CHOUHERB_HP_GAIN;
  await sql().query('UPDATE students SET points = $1, hp = $2 WHERE id = $3', [remainingPoints, newHp, id]);
  await logShopPurchase_(id, row, '超絶薬草', CHOUHERB_COST_MP);
  return { ok: true, remainingPoints, hp: newHp };
}

// 命の水：超絶薬草のさらに上位版。5000MPでHPを3000増やせる。
const SEIMEI_MIZU_COST_MP = 5000;
const SEIMEI_MIZU_HP_GAIN = 3000;

async function handleBuySeimeiMizu(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < SEIMEI_MIZU_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - SEIMEI_MIZU_COST_MP;
  const newHp = (Number(row.hp) || 0) + SEIMEI_MIZU_HP_GAIN;
  await sql().query('UPDATE students SET points = $1, hp = $2 WHERE id = $3', [remainingPoints, newHp, id]);
  await logShopPurchase_(id, row, '命の水', SEIMEI_MIZU_COST_MP);
  return { ok: true, remainingPoints, hp: newHp };
}

// 超神水：命の水のさらに上位版。10000MPでHPを7000増やせる(2027-01-01 先生の指示)。
const CHOSHINSUI_COST_MP = 10000;
const CHOSHINSUI_HP_GAIN = 7000;

async function handleBuyChoshinsui(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < CHOSHINSUI_COST_MP) return { ok: false, error: 'insufficient_points' };
  const r = await sql().query('UPDATE students SET points = points - $1, hp = COALESCE(hp, 0) + $2 WHERE id = $3 AND points >= $1 RETURNING points, hp', [CHOSHINSUI_COST_MP, CHOSHINSUI_HP_GAIN, id]);
  if (!r.length) return { ok: false, error: 'insufficient_points' };
  await logShopPurchase_(id, row, '超神水', CHOSHINSUI_COST_MP);
  return { ok: true, remainingPoints: Number(r[0].points), hp: Number(r[0].hp) };
}

// おにぎり・ステーキの半額キャンペーン共通期間：2026-10-08〜10-12、10-13以降は
// 通常価格に戻る(サーバー側の日付で判定する、クライアントの日付は信用しない)。
const HP_ITEM_SALE_START_ = '2026-10-08';
const HP_ITEM_SALE_END_ = '2026-10-12';
function hpItemSaleActive_() {
  const today = dateKeyTokyo(new Date());
  return today >= HP_ITEM_SALE_START_ && today <= HP_ITEM_SALE_END_;
}

// おにぎり：薬草より手軽なHP回復アイテム。通常50MPでHP+10、キャンペーン中は半額(25MP)。
const ONIGIRI_HP_GAIN = 10;
const ONIGIRI_NORMAL_COST_MP = 50;
const ONIGIRI_SALE_COST_MP = 25;
function onigiriCostMp_() {
  return hpItemSaleActive_() ? ONIGIRI_SALE_COST_MP : ONIGIRI_NORMAL_COST_MP;
}
async function handleBuyOnigiri(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const cost = onigiriCostMp_();
  if (row.points < cost) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - cost;
  const newHp = (Number(row.hp) || 0) + ONIGIRI_HP_GAIN;
  await sql().query('UPDATE students SET points = $1, hp = $2 WHERE id = $3', [remainingPoints, newHp, id]);
  await logShopPurchase_(id, row, 'おにぎり', cost);
  return { ok: true, remainingPoints, hp: newHp, costMp: cost };
}

// 期間限定「川越まつり」の屋台(2026-10-18の1日だけ)。値段と同じだけHPが増える。
// 販売期間はサーバー側の日付で判定する(クライアントの日付は信用しない)。
const FESTIVAL_FOOD_DATE_ = '2026-10-18';
const FESTIVAL_FOODS_ = {
  okonomiyaki: { label: 'お好み焼き', costMp: 30, hpGain: 30 },
  yakisoba: { label: '焼きそば', costMp: 20, hpGain: 20 },
  takoyaki: { label: 'たこ焼き', costMp: 10, hpGain: 10 },
  wataame: { label: '綿あめ', costMp: 5, hpGain: 5 },
};
async function handleBuyFestivalFood(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const food = FESTIVAL_FOODS_[String(body.item || '')];
  if (!food) return { ok: false, error: 'invalid_item' };
  if (dateKeyTokyo(new Date()) !== FESTIVAL_FOOD_DATE_) return { ok: false, error: 'not_on_sale' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < food.costMp) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - food.costMp;
  const newHp = (Number(row.hp) || 0) + food.hpGain;
  await sql().query('UPDATE students SET points = $1, hp = $2 WHERE id = $3', [remainingPoints, newHp, id]);
  await logShopPurchase_(id, row, food.label + '（川越まつり）', food.costMp);
  return { ok: true, remainingPoints, hp: newHp, hpGain: food.hpGain };
}

// ステーキ：おにぎりの上位版。通常100MPでHP+30、キャンペーン中は半額(50MP)。
const STEAK_HP_GAIN = 30;
const STEAK_NORMAL_COST_MP = 100;
const STEAK_SALE_COST_MP = 50;
function steakCostMp_() {
  return hpItemSaleActive_() ? STEAK_SALE_COST_MP : STEAK_NORMAL_COST_MP;
}
async function handleBuySteak(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const cost = steakCostMp_();
  if (row.points < cost) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - cost;
  const newHp = (Number(row.hp) || 0) + STEAK_HP_GAIN;
  await sql().query('UPDATE students SET points = $1, hp = $2 WHERE id = $3', [remainingPoints, newHp, id]);
  await logShopPurchase_(id, row, 'ステーキ', cost);
  return { ok: true, remainingPoints, hp: newHp, costMp: cost };
}

// すばやさの種：100MPで買える消費アイテム。逃げるタイプのレアキャラに
// 間違えて逃げられそうになったとき、所持していれば自動で1個消費されて
// 逃走を防ぐ(クライアント側のバトル処理で判定・消費し、syncPointsで
// 個数をサーバーに反映する。hpと同じ「クライアントを信頼して直接SET」方式)。
const SPEEDSEED_COST_MP = 100;

async function handleBuySpeedSeed(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < SPEEDSEED_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - SPEEDSEED_COST_MP;
  const newCount = (Number(row.speedSeedCount) || 0) + 1;
  await sql().query('UPDATE students SET points = $1, speed_seed_count = $2 WHERE id = $3', [remainingPoints, newCount, id]);
  await logShopPurchase_(id, row, 'すばやさの種', SPEEDSEED_COST_MP);
  return { ok: true, remainingPoints, speedSeedCount: newCount };
}

// 折り紙で作った手裏剣：30MPで1本買える消費アイテム(00001限定プレビュー中)。
// ボス戦で投げると、2回に1回(50%)の確率でボスに100ダメージを与える。すばやさの種と
// 同じく複数本ストックでき、購入のたびに所持数が増える。
const SHURIKEN_COST_MP = 30;
async function handleBuyShuriken(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < SHURIKEN_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - SHURIKEN_COST_MP;
  const newCount = (Number(row.shurikenCount) || 0) + 1;
  await sql().query('UPDATE students SET points = $1, shuriken_count = $2 WHERE id = $3', [remainingPoints, newCount, id]);
  await logShopPurchase_(id, row, '折り紙の手裏剣', SHURIKEN_COST_MP);
  return { ok: true, remainingPoints, shurikenCount: newCount };
}

// 鉄壁の盾：500MPで買える消費アイテム。ボス戦で間違えるたびに自動で1チャージ
// 消費され、そのミスのダメージが半分になる(最大3チャージ)。3回使い切ると
// 壊れて消える。すばやさの種と違い、複数個は保有できない(既に1個持っている間は
// 再購入できない)。
const IRONWALL_COST_MP = 500;
const IRONWALL_MAX_CHARGES = 3;

async function handleBuyIronWall(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if ((Number(row.ironWallCharges) || 0) > 0) return { ok: false, error: 'already_owned' };
  if (row.points < IRONWALL_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - IRONWALL_COST_MP;
  await sql().query('UPDATE students SET points = $1, iron_wall_charges = $2 WHERE id = $3', [remainingPoints, IRONWALL_MAX_CHARGES, id]);
  await logShopPurchase_(id, row, '鉄壁の盾', IRONWALL_COST_MP);
  return { ok: true, remainingPoints, ironWallCharges: IRONWALL_MAX_CHARGES };
}

// 鋼の鎧：100MPで買える消費アイテム。購入日に関わらず、ボス戦以外の間違いのたびに
// 自動で1チャージ消費してHP減少を防ぐ(最大10チャージ)。鉄壁の盾と同じく
// 複数個は保有できず、10回使い切ると壊れて消える。
const STEELARMOR_COST_MP = 100;
const STEELARMOR_MAX_CHARGES = 10;

async function handleBuySteelArmor(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if ((Number(row.steelArmorCharges) || 0) > 0) return { ok: false, error: 'already_owned' };
  if (row.points < STEELARMOR_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - STEELARMOR_COST_MP;
  await sql().query('UPDATE students SET points = $1, steel_armor_charges = $2 WHERE id = $3', [remainingPoints, STEELARMOR_MAX_CHARGES, id]);
  await logShopPurchase_(id, row, '鋼の鎧', STEELARMOR_COST_MP);
  return { ok: true, remainingPoints, steelArmorCharges: STEELARMOR_MAX_CHARGES };
}

// 氷の剣：500MPで買える、世界一周のボス戦専用の攻撃アイテム。勇者の剣と同じ
// 「振るった直後の問題に正解すれば命中」方式(演出はクライアント側)だが、
// 壊れて消えるのではなくチャージ制で最大3回分まで使える。鉄壁の盾・鋼の鎧と
// 同じく複数個は保有できず、使い切ってから再購入する。
const ICESWORD_COST_MP = 500;
const ICESWORD_MAX_CHARGES = 3;

async function handleBuyIceSword(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if ((Number(row.iceSwordCharges) || 0) > 0) return { ok: false, error: 'already_owned' };
  if (row.points < ICESWORD_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - ICESWORD_COST_MP;
  await sql().query('UPDATE students SET points = $1, ice_sword_charges = $2 WHERE id = $3', [remainingPoints, ICESWORD_MAX_CHARGES, id]);
  await logShopPurchase_(id, row, '氷の剣', ICESWORD_COST_MP);
  return { ok: true, remainingPoints, iceSwordCharges: ICESWORD_MAX_CHARGES };
}

// なんでも屋の消費アイテム「天空の槍」：氷の剣と似た攻撃アイテムだが、保有上限が
// 無く、既に持っていても何度でも買い足せる(買うたびに+5回分、何個も所持可能)。
const SKYSPEAR_COST_MP = 100;
const SKYSPEAR_CHARGES_PER_PURCHASE = 5;

async function handleBuySkySpear(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < SKYSPEAR_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - SKYSPEAR_COST_MP;
  const newCharges = (Number(row.skySpearCharges) || 0) + SKYSPEAR_CHARGES_PER_PURCHASE;
  await sql().query('UPDATE students SET points = $1, sky_spear_charges = $2 WHERE id = $3', [remainingPoints, newCharges, id]);
  await logShopPurchase_(id, row, '天空の槍', SKYSPEAR_COST_MP);
  return { ok: true, remainingPoints, skySpearCharges: newCharges };
}

// なんでも屋の消費アイテム「雷電の斧」：天空の槍と同じ方式(保有上限無し、
// 買うたびに3回分ずつ積み上がる)の攻撃アイテム。
const RAIDENAXE_COST_MP = 300;
const RAIDENAXE_CHARGES_PER_PURCHASE = 3;

async function handleBuyRaidenAxe(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < RAIDENAXE_COST_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - RAIDENAXE_COST_MP;
  const newCharges = (Number(row.raidenAxeCharges) || 0) + RAIDENAXE_CHARGES_PER_PURCHASE;
  await sql().query('UPDATE students SET points = $1, raiden_axe_charges = $2 WHERE id = $3', [remainingPoints, newCharges, id]);
  await logShopPurchase_(id, row, '雷電の斧', RAIDENAXE_COST_MP);
  return { ok: true, remainingPoints, raidenAxeCharges: newCharges };
}

// 雷電の斧「研ぐ」：通常購入(300MPで3回分)より効率が良い代わりの入手経路。
// 同じ300MPで5回分もらえる(新規購入と並んで常に選べる、何回でも利用可能)。
const RAIDENAXE_SHARPEN_CHARGES = 5;

async function handleSharpenRaidenAxe(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < RAIDENAXE_COST_MP) return { ok: false, error: 'insufficient_points' };
  // 研ぐのは、雷電の斧を持っているときだけ(持っていないのに研げた。バグ報告#112)
  if (!((Number(row.raidenAxeCharges) || 0) > 0)) return { ok: false, error: 'no_item' };

  const remainingPoints = row.points - RAIDENAXE_COST_MP;
  const newCharges = (Number(row.raidenAxeCharges) || 0) + RAIDENAXE_SHARPEN_CHARGES;
  await sql().query('UPDATE students SET points = $1, raiden_axe_charges = $2 WHERE id = $3', [remainingPoints, newCharges, id]);
  await logShopPurchase_(id, row, '雷電の斧（研ぐ）', RAIDENAXE_COST_MP);
  return { ok: true, remainingPoints, raidenAxeCharges: newCharges };
}

// 宝箱・鍵・指輪：レアキャラを撃破すると確率で(8/29・30はイベントデーで5分の1、それ以外は20分の1)、その時
// 解いていた問題の学年に応じたティアの宝箱を手に入れる(小学生→銅、中1→銀、
// 中2→金、中3→虹色)。宝箱は対応するティアの鍵を持っていないと開けられない。
// 鍵はなんでも屋で購入(消費型)、宝箱を開けると開けたティアの指輪が手に入り、
// 指輪はなんでも屋で鍵と同額で売却できる。MPが直接動くのは鍵の購入・宝箱を
// 開けたときの報酬・指輪の売却の3つだけなので、この3つはサーバー側で残高・
// 個数を検証してから実行する(buyHerb等の他の買い物と同じ方式)。宝箱の個数
// 自体(獲得)はレアキャラ撃破という無償のイベントなので、他のコレクション系
// 項目(items/rareCollected)と同じくsync.js側でクライアントを信頼して
// 増分をマージする。
const TREASURE_TIERS = ['bronze', 'silver', 'gold', 'rainbow'];
const KEY_COST_MP = { bronze: 50, silver: 100, gold: 200, rainbow: 500 };
const RING_SELL_MP = { bronze: 50, silver: 100, gold: 200, rainbow: 500 };
const CHEST_REWARD = {
  bronze: { mp: 10, hp: 5 },
  silver: { mp: 20, hp: 10 },
  gold: { mp: 30, hp: 15 },
  rainbow: { mp: 50, hp: 20 },
};
function tierKey_(prefix, tier) {
  return prefix + tier[0].toUpperCase() + tier.slice(1);
}
function treasureCount_(items, key) {
  return Number(items && items[key]) || 0;
}

// 宝箱を開けた時に、ごく稀に(宝箱のティア×宝石の星ごとに確率が異なる)追加で
// もらえる宝石。入手方法は宝箱を開けること以外になく、なんでも屋では星の数に
// 応じた固定額のMPに売却できるのみ(購入不可)。いくつでも所持できる。
const GEM_IDS_BY_STAR_ = {
  5: ['gemRedDiamond', 'gemBlueDiamond', 'gemPinkDiamond'],
  4: ['gemDiamond'],
  3: ['gemRuby', 'gemEmerald', 'gemSapphire'],
};
const GEM_STAR_BY_ID_ = {};
Object.keys(GEM_IDS_BY_STAR_).forEach((star) => {
  GEM_IDS_BY_STAR_[star].forEach((gemId) => { GEM_STAR_BY_ID_[gemId] = Number(star); });
});
const GEM_SELL_MP_ = { 5: 1000, 4: 700, 3: 300 };
// 宝箱のティアごと・星ごとの出現確率(宝箱を1回開けるたびに、★5→4→3の順で
// それぞれ独立に判定する。複数当たることも理論上あるが確率的にごく稀)。
const GEM_DROP_CHANCE_ = {
  rainbow: { 5: 1 / 500, 4: 1 / 100, 3: 1 / 25 },
  gold: { 5: 1 / 600, 4: 1 / 120, 3: 1 / 30 },
  silver: { 5: 1 / 700, 4: 1 / 150, 3: 1 / 40 },
  bronze: { 5: 1 / 1000, 4: 1 / 200, 3: 1 / 50 },
};
function rollGemsForChest_(tier) {
  const chances = GEM_DROP_CHANCE_[tier];
  if (!chances) return [];
  const won = [];
  [5, 4, 3].forEach((star) => {
    if (Math.random() < chances[star]) {
      const ids = GEM_IDS_BY_STAR_[star];
      won.push(ids[Math.floor(Math.random() * ids.length)]);
    }
  });
  return won;
}

// 宝箱を開けた・指輪や宝石を売った記録(2026-10-31〜)。MPの異常な増え方を後から調べるため。
// 失敗してもアプリの動きは止めない。
async function logTreasure_(id, row, action, detail, mp, pointsAfter, items) {
  try {
    await sql().query(
      'INSERT INTO treasure_log (ts, student_id, name, action, detail, mp, points_after, items_after) VALUES (now(), $1, $2, $3, $4, $5, $6, $7)',
      [id, row.name, action, detail, mp, pointsAfter, items ? JSON.stringify(items) : null]
    );
  } catch (e) { console.error('treasure log failed', e); }
}

async function handleBuyTreasureKey(body) {
  const id = String(body.id || '').trim();
  const tier = String(body.tier || '');
  if (!id || TREASURE_TIERS.indexOf(tier) === -1) return { ok: false, error: 'missing_fields' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const cost = KEY_COST_MP[tier];
  if (row.points < cost) return { ok: false, error: 'insufficient_points' };

  const items = Object.assign({}, row.treasureItems);
  const keyKey = tierKey_('key', tier);
  items[keyKey] = treasureCount_(items, keyKey) + 1;
  const remainingPoints = row.points - cost;
  const up = await sql().query('UPDATE students SET points = $1, treasure_items = $2, treasure_rev = treasure_rev + 1 WHERE id = $3 RETURNING treasure_rev', [remainingPoints, JSON.stringify(items), id]);
  await logShopPurchase_(id, row, '鍵（' + tier + '）', cost);
  return { ok: true, remainingPoints, treasureItems: items, treasureRev: Number(up[0] && up[0].treasure_rev) || 0 };
}

async function handleSellTreasureRing(body) {
  const id = String(body.id || '').trim();
  const tier = String(body.tier || '');
  if (!id || TREASURE_TIERS.indexOf(tier) === -1) return { ok: false, error: 'missing_fields' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const items = Object.assign({}, row.treasureItems);
  const ringKey = tierKey_('ring', tier);
  const count = treasureCount_(items, ringKey);
  if (count <= 0) return { ok: false, error: 'no_ring' };

  items[ringKey] = count - 1;
  const remainingPoints = row.points + RING_SELL_MP[tier];
  const up = await sql().query('UPDATE students SET points = $1, treasure_items = $2, treasure_rev = treasure_rev + 1 WHERE id = $3 RETURNING treasure_rev', [remainingPoints, JSON.stringify(items), id]);
  await logTreasure_(id, row, 'sellRing', tier, RING_SELL_MP[tier], remainingPoints, items);
  return { ok: true, remainingPoints, treasureItems: items, treasureRev: Number(up[0] && up[0].treasure_rev) || 0 };
}

// 宝石の売却：購入は不可で、宝箱からの激レアドロップでしか手に入らない。
// 星の数に応じた固定額のMPに売却できる(指輪の売却と同じ方式)。
async function handleSellGem(body) {
  const id = String(body.id || '').trim();
  const gemId = String(body.gemId || '').trim();
  const star = GEM_STAR_BY_ID_[gemId];
  if (!id || !star) return { ok: false, error: 'missing_fields' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const gemItems = Object.assign({}, row.gemItems);
  const count = Number(gemItems[gemId]) || 0;
  if (count <= 0) return { ok: false, error: 'no_gem' };

  gemItems[gemId] = count - 1;
  const remainingPoints = row.points + GEM_SELL_MP_[star];
  const up = await sql().query('UPDATE students SET points = $1, gem_items = $2, treasure_rev = treasure_rev + 1 WHERE id = $3 RETURNING treasure_rev', [remainingPoints, JSON.stringify(gemItems), id]);
  await logTreasure_(id, row, 'sellGem', gemId, GEM_SELL_MP_[star], remainingPoints, gemItems);
  return { ok: true, remainingPoints, gemItems, treasureRev: Number(up[0] && up[0].treasure_rev) || 0 };
}

// 📿金のネックレス(2026-11-13〜、先生の指示)：敵をたおしたあと、たまに「あやしい商人」が来て
// 「100MPで買いませんか？なんでも屋で売ればきっと500MPで売れますよ」とすすめてくる。
// 実際になんでも屋で売れるのは50MPだけ(うまい話に気をつけようという教材)。
// 新しい列は作らず、宝石と同じ gem_items(JSONB)の goldNecklace に個数を入れる(treasure_revで管理)。app.jsと揃えること。
const GOLD_NECKLACE_BUY_MP = 100;
const GOLD_NECKLACE_SELL_MP = 50;
async function handleBuyGoldNecklace(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < GOLD_NECKLACE_BUY_MP) return { ok: false, error: 'insufficient_points' };
  const gemItems = Object.assign({}, row.gemItems);
  gemItems.goldNecklace = (Number(gemItems.goldNecklace) || 0) + 1;
  const up = await sql().query(
    'UPDATE students SET points = points - $1, gem_items = $2, treasure_rev = treasure_rev + 1 WHERE id = $3 AND points >= $1 RETURNING points, treasure_rev',
    [GOLD_NECKLACE_BUY_MP, JSON.stringify(gemItems), id]
  );
  if (!up.length) return { ok: false, error: 'insufficient_points' };
  await logShopPurchase_(id, row, '金のネックレス（あやしい商人）', GOLD_NECKLACE_BUY_MP);
  return { ok: true, remainingPoints: Number(up[0].points) || 0, gemItems, treasureRev: Number(up[0].treasure_rev) || 0 };
}
async function handleSellGoldNecklace(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const gemItems = Object.assign({}, row.gemItems);
  const count = Number(gemItems.goldNecklace) || 0;
  if (count <= 0) return { ok: false, error: 'no_item' };
  gemItems.goldNecklace = count - 1;
  const up = await sql().query(
    'UPDATE students SET points = points + $1, gem_items = $2, treasure_rev = treasure_rev + 1 WHERE id = $3 RETURNING points, treasure_rev',
    [GOLD_NECKLACE_SELL_MP, JSON.stringify(gemItems), id]
  );
  const remainingPoints = Number(up[0] && up[0].points) || 0;
  await logTreasure_(id, row, 'sellGoldNecklace', '', GOLD_NECKLACE_SELL_MP, remainingPoints, gemItems);
  return { ok: true, remainingPoints, gemItems, treasureRev: Number(up[0] && up[0].treasure_rev) || 0 };
}

// ダイヤの指輪：購入不可、謎のおばさんイベント(アメリカ横断、12月限定)限定の
// 超激レアアイテム。なんでも屋で2000MPに売却できるのみ。
const DIAMOND_RING_SELL_MP = 2000;

async function handleSellDiamondRing(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const count = Number(row.diamondRingCount) || 0;
  if (count <= 0) return { ok: false, error: 'no_ring' };

  // 2回押し・同時の売却でも1個ずつ減るように、サーバーの数で減らす(バグ#305 2026-12-29)
  const up = await sql().query('UPDATE students SET points = points + $1, diamond_ring_count = diamond_ring_count - 1 WHERE id = $2 AND diamond_ring_count > 0 RETURNING points, diamond_ring_count', [DIAMOND_RING_SELL_MP, id]);
  if (!up.length) return { ok: false, error: 'no_ring' };
  const remainingPoints = Number(up[0].points) || 0;
  const newCount = Number(up[0].diamond_ring_count) || 0;
  await logTreasure_(id, row, 'sellDiamondRing', '', DIAMOND_RING_SELL_MP, remainingPoints, null);
  return { ok: true, remainingPoints, diamondRingCount: newCount };
}

// 🎄12/25〜 謎のおばさんに渡した宝石(保留数)をダイヤの指輪に変える。サーバーで1回だけ変える(バグ#305 2026-12-29)。
async function handleUsaLadyConvert(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
  let converted = 0;
  if (today >= '2026-12-25') {
    const r = await sql().query(
      'UPDATE students s SET diamond_ring_count = s.diamond_ring_count + o.p, usa_lady_gift_pending = 0 FROM (SELECT id, usa_lady_gift_pending AS p FROM students WHERE id = $1 FOR UPDATE) o WHERE s.id = o.id AND o.p > 0 RETURNING o.p', [id]);
    converted = r.length ? Number(r[0].p) || 0 : 0;
  }
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  return { ok: true, converted, diamondRingCount: Number(row.diamondRingCount) || 0, usaLadyGiftPending: Number(row.usaLadyGiftPending) || 0 };
}

// 賢さの実・努力の種の売却(2026-11-01〜)。以前は端末側でMPを足して同期していたが、
// syncは「1日の上限枠の増分」以外のMP増加を切り捨てるため、売ってもMPが入らなかった
// (生徒からの報告)。指輪や宝石と同じくサーバーで個数を減らしてMPを足す。1日の上限とは無関係。
const WISDOM_FRUIT_SELL_MP = 100;
const EFFORT_SEED_SELL_MP = 20;
async function sellCountItem_(body, column, mp, action) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const rows = await sql().query(
    `UPDATE students SET ${column} = ${column} - 1, points = points + $1 WHERE id = $2 AND ${column} > 0 RETURNING points, ${column} AS count`,
    [mp, id]
  );
  if (!rows.length) return { ok: false, error: 'no_item' };
  const remainingPoints = Number(rows[0].points) || 0;
  await logTreasure_(id, row, action, '', mp, remainingPoints, null);
  return { ok: true, remainingPoints, count: Number(rows[0].count) || 0 };
}
async function handleSellWisdomFruit(body) { return sellCountItem_(body, 'wisdom_fruit_count', WISDOM_FRUIT_SELL_MP, 'sellWisdomFruit'); }
async function handleSellEffortSeed(body) { return sellCountItem_(body, 'effort_seed_count', EFFORT_SEED_SELL_MP, 'sellEffortSeed'); }
// すばやさの種も売れるようにする(買うと100MP、売ると半分の50MP。2026-12-03 バグ報告#127)
const SPEED_SEED_SELL_MP = 50;
async function handleSellSpeedSeed(body) { return sellCountItem_(body, 'speed_seed_count', SPEED_SEED_SELL_MP, 'sellSpeedSeed'); }
// 賢さの種(1000MP)も同じ理由でサーバーで売る(2026-11-03 生徒の質問で発覚。それまでは端末で足していてsyncで切り捨てられていた)。
const WISDOM_SEED_SELL_MP = 1000;
async function handleSellWisdomSeed(body) { return sellCountItem_(body, 'wisdom_seed_count', WISDOM_SEED_SELL_MP, 'sellWisdomSeed'); }

// ⚔️ドラゴンソード(2026-11-11〜)：ゼロドラゴンを倒すと7回に1回手に入る。なんでも屋で700MPで買える・100MPで売れる。
const DRAGON_SWORD_COST_MP = 700;
const DRAGON_SWORD_SELL_MP = 100; // 300→100→300(2026-11-28)→100(2026-12-07 先生の指示)
async function handleBuyDragonSword(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const rows = await sql().query(
    'UPDATE students SET points = points - $1, dragon_sword_count = dragon_sword_count + 1 WHERE id = $2 AND points >= $1 RETURNING points, dragon_sword_count AS count',
    [DRAGON_SWORD_COST_MP, id]
  );
  if (!rows.length) return { ok: false, error: 'insufficient_points' };
  const remainingPoints = Number(rows[0].points) || 0;
  await logShopPurchase_(id, row, 'ドラゴンソード', DRAGON_SWORD_COST_MP);
  return { ok: true, remainingPoints, count: Number(rows[0].count) || 0 };
}
// ⚔️ワールドボスでドラゴンソードを使ったとき、サーバーの本数を1本へらす(2026-11-29〜。同期では減らさなくなったので)
async function handleUseDragonSword(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const rows = await sql().query('UPDATE students SET dragon_sword_count = dragon_sword_count - 1 WHERE id = $1 AND dragon_sword_count > 0 RETURNING dragon_sword_count AS count', [id]);
  if (!rows.length) return { ok: false, error: 'no_item' };
  return { ok: true, count: Number(rows[0].count) || 0 };
}
async function handleSellDragonSword(body) { return sellCountItem_(body, 'dragon_sword_count', DRAGON_SWORD_SELL_MP, 'sellDragonSword'); }

async function handleOpenTreasureChest(body) {
  const id = String(body.id || '').trim();
  const tier = String(body.tier || '');
  if (!id || TREASURE_TIERS.indexOf(tier) === -1) return { ok: false, error: 'missing_fields' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const items = Object.assign({}, row.treasureItems);
  const chestKey = tierKey_('chest', tier);
  const keyKey = tierKey_('key', tier);
  const chestCount = treasureCount_(items, chestKey);
  const keyCount = treasureCount_(items, keyKey);
  if (chestCount <= 0) return { ok: false, error: 'no_chest' };
  if (keyCount <= 0) return { ok: false, error: 'no_key' };

  items[chestKey] = chestCount - 1;
  items[keyKey] = keyCount - 1;
  const ringKey = tierKey_('ring', tier);
  items[ringKey] = treasureCount_(items, ringKey) + 1;
  const reward = CHEST_REWARD[tier];
  const gemsWon = rollGemsForChest_(tier);
  const gemItems = Object.assign({}, row.gemItems);
  gemsWon.forEach((gemId) => { gemItems[gemId] = (Number(gemItems[gemId]) || 0) + 1; });
  // 宝箱を開けて得るMPは、1日の上限100MP(計算50+文章題50)とは関係なく全額もらえる
  // (2026-10-29〜。以前は上限の残り枠までしかもらえなかった)。上限の集計にも数えない。
  // 金額は端末の申告ではなく、必ずサーバーのCHEST_REWARDを使う。
  const mpGrant = reward.mp;
  const remainingPoints = row.points + mpGrant;
  const newHp = (Number(row.hp) || 0) + reward.hp;
  const up = await sql().query(
    'UPDATE students SET points = $1, hp = $2, treasure_items = $3, gem_items = $4, treasure_rev = treasure_rev + 1 WHERE id = $5 RETURNING treasure_rev',
    [remainingPoints, newHp, JSON.stringify(items), JSON.stringify(gemItems), id]
  );
  await logTreasure_(id, row, 'openChest', tier + (gemsWon.length ? ' +' + gemsWon.join(',') : ''), mpGrant, remainingPoints, items);
  return { ok: true, remainingPoints, hp: newHp, treasureItems: items, treasureRev: Number(up[0] && up[0].treasure_rev) || 0, mpGranted: mpGrant, gemItems, gemsWon };
}

// 魔法の書：世界一周2周目(9月〜)のボス戦専用の消費アイテム。なんでも屋で
// 100MPで購入し、対応する属性のボス戦で1冊消費して相手のHPを50減らす
// (アイスランス・サンダーは自分もHPが10減る。クライアント側のボス戦処理で
// 判定・消費し、syncPointsで冊数をサーバーに反映する他のクライアント管理
// アイテムと同じ方式)。ステージ4(大地・自然・光闇)の書は追加予定。
// 書ごとに価格が違うので、クライアントの申告ではなくここの表を必ず使う
// (app.js側のSPELLBOOKS_と揃えること)。
const SPELLBOOK_COST_MP = {
  fire: 20, ice: 30, thunder: 10,
  rock: 10, quake: 20,
  lightarrow: 10, angellight: 40, holyburst: 50,
  darkchain: 10, darkwave: 20, darkdragon: 30, demonwave: 40, darkcollapse: 50,
};
const SPELLBOOK_ELEMENTS = Object.keys(SPELLBOOK_COST_MP);

async function handleBuySpellbook(body) {
  const id = String(body.id || '').trim();
  const element = String(body.element || '');
  if (!id || SPELLBOOK_ELEMENTS.indexOf(element) === -1) return { ok: false, error: 'missing_fields' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const cost = SPELLBOOK_COST_MP[element];
  if (row.points < cost) return { ok: false, error: 'insufficient_points' };

  const books = Object.assign({}, row.spellbooks);
  books[element] = (Number(books[element]) || 0) + 1;
  const remainingPoints = row.points - cost;
  await sql().query('UPDATE students SET points = $1, spellbooks = $2 WHERE id = $3', [remainingPoints, JSON.stringify(books), id]);
  await logShopPurchase_(id, row, '魔法の書（' + element + '）', cost);
  return { ok: true, remainingPoints, spellbooks: books };
}

// スーパーアキラメタル(2026-09-18〜)：漁師AKRと同じく間違えても逃げないレア
// キャラだが、1問間違えるたびにMP-10・HP-10というより重いペナルティを受ける
// (代わりに撃破すると必ず鍵が1つ手に入る)。ポイントの同期(syncPoints)は
// 「サーバー保持値と端末申告値の大きい方」を採用する仕組みのため、そのまま
// state.pointsを減らして送っても減少分がサーバーに反映されない。そのため、
// 購入(handleBuyHerbなど)と同じ「サーバー側で現在値から確定的に引く」方式で
// 専用のペナルティ処理を用意する。
const SUPERAKIRAMETAL_MP_PENALTY = 10;
const SUPERAKIRAMETAL_HP_PENALTY = 10;
async function handleSuperAkirametalPenalty(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };

  const remainingPoints = Math.max(0, row.points - SUPERAKIRAMETAL_MP_PENALTY);
  const remainingHp = Math.max(0, row.hp - SUPERAKIRAMETAL_HP_PENALTY);
  await sql().query('UPDATE students SET points = $1, hp = $2 WHERE id = $3', [remainingPoints, remainingHp, id]);
  return { ok: true, points: remainingPoints, hp: remainingHp };
}

// アメリカ横断の詐欺にだまされたときに取られるMP(2026-11-13、先生の指示)。白タクは50MP、ほかは10〜20MP(端末で決めた数。範囲外は直す)。
// MPが足りないときは0まで。app.jsのUSA_CROSSING_SCAMS_と揃えること。
async function handleUsaScamPenalty(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const taxi = body.kind === 'taxi';
  const mp = taxi ? 50 : Math.max(10, Math.min(20, Math.floor(Number(body.mp)) || 10));
  const rows = await sql().query('UPDATE students SET points = GREATEST(0, points - $1) WHERE id = $2 RETURNING points', [mp, id]);
  if (!rows.length) return { ok: false, error: 'not_found' };
  return { ok: true, points: Number(rows[0].points) || 0, mp };
}

// 富士登山の入山料(300MP)。挑戦開始時に一度だけ払う(AKRの祈り等と同じ
// 「サーバー側で確定的に引く」方式)。
const FUJI_ENTRY_FEE_MP = 300;
async function handleFujiEntryFee(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < FUJI_ENTRY_FEE_MP) return { ok: false, error: 'insufficient_points' };

  const remainingPoints = row.points - FUJI_ENTRY_FEE_MP;
  // 新しい挑戦は0合目から。syncPointsは合目を「大きい方」でマージするため、ここで
  // サーバー側の合目・タイムアタック開始時刻も0/NULLに戻しておかないと、前回の挑戦の
  // 9合目と古いタイムアタック開始時刻が戻ってきて、入山した直後に救助・下山になってしまう
  // (2026-10-25 00097で実際に発生：入山料300MPを払った直後に救助ペナルティ500MP×2回)。
  await sql().query(
    'UPDATE students SET points = $1, fuji_station = 0, fuji_leg_streak = 0, fuji_time_attack_started_at = NULL WHERE id = $2',
    [remainingPoints, id]
  );
  // 富士登山共済プール(月末に成功者で山分け)の原資として、入山料をログに残す。
  await sql().query(
    'INSERT INTO fuji_climb_log (ts, student_id, name, grade, month_key, event_type, amount) VALUES (now(), $1, $2, $3, $4, $5, $6)',
    [id, row.name, row.grade, monthKeyTokyo(new Date()), 'entry_fee', FUJI_ENTRY_FEE_MP]
  );
  return { ok: true, remainingPoints };
}

// 富士登山の救助ペナルティ：入山から3日以内に山頂へ到達できなかった場合、
// または9合目のタイムアタックに失敗した場合、救助されて下山になり500MP減る
// (スーパーアキラメタルと同じくsyncPointsでは減算が反映されないため専用処理)。
// HP自体はfuji_station等と同じくクライアントを信頼してそのままSETする方式
// (nextQuestion側でstate.hpを直接書き換えてsyncPointsで送る)なので、ここでは
// MPの減算だけを確定的に行う。
const FUJI_RESCUE_MP_LOSS = 500;
async function handleFujiRescuePenalty(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };

  const remainingPoints = Math.max(0, row.points - FUJI_RESCUE_MP_LOSS);
  // 救助されたら0合目に戻る。サーバー側の合目も戻しておく(入山料の処理と同じ理由)。
  await sql().query(
    'UPDATE students SET points = $1, fuji_station = 0, fuji_leg_streak = 0, fuji_time_attack_started_at = NULL, fuji_climb_started_at = NULL WHERE id = $2',
    [remainingPoints, id]
  );
  // 富士登山共済プールの原資として、救助ペナルティもログに残す。
  await sql().query(
    'INSERT INTO fuji_climb_log (ts, student_id, name, grade, month_key, event_type, amount) VALUES (now(), $1, $2, $3, $4, $5, $6)',
    [id, row.name, row.grade, monthKeyTokyo(new Date()), 'rescue_penalty', FUJI_RESCUE_MP_LOSS]
  );
  return { ok: true, remainingPoints };
}

// 📦 宝箱の所持上限を15個にする(2027-01-01〜、2026-12-17 先生の指示)。15個をこえている人は、
// 自動で15個に減らす(銅→銀→金→虹色の順に減らす)。毎日0時のcronから呼ぶ(何回呼んでも同じ)。
// treasure_revを進めるので、古い端末の同期で数が戻ることはない。
const CHEST_CAP_15_START_ = '2027-01-01';
const CHEST_CAP_15_ = 15;
async function handleTrimTreasureChests() {
  if (dateKeyTokyo(new Date()) < CHEST_CAP_15_START_) return { ok: true, skipped: 'not_yet' };
  const keys = ['chestBronze', 'chestSilver', 'chestGold', 'chestRainbow'];
  const rows = await sql().query(
    `SELECT id, name, points, treasure_items FROM students WHERE id <> '00001' AND treasure_items IS NOT NULL
       AND (COALESCE((treasure_items->>'chestBronze')::int,0) + COALESCE((treasure_items->>'chestSilver')::int,0)
          + COALESCE((treasure_items->>'chestGold')::int,0) + COALESCE((treasure_items->>'chestRainbow')::int,0)) > $1`, [CHEST_CAP_15_]);
  const done = [];
  for (const r of rows) {
    const items = Object.assign({}, r.treasure_items);
    let over = keys.reduce((s, k) => s + (Math.max(0, Number(items[k]) || 0)), 0) - CHEST_CAP_15_;
    const removed = [];
    for (const k of keys) {
      if (over <= 0) break;
      const n = Math.max(0, Number(items[k]) || 0), cut = Math.min(n, over);
      if (cut > 0) { items[k] = n - cut; over -= cut; removed.push(k + '-' + cut); }
    }
    await sql().query('UPDATE students SET treasure_items = $1, treasure_rev = treasure_rev + 1 WHERE id = $2', [JSON.stringify(items), r.id]);
    try {
      await sql().query("INSERT INTO treasure_log (ts, student_id, name, action, detail, mp, points_after, items_after) VALUES (now(), $1, $2, 'trimChests15', $3, 0, $4, $5)",
        [r.id, r.name, removed.join(','), r.points, JSON.stringify(items)]);
    } catch (e) { console.error('treasure log failed', e); }
    done.push({ id: r.id, removed: removed.join(',') });
  }
  return { ok: true, trimmed: done.length, students: done };
}

module.exports = { handleUsaLadyConvert,
  handleTrimTreasureChests,
  handleUseDragonSword,
  handleUsaScamPenalty,
  logShopPurchase_,
  handleAkrPrayer, AKR_PRAYER_COST_MP,
  handleZombieVaccine, ZOMBIE_VACCINE_COST_MP,
  handleSharpenSword, SHARPEN_SWORD_COST_MP,
  handleBuyFestivalFood, handleBuyOnigiri, ONIGIRI_HP_GAIN, ONIGIRI_NORMAL_COST_MP, ONIGIRI_SALE_COST_MP,
  handleBuySteak, STEAK_HP_GAIN, STEAK_NORMAL_COST_MP, STEAK_SALE_COST_MP,
  HP_ITEM_SALE_START_, HP_ITEM_SALE_END_,
  handleBuyHerb, HERB_COST_MP, HERB_HP_GAIN,
  handleBuyBakuHerb, BAKUHERB_COST_MP, BAKUHERB_HP_GAIN,
  handleBuyChouHerb, CHOUHERB_COST_MP, CHOUHERB_HP_GAIN,
  handleBuySeimeiMizu, SEIMEI_MIZU_COST_MP, SEIMEI_MIZU_HP_GAIN,
  handleBuyChoshinsui, CHOSHINSUI_COST_MP, CHOSHINSUI_HP_GAIN,
  handleBuySpeedSeed, SPEEDSEED_COST_MP,
  handleBuyShuriken, SHURIKEN_COST_MP,
  handleBuyDragonSword, handleSellDragonSword,
  handleBuyGoldNecklace, handleSellGoldNecklace,
  handleBuyIronWall, IRONWALL_COST_MP, IRONWALL_MAX_CHARGES,
  handleBuySteelArmor, STEELARMOR_COST_MP, STEELARMOR_MAX_CHARGES,
  handleBuyIceSword, ICESWORD_COST_MP, ICESWORD_MAX_CHARGES,
  handleBuySkySpear, SKYSPEAR_COST_MP, SKYSPEAR_CHARGES_PER_PURCHASE,
  handleBuyRaidenAxe, RAIDENAXE_COST_MP, RAIDENAXE_CHARGES_PER_PURCHASE,
  handleSharpenRaidenAxe, RAIDENAXE_SHARPEN_CHARGES,
  handleBuyTreasureKey, handleSellTreasureRing, handleOpenTreasureChest, handleSellGem, GEM_SELL_MP_,
  handleSellDiamondRing, DIAMOND_RING_SELL_MP,
  handleSellWisdomFruit, handleSellEffortSeed, handleSellSpeedSeed, handleSellWisdomSeed,
  TREASURE_TIERS, KEY_COST_MP, RING_SELL_MP, CHEST_REWARD,
  handleBuySpellbook, SPELLBOOK_ELEMENTS, SPELLBOOK_COST_MP,
  handleSuperAkirametalPenalty,
  handleFujiEntryFee, FUJI_ENTRY_FEE_MP,
  handleFujiRescuePenalty, FUJI_RESCUE_MP_LOSS,
  handleBuyOxygenCan, OXYGEN_CAN_COST_MP,
  handleShopPurchaseHistory,
};
