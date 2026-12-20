// 全国公立高校合格判定サイト(/hantei)の利用回数を見るスクリプト(2026-12-20〜)。
// 使い方(本番DBにつなぐ。終わったら .env.local を消す)：
//   vercel env pull .env.local --yes
//   node --env-file=.env.local scripts/hantei-stats.js        … 日ごとの回数(最近14日)と都道府県別の合計
//   node --env-file=.env.local scripts/hantei-stats.js 60     … 日ごとの回数を最近60日分
//   rm -f .env.local
// 開いた回数(view)・判定した回数(judge)・人数(ブラウザごとのランダムな番号の数)を数える。
const { neon } = require('@neondatabase/serverless');

const sql = neon(process.env.DATABASE_URL);
const days = Math.max(1, Math.min(365, Number(process.argv[2]) || 14));

(async () => {
  await sql.query(`CREATE TABLE IF NOT EXISTS hantei_events (
    id SERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(), kind TEXT NOT NULL, pref TEXT, visitor TEXT)`, []);
  const daily = await sql.query(`SELECT to_char(ts AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD') AS d,
      count(*) FILTER (WHERE kind = 'view')::int AS views,
      count(DISTINCT visitor) FILTER (WHERE kind = 'view')::int AS people,
      count(*) FILTER (WHERE kind = 'judge')::int AS judges,
      count(DISTINCT visitor) FILTER (WHERE kind = 'judge')::int AS judge_people
    FROM hantei_events WHERE ts > now() - ($1 || ' days')::interval GROUP BY 1 ORDER BY 1`, [String(days)]);
  console.log(`日付        開いた回数  開いた人数  判定した回数  判定した人数`);
  for (const r of daily) console.log(`${r.d}  ${String(r.views).padStart(10)}  ${String(r.people).padStart(10)}  ${String(r.judges).padStart(12)}  ${String(r.judge_people).padStart(12)}`);
  const total = await sql.query(`SELECT count(*) FILTER (WHERE kind='view')::int AS views, count(DISTINCT visitor)::int AS people,
      count(*) FILTER (WHERE kind='judge')::int AS judges, min(ts) AS since FROM hantei_events`, []);
  const t = total[0];
  console.log(`\n合計（${t.since ? new Date(t.since).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + '〜' : 'まだ記録なし'}）: 開いた ${t.views}回・${t.people}人 / 判定 ${t.judges}回`);
  const prefs = await sql.query(`SELECT pref, count(*)::int AS n FROM hantei_events WHERE kind = 'judge' GROUP BY 1 ORDER BY 2 DESC`, []);
  if (prefs.length) console.log('都道府県別の判定回数: ' + prefs.map((r) => `${r.pref || '?'} ${r.n}`).join('、'));
})().catch((e) => { console.error(e); process.exit(1); });
