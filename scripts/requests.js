// 💡リクエスト(アプリの構成・問題などの「こうしてほしい」)をClaude(や先生)がターミナルから確認・返事するスクリプト(2026-12-10〜)。
// 使い方(本番DBにつなぐ。終わったら .env.local を消す)：
//   vercel env pull .env.local --yes
//   node --env-file=.env.local scripts/requests.js list                       … まだ返事していないもの(status='new')
//   node --env-file=.env.local scripts/requests.js list all                   … 全部(新しい順50件)
//   node --env-file=.env.local scripts/requests.js reply <番号> <状態> "返事"  … 状態を変えて、送った生徒にお知らせで返事
//   node --env-file=.env.local scripts/requests.js mark <番号> <状態>          … 状態だけ変える(お知らせなし)
//   rm -f .env.local
// 状態：new=まだ / seen=読みました / adopted=採用 / later=いつか考える / declined=今回は見送り
// MPのお礼はなし(先生の指示があればそのときに決める)。
const { neon } = require('@neondatabase/serverless');

const sql = neon(process.env.DATABASE_URL);
const STATUSES = { seen: '👀 先生が読みました', adopted: '🎉 採用！', later: '🤔 いつか考える', declined: '🙏 今回は見送り', new: '📨 まだ' };

function show_(r) {
  const when = new Date(r.ts).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
  console.log(`#${r.id} [${r.status}] ${when}  ${r.name}（${r.grade}・ID ${r.student_id}・Lv.${r.level}）  種類: ${r.kind}`);
  console.log(`  こうしてほしい: ${r.what}`);
  if (r.why) console.log(`  理由・くわしく: ${r.why}`);
  if (r.reply) console.log(`  返事: ${r.reply}`);
  console.log('');
}

async function main() {
  const [cmd, a1, a2, a3] = process.argv.slice(2);
  if (cmd === 'list') {
    const rows = a1 === 'all'
      ? await sql.query('SELECT * FROM feature_requests ORDER BY id DESC LIMIT 50', [])
      : await sql.query("SELECT * FROM feature_requests WHERE status = 'new' ORDER BY id DESC", []);
    if (!rows.length) console.log('リクエストはありません。');
    rows.forEach(show_);
    return;
  }
  if (cmd === 'reply' || cmd === 'mark') {
    const id = Number(a1);
    if (!id || !STATUSES[a2]) throw new Error('使い方: reply <番号> <seen|adopted|later|declined> "返事"  /  mark <番号> <状態>');
    const reply = cmd === 'reply' ? String(a3 || '').trim() : null;
    if (cmd === 'reply' && !reply) throw new Error('返事の文を書いてください。');
    const r = await sql.query(
      'UPDATE feature_requests SET status = $1, reply = COALESCE($2, reply), replied_at = CASE WHEN $2::text IS NULL THEN replied_at ELSE now() END WHERE id = $3 RETURNING id, student_id, name, what',
      [a2, reply, id]
    );
    if (!r.length) throw new Error(`#${id} が見つかりません。`);
    if (reply) {
      const head = String(r[0].what || '').slice(0, 30);
      const msg = `💡 リクエスト「${head}${r[0].what.length > 30 ? '…' : ''}」に先生から返事が来たよ！（${STATUSES[a2]}）\n${reply}`;
      await sql.query(
        "UPDATE students SET pending_notice = CASE WHEN pending_notice IS NULL OR pending_notice = '' THEN $1 ELSE pending_notice || E'\\n\\n' || $1 END WHERE id = $2",
        [msg, r[0].student_id]
      );
      console.log(`#${id}（${r[0].name}）を ${a2} にして、お知らせで返事を送りました。`);
    } else {
      console.log(`#${id}（${r[0].name}）を ${a2} にしました。`);
    }
    return;
  }
  console.log('使い方: list [all] / reply <番号> <状態> "返事" / mark <番号> <状態>');
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
