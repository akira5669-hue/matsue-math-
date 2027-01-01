// 🎓 学年の表示名(2027-01-01 先生の指示)。3月1日に全員の学年を1つ上げるとき、中3だった生徒は「高1」にする。
// ただし問題・MP・ミッションなどはすべて中3と同じに動かすため、gradeの列は「中3」のままにして、
// 表示だけ grade_label(例：'高1')を使う。ランキングなどで学年を出すところは gradeLabelFor(id, grade) を通す。
const { sql } = require('./db');
const { dateKeyTokyo } = require('./util');

let labels_ = new Map();
let loadedAt_ = 0;
async function refreshGradeLabels() {
  if (Date.now() - loadedAt_ < 5 * 60 * 1000) return;
  loadedAt_ = Date.now();
  try {
    const r = await sql().query("SELECT id, grade_label FROM students WHERE grade_label IS NOT NULL AND grade_label <> ''", []);
    labels_ = new Map(r.map((x) => [String(x.id).trim(), String(x.grade_label)]));
  } catch (e) { loadedAt_ = 0; }
}
function gradeLabelFor(id, grade) { return labels_.get(String(id || '').trim()) || grade; }

// 📅 進級：2027-03-01(JST)になったら1回だけ、全員の学年を1つ上げる(cron-dailyから毎日呼ぶ。grade_promotionsで1回だけ)。
// 小3→小4、小4→小5、小5→小6、小6→中1、中1→中2、中2→中3。中3はgradeは中3のまま、grade_labelを'高1'にする。00001は変えない。
const PROMOTE_YEAR_ = 2027;
const PROMOTE_DATE_ = '2027-03-01';
async function promoteGradesIfDue() {
  if (dateKeyTokyo(new Date()) < PROMOTE_DATE_) return { ok: true, skipped: 'not_yet' };
  await sql().query('CREATE TABLE IF NOT EXISTS grade_promotions (year INTEGER PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(), moved INTEGER)', []);
  const r = await sql().query(`
    WITH ins AS (INSERT INTO grade_promotions (year) VALUES ($1) ON CONFLICT DO NOTHING RETURNING year),
    upd AS (
      UPDATE students SET
        grade_label = CASE WHEN grade = '中3' THEN '高1' ELSE grade_label END,
        grade = CASE grade WHEN '小3' THEN '小4' WHEN '小4' THEN '小5' WHEN '小5' THEN '小6' WHEN '小6' THEN '中1'
                           WHEN '中1' THEN '中2' WHEN '中2' THEN '中3' ELSE grade END
      WHERE id <> '00001' AND EXISTS (SELECT 1 FROM ins)
        AND (grade IN ('小3','小4','小5','小6','中1','中2') OR (grade = '中3' AND (grade_label IS NULL OR grade_label = '')))
      RETURNING id)
    SELECT (SELECT count(*) FROM ins) AS did, (SELECT count(*) FROM upd) AS moved`, [PROMOTE_YEAR_]);
  const did = Number(r[0].did) > 0, moved = Number(r[0].moved) || 0;
  if (did) { await sql().query('UPDATE grade_promotions SET moved = $2 WHERE year = $1', [PROMOTE_YEAR_, moved]); loadedAt_ = 0; }
  return { ok: true, did, moved };
}

module.exports = { refreshGradeLabels, gradeLabelFor, promoteGradesIfDue };
