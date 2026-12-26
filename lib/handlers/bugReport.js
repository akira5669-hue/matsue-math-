const { sql } = require('../db');
const { findStudent } = require('../students');
const { sendAdminEmail } = require('../mail');
const { dateKeyTokyo } = require('../util');

// 🐞バグ報告(2026-11-09〜)。アプリのまちがい(答えがおかしい・数がおかしい・動かないなど)を生徒が先生に送る。
// 送れるのはレベルBUG_MIN_LEVEL以上の生徒だけ(先生(00001)は条件なし)。1日bugPerDay_()件まで。
// 報告はbug_reportsに保存し、先生にメールでも届ける。画面写真(1枚・任意)は先生がアプリの一覧で見る。
// 本当にバグで直したら、scripts/bug-reports.js fix で報告した生徒にMPが入る(先生の許可なしで。2026-11-10〜。2026-11-14〜 ふつう50MP、2026-12-14〜 ふつう30MP、重大なものは100/200/300MP)。
// Claudeもscripts/bug-reports.jsで報告を読んで直し、修正済み(fixed)やバグではない(not_bug)を記録する。先生の一覧にもその結果が出る。
const BUG_MIN_LEVEL = 300;
// 2026-11-15〜 1日1件まで(先生の指示。それまでは3件)。2026-12-14〜 1日2件まで(先生の指示)
const BUG_PER_DAY_OLD = 3;
const BUG_PER_DAY_NEW = 1;
const BUG_PER_DAY_NEW_FROM = '2026-11-15';
const BUG_PER_DAY_DEC = 2;
const BUG_PER_DAY_DEC_FROM = '2026-12-14';
function bugPerDay_() {
  const t = dateKeyTokyo(new Date());
  return t >= BUG_PER_DAY_DEC_FROM ? BUG_PER_DAY_DEC : t >= BUG_PER_DAY_NEW_FROM ? BUG_PER_DAY_NEW : BUG_PER_DAY_OLD;
}
const TEXT_MAX = 1000;
const IMAGE_MAX_BASE64 = 3 * 1024 * 1024;
// 写真は3枚まで(リクエスト#18、2026-12-16)。1枚目はimage_base64、2・3枚目はextra_images(JSONの配列)。
// Vercelの送信の上限(約4.5MB)をこえないよう、写真ぜんぶで4MBまで。
const EXTRA_IMAGES_MAX = 2;
const IMAGES_TOTAL_MAX_BASE64 = 4 * 1024 * 1024;
// 「メインページ」「作図」「時事問題」「アメリカ横断」「ボス戦」も選べるように(バグ報告#226・#227)
const PLACES = ['計算', '文章題', '理科', '図形トレーニング', '中学受験問題', '高校受験問題', 'ガチャ', '作図', 'アンサー10', '時事問題', '四国88ヶ所めぐり', '射的', 'ボス戦', '4コマ漫画', 'ランキング', '学習記録', 'なんでも屋・MP交換', '特訓部屋', 'バグ報告・リクエスト', 'メインページ', 'その他'];

let tablesReady = null;
function ensureTables_() {
  if (!tablesReady) {
    tablesReady = sql().query(`CREATE TABLE IF NOT EXISTS bug_reports (
      id SERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(), date_key TEXT NOT NULL, student_id TEXT NOT NULL,
      name TEXT, grade TEXT, level INTEGER, place TEXT, what TEXT, detail TEXT, mime TEXT, image_base64 TEXT,
      status TEXT NOT NULL DEFAULT 'new')`, [])
      // Claudeが確かめた結果(scripts/bug-reports.js)：status='fixed'(修正済み)/'not_bug'(バグではない)と、そのメモ
      .then(() => sql().query('ALTER TABLE bug_reports ADD COLUMN IF NOT EXISTS fix_note TEXT, ADD COLUMN IF NOT EXISTS fixed_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS extra_images TEXT', []))
      .catch((e) => { tablesReady = null; throw e; });
  }
  return tablesReady;
}

async function todayCount_(id, today) {
  const r = await sql().query('SELECT count(*)::int AS n FROM bug_reports WHERE student_id = $1 AND date_key = $2', [id, today]);
  return Number(r[0].n) || 0;
}

async function handleBugReportStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTables_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const level = Number(row.level) || 1;
  const n = await todayCount_(id, dateKeyTokyo(new Date()));
  return { ok: true, level, minLevel: BUG_MIN_LEVEL, allowed: id === '00001' || level >= BUG_MIN_LEVEL, todayCount: n, perDay: bugPerDay_(), places: PLACES };
}

async function handleBugReportSubmit(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTables_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const level = Number(row.level) || 1;
  if (id !== '00001' && level < BUG_MIN_LEVEL) return { ok: false, error: 'level_low', level, minLevel: BUG_MIN_LEVEL };
  const place = PLACES.includes(body.place) ? body.place : 'その他';
  const what = String(body.what || '').trim().slice(0, TEXT_MAX);
  const detail = String(body.detail || '').trim().slice(0, TEXT_MAX);
  if (what.length < 5) return { ok: false, error: 'too_short' };
  let img = String(body.imageBase64 || '');
  if (img.length > IMAGE_MAX_BASE64) return { ok: false, error: 'too_large' };
  if (img && !/^[A-Za-z0-9+/=]+$/.test(img)) img = '';
  const okB64_ = (x) => typeof x === 'string' && x.length > 0 && x.length <= IMAGE_MAX_BASE64 && /^[A-Za-z0-9+/=]+$/.test(x);
  let extra = (Array.isArray(body.extraImages) ? body.extraImages : []).filter(okB64_).slice(0, EXTRA_IMAGES_MAX);
  if (!img && extra.length) img = extra.shift();
  if (img.length + extra.reduce((n, x) => n + x.length, 0) > IMAGES_TOTAL_MAX_BASE64) return { ok: false, error: 'too_large' };
  const imageCount = (img ? 1 : 0) + extra.length;
  const today = dateKeyTokyo(new Date());
  // 1日bugPerDay_()件まで(同時に送られても超えないよう、1つの文で数えてから入れる)
  const ins = await sql().query(
    `INSERT INTO bug_reports (date_key, student_id, name, grade, level, place, what, detail, mime, image_base64, extra_images)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $12
     WHERE (SELECT count(*) FROM bug_reports WHERE student_id = $2 AND date_key = $1) < $11 RETURNING id`,
    [today, id, row.name, row.grade || '', level, place, what, detail, img ? 'image/jpeg' : null, img || null, bugPerDay_(), extra.length ? JSON.stringify(extra) : null]
  );
  if (!ins.length) return { ok: false, error: 'limit', perDay: bugPerDay_() };
  await sendAdminEmail(
    `【バグ報告】${place}：${row.name}（${row.grade || ''}・Lv.${level}）`,
    [
      `報告番号: ${ins[0].id}`,
      `ID: ${id}　名前: ${row.name}　学年: ${row.grade || ''}　Lv.${level}`,
      `場所: ${place}`,
      '',
      `■何が起きたか\n${what}`,
      '',
      `■問題文・選んだ答え・正解とされた答えなど\n${detail || '（なし）'}`,
      '',
      img ? '📷 画面の写真あり' + (imageCount > 1 ? '（' + imageCount + '枚）' : '') + '（アプリの「🐞バグ報告」→先生用の一覧で見られます）' : '（画面の写真なし）',
    ].join('\n')
  );
  return { ok: true, reportId: ins[0].id, todayCount: await todayCount_(id, today), perDay: bugPerDay_() };
}

// 先生(00001)用：報告の一覧(新しい順・50件)と、写真・対応済みの切りかえ。
async function handleBugReportList(body) {
  if (String(body.id || '').trim() !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTables_();
  const rows = await sql().query('SELECT id, ts, student_id, name, grade, level, place, what, detail, status, fix_note, image_base64 IS NOT NULL AS has_image, COALESCE(json_array_length(extra_images::json), 0) AS extra_count FROM bug_reports ORDER BY id DESC LIMIT 50', []);
  return { ok: true, reports: rows.map((r) => ({ id: r.id, ts: r.ts, studentId: r.student_id, name: r.name, grade: r.grade, level: r.level, place: r.place, what: r.what, detail: r.detail, status: r.status, fixNote: r.fix_note || '', hasImage: !!r.has_image, imageCount: r.has_image ? 1 + (Number(r.extra_count) || 0) : 0 })) };
}
async function handleBugReportImage(body) {
  if (String(body.id || '').trim() !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTables_();
  const rows = await sql().query('SELECT mime, image_base64, extra_images FROM bug_reports WHERE id = $1', [Number(body.reportId) || 0]);
  if (!rows.length || !rows[0].image_base64) return { ok: false, error: 'not_found' };
  let extra = []; try { extra = JSON.parse(rows[0].extra_images || '[]'); } catch (e) { extra = []; }
  return { ok: true, mimeType: rows[0].mime, imageBase64: rows[0].image_base64, extraImages: Array.isArray(extra) ? extra : [] };
}
async function handleBugReportDone(body) {
  if (String(body.id || '').trim() !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTables_();
  const st = body.done ? 'done' : 'new';
  const r = await sql().query('UPDATE bug_reports SET status = $1 WHERE id = $2 RETURNING id, status', [st, Number(body.reportId) || 0]);
  return r.length ? { ok: true, status: r[0].status } : { ok: false, error: 'not_found' };
}

module.exports = { handleBugReportStatus, handleBugReportSubmit, handleBugReportList, handleBugReportImage, handleBugReportDone };
