// 🐞バグ報告をClaude(や先生)がターミナルから確認・記録するためのスクリプト(2026-11-09〜)。
// 使い方(本番DBにつなぐ。終わったら .env.local を消す)：
//   vercel env pull .env.local --yes
//   node --env-file=.env.local scripts/bug-reports.js list          … まだ対応していない報告(status='new')
//   node --env-file=.env.local scripts/bug-reports.js list all      … 全部(新しい順50件)
//   node --env-file=.env.local scripts/bug-reports.js img <番号> <保存先フォルダ>   … 画面の写真をjpgで保存
//   node --env-file=.env.local scripts/bug-reports.js fix <番号> "直した内容" [MP]  … 修正済みにして、報告した生徒にMP(ふつう30(12/13までは50)、重大なものは100/200/300)とお知らせ
//   node --env-file=.env.local scripts/bug-reports.js notbug <番号> "理由"          … バグではなかった(理由を生徒にお知らせ。MPなし)
//   rm -f .env.local
// 状態(status)：new=未対応 / fixed=修正済み / not_bug=バグではない / done=先生が対応済みにした
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

const sql = neon(process.env.DATABASE_URL);
// 本当にバグだった(修正した)報告には、先生の許可なしで報告した生徒にMP(2026-11-10 先生の指示)。
// 2026-11-14〜 ふつうは50MP。重大な報告のときだけ100・200・300MP(4つ目の引数で指定)。
// 2026-12-14〜 ふつうは30MP(先生の指示)。重大なものは今までどおり100・200・300MP。
const FIX_REWARD_MP_DEFAULT = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }) >= '2026-12-14' ? 30 : 50;
const FIX_REWARD_MP_ALLOWED = [30, 50, 100, 200, 300];

async function ensureCols_() {
  await sql.query('ALTER TABLE bug_reports ADD COLUMN IF NOT EXISTS fix_note TEXT, ADD COLUMN IF NOT EXISTS fixed_at TIMESTAMPTZ', []);
}

function show_(r) {
  const when = new Date(r.ts).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
  console.log(`#${r.id} [${r.status}] ${when}  ${r.name}（${r.grade}・ID ${r.student_id}・Lv.${r.level}）  場所: ${r.place}${r.has_image ? '  📷写真あり' + (Number(r.extra_count) ? '（' + (1 + Number(r.extra_count)) + '枚）' : '') : ''}`);
  console.log(`  何が起きた: ${r.what}`);
  if (r.detail) console.log(`  くわしく: ${r.detail}`);
  if (r.fix_note) console.log(`  対応メモ: ${r.fix_note}`);
  console.log('');
}

(async () => {
  await ensureCols_();
  const [cmd, a1, a2, a3] = process.argv.slice(2);
  const FIX_REWARD_MP = a3 === undefined ? FIX_REWARD_MP_DEFAULT : Number(a3);
  if (cmd === 'fix' && !FIX_REWARD_MP_ALLOWED.includes(FIX_REWARD_MP)) { console.log('MPは 30・50・100・200・300 のどれかにしてください(ふつうは' + FIX_REWARD_MP_DEFAULT + ')。'); return; }
  if (cmd === 'list') {
    const rows = await sql.query(
      `SELECT id, ts, student_id, name, grade, level, place, what, detail, status, fix_note, image_base64 IS NOT NULL AS has_image, COALESCE(json_array_length(extra_images::json), 0) AS extra_count
       FROM bug_reports ${a1 === 'all' ? '' : "WHERE status = 'new'"} ORDER BY id DESC LIMIT 50`, []);
    if (!rows.length) console.log(a1 === 'all' ? '報告はまだありません。' : '未対応の報告はありません。');
    rows.forEach(show_);
  } else if (cmd === 'img') {
    const rows = await sql.query('SELECT image_base64, extra_images FROM bug_reports WHERE id = $1', [Number(a1)]);
    if (!rows.length || !rows[0].image_base64) { console.log('写真がありません。'); return; }
    // 写真は3枚まで(リクエスト#18)。2枚目からは bug_N_2.jpg・bug_N_3.jpg
    let extra = []; try { extra = JSON.parse(rows[0].extra_images || '[]'); } catch (e) { extra = []; }
    [rows[0].image_base64].concat(extra).forEach((b64, i) => {
      const out = path.join(a2 || '.', `bug_${Number(a1)}${i ? '_' + (i + 1) : ''}.jpg`);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, Buffer.from(b64, 'base64'));
      console.log('保存しました: ' + out);
    });
  } else if (cmd === 'fix' || cmd === 'notbug') {
    const note = String(a2 || '').trim();
    if (!Number(a1) || !note) { console.log('番号とメモを指定してください。'); return; }
    const st = cmd === 'fix' ? 'fixed' : 'not_bug';
    const prev = await sql.query('SELECT status FROM bug_reports WHERE id = $1', [Number(a1)]);
    if (!prev.length) { console.log('その番号の報告はありません。'); return; }
    const r = await sql.query('UPDATE bug_reports SET status = $1, fix_note = $2, fixed_at = now() WHERE id = $3 RETURNING id, student_id, name', [st, note, Number(a1)]);
    if (cmd === 'fix' && prev[0].status !== 'fixed') {
      // 報告してくれた生徒にMPとお知らせ(次にアプリを開いたときに出る)。同じ報告で2回は入れない。
      const msg = `🐞 報告してくれたバグ（報告番号${r[0].id}）を直しました！教えてくれてありがとう。お礼に${FIX_REWARD_MP}MPプレゼント！\n直したこと：${note}`;
      const p = await sql.query(
        "UPDATE students SET points = points + $3, pending_notice = CASE WHEN pending_notice IS NULL OR pending_notice = '' THEN $1 ELSE pending_notice || E'\\n\\n' || $1 END WHERE id = $2 RETURNING points",
        [msg, r[0].student_id, FIX_REWARD_MP]);
      console.log(`${r[0].name}に${FIX_REWARD_MP}MPを入れました（今 ${p.length ? p[0].points : '?'}MP）。`);
    } else if (cmd === 'notbug' && prev[0].status !== 'not_bug') {
      // バグではなかったときも、報告してくれた生徒に理由を知らせる(MPなし。2026-12-27 先生の指示「生徒に説明してあげて」)
      const msg = `🐞 報告（報告番号${r[0].id}）を調べたよ。教えてくれてありがとう。調べた結果、アプリのまちがいではなかったよ。\n${note}`;
      await sql.query(
        "UPDATE students SET pending_notice = CASE WHEN pending_notice IS NULL OR pending_notice = '' THEN $1 ELSE pending_notice || E'\\n\\n' || $1 END WHERE id = $2",
        [msg, r[0].student_id]);
      console.log(`${r[0].name}にお知らせ（理由）を送りました。`);
    } else if (cmd === 'fix') {
      console.log('この報告は前にも修正済みにしていたので、MPは入れていません（メモだけ更新）。');
    }
    console.log(`#${r[0].id}（${r[0].name}）を ${st} にしました。`);
  } else {
    console.log('使い方は、このファイルの先頭のコメントを見てください。');
  }
})().catch((e) => { console.error(e); process.exit(1); });
