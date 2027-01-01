// 🎖️ ことば道場の師範マーク(2027-01-01 先生の指示)：師範を1つ以上もっている生徒は、ランキングのニックネームの後ろに🎖️、4つ全部(ことば大師範)なら👑をつける。
// nicknameWithProfession_(ranking.js)から使う。師範の一覧は5分ごとに読みなおす(api/index.js で refreshDojoBadges を呼ぶ)。先生00001はつけない。
const { sql } = require('./db');
let badges_ = new Map();
let loadedAt_ = 0;
async function refreshDojoBadges() {
  if (Date.now() - loadedAt_ < 5 * 60 * 1000) return;
  loadedAt_ = Date.now();
  try {
    const r = await sql().query("SELECT student_id AS id, count(DISTINCT unit) AS n FROM dojo_stats WHERE rank >= 5 AND student_id <> '00001' GROUP BY student_id", []);
    badges_ = new Map(r.map((x) => [String(x.id).trim(), Number(x.n) >= 4 ? '👑' : '🎖️']));
  } catch (e) { /* まだ表がないときなど */ }
}
function dojoBadgeFor(id) { return badges_.get(String(id || '').trim()) || ''; }
module.exports = { refreshDojoBadges, dojoBadgeFor };
