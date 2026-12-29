// MP交換カタログ。10MP=1円。costはクライアントの申告を信用せず、ここを唯一の正として
// 毎回サーバー側で検証する(GAS版Code.gsのGIFT_CATALOGと同じ内容)。
const GIFT_CATALOG = [
  { itemId: 'amazon300', label: 'Amazonギフト券 300円分', yen: 300, mp: 3000 },
  { itemId: 'amazon700', label: 'Amazonギフト券 700円分', yen: 700, mp: 7000 },
  { itemId: 'amazon1000', label: 'Amazonギフト券 1000円分', yen: 1000, mp: 10000 },
  { itemId: 'amazon2000', label: 'Amazonギフト券 2000円分', yen: 2000, mp: 20000 },
  { itemId: 'amazon3000', label: 'Amazonギフト券 3000円分', yen: 3000, mp: 30000, addedDate: '2026-12-23' },
  { itemId: 'amazon5000', label: 'Amazonギフト券 5000円分', yen: 5000, mp: 50000 },
  { itemId: 'amazon7500', label: 'Amazonギフト券 7500円分', yen: 7500, mp: 75000, addedDate: '2026-12-26' }, // リクエスト#54・先生OK(2026-12-26)
  { itemId: 'amazon10000', label: 'Amazonギフト券 10000円分', yen: 10000, mp: 100000 },
  { itemId: 'specialA', addedDate: '2026-12-23', label: 'スペシャルグッズA（小・中学生向け）', mp: 18000, desc: 'オリジナルクリアファイル（写真は表面と裏面）', images: ['images/goods/specialA3_1.jpg', 'images/goods/specialA3_2.jpg'] },
  { itemId: 'specialB', addedDate: '2026-12-23', label: 'スペシャルグッズB（小・中学生向け）', mp: 24000, desc: 'AKR オリジナルクリアファイル（写真は表面と裏面）', images: ['images/goods/specialB2_1.jpg', 'images/goods/specialB2_2.jpg'] },
  { itemId: 'specialC', addedDate: '2026-12-23', label: 'スペシャルグッズC（小・中学生向け）', mp: 26000, desc: 'AKR マグカップ！「君が勉強することを諦めても、僕は応援することを諦めない」', images: ['images/goods/specialA2_1.jpg', 'images/goods/specialA2_2.jpg'] },
  { itemId: 'specialD', addedDate: '2026-12-23', label: 'スペシャルグッズD（小・中学生向け）', mp: 28000, desc: 'コラボマグカップ（写真は表面と真ん中面）', images: ['images/goods/specialB_1.jpg', 'images/goods/specialB_2.jpg'] },
  { itemId: 'specialE', addedDate: '2026-12-23', label: 'スペシャルグッズE（小・中学生向け）', mp: 32000, desc: 'コラボタオル', images: ['images/goods/specialE_1.jpg'] },
  { itemId: 'specialF', addedDate: '2026-12-23', label: 'スペシャルグッズF（中学生向け）', mp: 39000, desc: 'コラボオリジナルTシャツ。サイズは S・M・L・XL から選べます（AKR（175センチ）が着ているのはLサイズ）', images: ['images/goods/specialD_1.jpg'], sizes: ['S', 'M', 'L', 'XL'] },
  { itemId: 'specialG', addedDate: '2026-12-23', label: 'スペシャルグッズG（中学生向け）', mp: 55000, desc: 'コラボクリアファイル＋AKR タオルのセット（写真はクリアファイルの表面・裏面と、タオル）', images: ['images/goods/specialG_1.jpg', 'images/goods/specialG_2.jpg', 'images/goods/specialG_3.jpg'] },
  { itemId: 'specialS', addedDate: '2026-12-23', label: 'スペシャルグッズS（中学生向け）', mp: 100000, desc: 'AKRオリジナルパーカー（写真は表面と裏面）。サイズは S・M・L・XL から選べます（AKRが着ているのはLサイズ）', images: ['images/goods/specialS_1.jpg', 'images/goods/specialS_2.jpg'], sizes: ['S', 'M', 'L', 'XL'] },
];
const EXCHANGE_WINDOW_TEXT = '5月1日〜3日、12月30日（午後2時から）〜31日、1月1日（スペシャルグッズは12月26日〜1月1日）';
const LOW_STOCK_THRESHOLDS = [10, 5];

function isInExchangeWindow() {
  const md = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }).slice(5); // 'MM-DD'
  if (md >= '05-01' && md <= '05-03') return true;
  // 12月30日は午後2時から(2026-12-29 先生の指示)
  if (md === '12-30') return Number(new Date().toLocaleString('en-US', { timeZone: 'Asia/Tokyo', hour: 'numeric', hourCycle: 'h23' })) >= 14;
  if (md === '12-31') return true;
  if (md === '01-01') return true;
  return false;
}

// スペシャルグッズ(itemIdがspecialで始まる)：交換期間は12月26日〜1月1日(2026-12-24 先生の指示)。
// コードの在庫は使わず、受付番号を自動で出す(グッズは先生から手わたし)。
function isGoodsItem(item) { return /^special/.test(String(item && item.itemId || '')); }
function isGoodsWindow_() {
  const md = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }).slice(5);
  return md >= '12-26' || md === '01-01';
}
function isItemOpen(item) { return isGoodsItem(item) ? (isGoodsWindow_() || isInExchangeWindow()) : isInExchangeWindow(); }

// 冬の受付は1人1回だけ(2026-12-23 先生の指示。12/24〜グッズが12/26からになったので、12/26〜1/1の全体で1回)。
// 受付中ならその期間の開始時刻(JST)のISO文字列、それ以外はnull。
function winterWindowStartIso() {
  const ymd = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
  const y = Number(ymd.slice(0, 4));
  const md = ymd.slice(5);
  if (md >= '12-26') return `${y}-12-26T00:00:00+09:00`;
  if (md === '01-01') return `${y - 1}-12-26T00:00:00+09:00`;
  return null;
}

module.exports = { isGoodsItem, isItemOpen, winterWindowStartIso, GIFT_CATALOG, EXCHANGE_WINDOW_TEXT, LOW_STOCK_THRESHOLDS, isInExchangeWindow };
