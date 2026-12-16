// 先生が生徒にわたす「空のID」を作る(2026-12-16〜)。名前・学年・パスワードは空のまま。
// 生徒本人がログイン画面の「はじめての人」で、このIDと名前・学年・パスワードを入れて使い始める(lib/handlers/auth.js claimReservedId_)。
// 使い方(本番DBにつなぐ。終わったら .env.local を消す)：
//   vercel env pull .env.local --yes
//   node --env-file=.env.local scripts/reserve-ids.js list      … まだ使われていない空のID
//   node --env-file=.env.local scripts/reserve-ids.js add <数>   … 空のIDを<数>個つくる(1〜10)
//   rm -f .env.local
const { neon } = require('@neondatabase/serverless');
const sql = neon(process.env.DATABASE_URL);

// lib/handlers/auth.js の nextStudentId と同じ決め方(空いている一番小さい番号)
async function nextStudentId_() {
  const rows = await sql.query("SELECT id FROM students WHERE id ~ '^[0-9]{5}$'", []);
  const used = new Set(rows.map((r) => parseInt(r.id, 10)));
  let max = 0;
  used.forEach((n) => { if (n > max) max = n; });
  for (let i = 1; i <= max; i++) if (!used.has(i)) return String(i).padStart(5, '0');
  return String(max + 1).padStart(5, '0');
}

(async () => {
  const [cmd, a1] = process.argv.slice(2);
  if (cmd === 'list') {
    const r = await sql.query("SELECT id, created_at FROM students WHERE password_hash IS NULL AND COALESCE(TRIM(name), '') = '' ORDER BY id", []);
    if (!r.length) console.log('空のIDはありません。');
    r.forEach((x) => console.log(x.id + '  （作った日 ' + new Date(x.created_at).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' }) + '）'));
  } else if (cmd === 'add') {
    const n = Number(a1);
    if (!(n >= 1 && n <= 10)) { console.log('数は1〜10にしてください。'); return; }
    const made = [];
    while (made.length < n) {
      const id = await nextStudentId_();
      try {
        await sql.query(
          `INSERT INTO students (id, name, password_hash, salt, created_at, grade, points, guardian, level, exp, last_login)
           VALUES ($1, '', NULL, NULL, now(), '', 0, '', 1, 0, NULL)`, [id]);
        made.push(id);
      } catch (e) {
        if (e && e.code === '23505') continue;
        throw e;
      }
    }
    console.log('空のIDを作りました: ' + made.join('、'));
  } else {
    console.log('使い方は、このファイルの先頭のコメントを見てください。');
  }
})().catch((e) => { console.error(e); process.exit(1); });
