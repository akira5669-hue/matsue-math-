const { sql } = require('../db');
const { findStudent } = require('../students');
const { isGoodsItem, isItemOpen, winterWindowStartIso, GIFT_CATALOG, EXCHANGE_WINDOW_TEXT, LOW_STOCK_THRESHOLDS, isInExchangeWindow } = require('../catalog');
const { sendAdminEmail } = require('../mail');
const { sha256Hex } = require('../util');

// GAS版のnotifyAdminOfGiftDelivery_/notifyAdminOfLowStock_/notifyAdminOfOutOfStock_と
// 同じ内容の通知メール(Resend経由)。「シート」への言及はデータベースに書き換えている。
async function notifyAdminOfGiftDelivery(studentId, studentName, item, remainingStock) {
  await sendAdminEmail(
    `【松江塾計算マスター】MP交換で自動発行: ${studentName}（${studentId}）`,
    `${studentName}（ID: ${studentId}）さんに「${item.label}」（${item.mp}MP）のコードを自動発行しました。\n\n`
    + `その商品の残り在庫: ${remainingStock}枚\n\n`
    + `詳細はデータベースの gift_requests / gift_codes テーブルをご確認ください。`
  );
}
async function notifyAdminOfLowStock(item, remainingStock) {
  await sendAdminEmail(
    `【松江塾計算マスター】在庫僅少: ${item.label}`,
    `「${item.label}」の在庫コードが残り${remainingStock}枚になりました。\n\n`
    + `gift_codes テーブルに新しいコードを追加してください(item_id列に「${item.itemId}」、code列にコード、status列は空欄のままでOKです)。`
  );
}
async function notifyAdminOfOutOfStock(studentId, studentName, item) {
  await sendAdminEmail(
    `【松江塾計算マスター】在庫切れで交換失敗: ${item.label}`,
    `${studentName}（ID: ${studentId}）さんが「${item.label}」に交換しようとしましたが、在庫コードが無かったため交換できませんでした（MPは減っていません）。\n\n`
    + `gift_codes テーブルにコードを追加してください。`
  );
}

async function handleGiftCatalog() {
  const catalog = GIFT_CATALOG.map((it) => Object.assign({}, it, { open: isItemOpen(it), goods: isGoodsItem(it) }));
  return { ok: true, catalog, isOpen: catalog.some((it) => it.open), windowText: EXCHANGE_WINDOW_TEXT };
}

// 在庫プールから未使用コードを1件取得して使用済みにする。
async function claimGiftCode(itemId, studentId) {
  // 2026-12-30〜 同時に交換しても同じコードが2人に出ないように、1回のUPDATEで取る
  const rows = await sql().query(
    "UPDATE gift_codes SET status = 'used', used_by = $2, used_at = now() WHERE id = (SELECT id FROM gift_codes WHERE item_id = $1 AND (status IS NULL OR lower(status) != 'used') ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id, code",
    [itemId, studentId]
  );
  if (!rows.length) return null;
  const claimed = rows[0];
  const remainingRows = await sql().query(
    "SELECT count(*)::int AS n FROM gift_codes WHERE item_id = $1 AND (status IS NULL OR lower(status) != 'used')",
    [itemId]
  );
  return { code: claimed.code, remainingStock: remainingRows[0].n };
}

// 🎁 Amazonギフトの在庫待ち(予約)(2026-12-30 先生の指示：在庫がなくなったとき、まだ交換していない生徒が予約できる。先生が追加で買う)。
// 予約するとMPはその時に減り、gift_requests に status='在庫待ち'・code='' で入る(冬の1人1回にも数える)。
// 先生がコードを足したら(scripts/gift-codes.js add)、古い予約から順にコードを渡して、生徒にお知らせ(pending_notice)でコードを送る。
const WAIT_STATUS_ = '在庫待ち';
async function fulfillGiftWaits(itemId) {
  const item = GIFT_CATALOG.find((x) => x.itemId === itemId);
  if (!item || isGoodsItem(item)) return [];
  const done = [];
  const waits = await sql().query('SELECT id, student_id, name FROM gift_requests WHERE status = $1 AND item = $2 ORDER BY ts, id', [WAIT_STATUS_, item.label]);
  for (const w of waits) {
    const claimed = await claimGiftCode(itemId, w.student_id);
    if (!claimed) break;
    const up = await sql().query("UPDATE gift_requests SET status = '発行済み（予約）', code = $1 WHERE id = $2 AND status = $3 RETURNING id", [claimed.code, w.id, WAIT_STATUS_]);
    if (!up.length) { await sql().query("UPDATE gift_codes SET status = NULL, used_by = NULL, used_at = NULL WHERE item_id = $1 AND code = $2", [itemId, claimed.code]); continue; }
    const msg = '🎁 予約していた「' + item.label + '」が届いたよ！\nギフト券番号：' + claimed.code + '\nAmazonにログインして「ギフトカードをアカウントに登録」で、この番号を入れてね。番号は、だれにも見せないで、なくさないようにメモしておこう。';
    await sql().query("UPDATE students SET pending_notice = CASE WHEN pending_notice IS NULL OR pending_notice = '' THEN $1 ELSE pending_notice || E'\n\n' || $1 END WHERE id = $2", [msg, w.student_id]);
    done.push({ studentId: w.student_id, name: w.name, item: item.label });
  }
  return done;
}

async function handleRedeemGift(body) {
  const id = String(body.id || '').trim();
  const itemId = String(body.itemId || '').trim();
  if (!id || !itemId) return { ok: false, error: 'missing_fields' };
  const baseItem = GIFT_CATALOG.find((x) => x.itemId === itemId);
  if (!baseItem) return { ok: false, error: 'unknown_item' };
  if (!isItemOpen(baseItem)) return { ok: false, error: 'out_of_period', windowText: EXCHANGE_WINDOW_TEXT };
  const goods = isGoodsItem(baseItem);
  // グッズは受け取り方(hand=手わたし / mail=郵送)をえらぶ(2026-12-24 先生の指示)。
  const delivery = String(body.delivery || '');
  if (goods && delivery !== 'hand' && delivery !== 'mail') return { ok: false, error: 'delivery_required' };
  const deliveryLabel = delivery === 'mail' ? '郵送' : '手わたし';
  // サイズを選ぶ品物(Tシャツなど)は、選んだサイズを品名に付けて記録・通知する。
  let item = baseItem;
  if (Array.isArray(baseItem.sizes) && baseItem.sizes.length) {
    const size = String(body.size || '').trim();
    if (!baseItem.sizes.includes(size)) return { ok: false, error: 'size_required' };
    item = Object.assign({}, baseItem, { label: `${baseItem.label}（サイズ ${size}）` });
  }

  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (row.points < item.mp) return { ok: false, error: 'insufficient_points' };

  const winterStart = winterWindowStartIso();
  if (winterStart) {
    const prev = await sql().query('SELECT count(*)::int AS n FROM gift_requests WHERE student_id = $1 AND ts >= $2', [id, winterStart]);
    if (prev[0] && prev[0].n > 0) return { ok: false, error: 'once_only' };
  }

  // グッズはコードの在庫を使わず、受付番号を出す(先生から手わたし)。
  let claimed;
  if (goods) {
    const ymd = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }).replace(/-/g, '').slice(4);
    claimed = { code: `受付${ymd}-${id}-${Math.floor(100 + Math.random() * 900)}`, remainingStock: null };
  } else {
    // 予約(在庫待ち)の人が先。コードが足されていたら、まず予約の人に渡す
    try { await fulfillGiftWaits(itemId); } catch (eW) { /* 予約の処理の失敗で交換を止めない */ }
    const waitingAhead = await sql().query('SELECT count(*)::int AS n FROM gift_requests WHERE status = $1 AND item = $2', [WAIT_STATUS_, item.label]);
    claimed = waitingAhead[0].n > 0 ? null : await claimGiftCode(itemId, id);
    if (!claimed) {
      if (!body.waitIfOut) return { ok: false, error: 'out_of_stock', canWait: true };
      const upW = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [item.mp, id]);
      if (!upW.length) return { ok: false, error: 'insufficient_points' };
      await sql().query(
        'INSERT INTO gift_requests (ts, student_id, name, item, yen, mp, status, code) VALUES (now(), $1, $2, $3, $4, $5, $6, $7)',
        [id, row.name, item.label, item.yen || null, item.mp, WAIT_STATUS_, '']);
      const nWait = await sql().query('SELECT count(*)::int AS n FROM gift_requests WHERE status = $1 AND item = $2', [WAIT_STATUS_, item.label]);
      try {
        await sendAdminEmail(`【松江塾計算マスター】Amazonギフトの予約（追加購入してください）: ${item.label}`,
          `${row.name}（ID: ${id}）さんが「${item.label}」（${item.mp}MP）を予約しました（在庫が0枚だったため）。MPはもう減っています。\n\nこの商品の予約は今 ${nWait[0].n}件です。追加で購入して、ギフト券番号をClaudeに送ってください（登録すると、予約した生徒に自動でお知らせが届きます）。`);
      } catch (eMail) { }
      return { ok: true, waiting: true, remainingPoints: Number(upW[0].points) || 0, itemLabel: item.label };
    }
  }

  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [item.mp, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points' };
  const remaining = Number(up[0].points) || 0;
  await sql().query(
    'INSERT INTO gift_requests (ts, student_id, name, item, yen, mp, status, code) VALUES (now(), $1, $2, $3, $4, $5, $6, $7)',
    [id, row.name, item.label, item.yen || null, item.mp, goods ? `受付（${deliveryLabel}）` : '発行済み', claimed.code]
  );
  try {
    if (goods) {
      await sendAdminEmail(`【松江塾計算マスター】グッズ交換: ${row.name}（${id}）`,
        `${row.name}（ID: ${id}）さんが「${item.label}」（${item.mp}MP）に交換しました。\n受付番号: ${claimed.code}\n受け取り方: ${deliveryLabel}\n\n${delivery === 'mail' ? 'グッズを郵送してください。' : 'グッズを手わたししてください。'}アプリのMP交換の画面(00001)の「交換した人の一覧」でも確認できます。`);
    } else {
      await notifyAdminOfGiftDelivery(id, row.name, item, claimed.remainingStock);
      if (LOW_STOCK_THRESHOLDS.includes(claimed.remainingStock)) await notifyAdminOfLowStock(item, claimed.remainingStock);
    }
  } catch (eMail) { /* メールの失敗で交換を失敗にしない */ }

  return { ok: true, remainingPoints: remaining, code: claimed.code, itemLabel: item.label, goods, delivery: goods ? delivery : undefined };
}

// 管理者(00001)専用：アイテム・レアキャラ図鑑を指定した生徒に付与予約する。
async function handleGrantItems(body) {
  const callerId = String(body.id || '').trim();
  if (callerId !== '00001') return { ok: false, error: 'forbidden' };

  const targetId = String(body.targetId || '').trim();
  const itemIds = Array.isArray(body.itemIds) ? body.itemIds.map((s) => String(s).trim()).filter(Boolean) : [];
  if (!targetId || itemIds.length === 0) return { ok: false, error: 'missing_fields' };

  const targetRow = await findStudent(targetId);
  if (!targetRow) return { ok: false, error: 'not_found' };

  const existingRows = await sql().query('SELECT id, item_ids FROM item_grants WHERE student_id = $1 LIMIT 1', [targetId]);
  if (existingRows.length) {
    const existing = String(existingRows[0].item_ids || '').split(',').map((s) => s.trim()).filter(Boolean);
    const merged = existing.concat(itemIds.filter((x) => !existing.includes(x)));
    await sql().query('UPDATE item_grants SET item_ids = $1, granted_at = now() WHERE id = $2', [merged.join(','), existingRows[0].id]);
    return { ok: true };
  }
  await sql().query('INSERT INTO item_grants (student_id, item_ids, granted_at) VALUES ($1, $2, now())', [targetId, itemIds.join(',')]);
  return { ok: true };
}

// 00001限定：MP交換で誰が何を交換したか(直近6ヶ月)。生徒の名前が出るので、IDだけでなく00001のパスワードも確かめる。
async function handleGiftRequestHistory(body) {
  if (String(body.id || '').trim() !== '00001') return { ok: false, error: 'forbidden' };
  const admin = await findStudent('00001');
  const pw = String(body.password || '');
  if (!admin || !admin.passwordHash || !pw || sha256Hex(pw + admin.salt) !== admin.passwordHash) return { ok: false, error: 'wrong_password' };
  const rows = await sql().query(
    "SELECT r.ts, r.student_id, r.name, s.grade, r.item, r.mp, r.status, r.code FROM gift_requests r LEFT JOIN students s ON s.id = r.student_id WHERE r.ts >= now() - interval '6 months' ORDER BY r.ts DESC LIMIT 500", []);
  return { ok: true, rows };
}

module.exports = { fulfillGiftWaits, handleGiftCatalog, handleRedeemGift, handleGrantItems, handleGiftRequestHistory };
