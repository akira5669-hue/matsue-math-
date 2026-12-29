// 🎁 Amazonギフト券のコードの在庫を足す・見る(2026-12-30〜)。
//   node --env-file=.env.local scripts/gift-codes.js add 300 XXXX-XXXXXX-XXXX [1000 YYYY-YYYYYY-YYYY ...]
//   node --env-file=.env.local scripts/gift-codes.js list      … 在庫の枚数と、予約(在庫待ち)の人
// add は、同じ番号がもうあれば入れない。入れたあと、予約(在庫待ち)の人がいれば古い順にコードを渡して、お知らせを送る。
const { sql } = require('../lib/db');
const { fulfillGiftWaits } = require('../lib/handlers/gifts');

async function list_() {
  const stock = await sql().query("SELECT item_id, count(*)::int AS n FROM gift_codes WHERE status IS NULL OR lower(status) != 'used' GROUP BY item_id ORDER BY item_id", []);
  console.log('在庫:', stock.map((r) => r.item_id.replace('amazon', '') + '円 ' + r.n + '枚').join(' / ') || 'なし');
  const waits = await sql().query("SELECT to_char(ts AT TIME ZONE 'Asia/Tokyo','MM/DD HH24:MI') AS t, student_id, name, item FROM gift_requests WHERE status = '在庫待ち' ORDER BY ts", []);
  console.log('予約(在庫待ち):', waits.length ? '' : 'なし');
  waits.forEach((w) => console.log('  ' + w.t + ' ' + w.student_id + ' ' + w.name + ' ' + w.item));
}

async function add_(args) {
  const touched = new Set();
  for (let i = 0; i + 1 < args.length; i += 2) {
    const yen = String(args[i]).replace(/円$/, ''), code = String(args[i + 1]).trim().toUpperCase();
    const itemId = 'amazon' + yen;
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{6}-[A-Z0-9]{4,5}$/.test(code)) { console.log('形式がちがう:', code); continue; }
    const dup = await sql().query('SELECT item_id FROM gift_codes WHERE upper(code) = $1', [code]);
    if (dup.length) { console.log('もう登録ずみ:', code, dup[0].item_id); continue; }
    await sql().query('INSERT INTO gift_codes (item_id, code) VALUES ($1, $2)', [itemId, code]);
    console.log('登録:', yen + '円', code);
    touched.add(itemId);
  }
  for (const itemId of touched) {
    const done = await fulfillGiftWaits(itemId);
    done.forEach((d) => console.log('予約の人に渡した:', d.studentId, d.name, d.item));
  }
  await list_();
}

(async () => {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'add') await add_(rest);
  else await list_();
})().catch((e) => { console.error(e); process.exit(1); });
