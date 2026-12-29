// 🎤 計算音読(2026-12-28 先生の指示)
// ・小4〜中1。1日1回、5〜40秒の録音を提出(40秒でアプリが自動で止めて自動提出。2026-12-28 先生の指示)。出しただけでMPが入る(1日の上限とは別)。
// ・問題は日付で決まる10問(全員同じ)。2027-01-03までは、たし算→ひき算→かけ算→わり算…と1日ずつ回る。
// ・2027-01-04(月)からは1週間ごとに問題を変える(その週は毎日同じ10問)。ひき算→かけ算→わり算→たし算→…(2026-12-29 先生の指示)。
// ・録音は15日で消す(提出・一覧のたびに古いものを消す)。
const { put, get, del } = require('@vercel/blob');
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo, sha256Hex } = require('../util');

const ONDOKU_MP_ = 5;
const ONDOKU_GRADES_ = ['小4', '小5', '小6', '中1'];
const ONDOKU_RETENTION_DAYS_ = 15;
const ONDOKU_MAX_SEC_ = 40, ONDOKU_MIN_SEC_ = 5;
const ONDOKU_KINDS_ = ['add', 'sub', 'mul', 'div'];
const ONDOKU_KIND_LABEL_ = { add: '1けたのたし算', sub: '1けたのひき算', mul: 'かけ算', div: 'わり算' };
const ADMIN_ID = '00001';

// 日付で決まる10問。アプリは ondokuStatus でこれを受け取って出す。
// 問題の数字は全部かえた(2026-12-28 先生の指示)。前の作り方(v1)の10問とは重ならないようにしている。
const ONDOKU_WEEKLY_START_ = '2027-01-04';
const ONDOKU_WEEKLY_KINDS_ = ['sub', 'mul', 'div', 'add'];
function ondokuProblems(day) {
  if (String(day) >= ONDOKU_WEEKLY_START_) return ondokuWeekly_(day);
  const old = {};
  ondokuProblemsV_(day, '', {}).list.forEach((p) => { old[p.q] = 1; });
  return ondokuProblemsV_(day, '#v2', old);
}
function ondokuProblemsV_(day, salt, skip) {
  const d0 = Date.UTC(2026, 11, 28);
  const p = String(day).split('-').map(Number);
  const n = Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - d0) / 86400000);
  const kind = ONDOKU_KINDS_[((n % 4) + 4) % 4];
  let s = 0;
  for (const c of String(day) + salt) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return (s >>> 8) / 16777216; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const seen = {}, list = [];
  let guard = 0;
  while (list.length < 10 && guard++ < 500) {
    const a = ri(2, 9), b = ri(2, 9);
    let q, ans;
    if (kind === 'add') { q = a + '+' + b; ans = a + b; }
    else if (kind === 'sub') { q = (a + b) + '−' + b; ans = a; }
    else if (kind === 'mul') { q = a + '×' + b; ans = a * b; }
    else { q = (a * b) + '÷' + b; ans = a; }
    if (seen[q] || skip[q]) continue;
    seen[q] = 1;
    list.push({ q, a: ans });
  }
  return { kind, label: ONDOKU_KIND_LABEL_[kind], list };
}

// 1週間ごと(月曜はじまり)の10問。週のはじめの日付で数字を決めるので、その週は毎日同じ問題。
function ondokuWeekly_(day) {
  const p = String(day).split('-').map(Number);
  const s0 = ONDOKU_WEEKLY_START_.split('-').map(Number);
  const n = Math.round((Date.UTC(p[0], p[1] - 1, p[2]) - Date.UTC(s0[0], s0[1] - 1, s0[2])) / 86400000);
  const w = Math.floor(n / 7);
  const kind = ONDOKU_WEEKLY_KINDS_[((w % 4) + 4) % 4];
  const ws = new Date(Date.UTC(s0[0], s0[1] - 1, s0[2]) + w * 7 * 86400000).toISOString().slice(0, 10);
  let s = 0;
  for (const c of ws + '#week') s = (s * 31 + c.charCodeAt(0)) >>> 0;
  const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return (s >>> 8) / 16777216; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const seen = {}, list = [];
  let guard = 0;
  while (list.length < 10 && guard++ < 500) {
    const a = ri(2, 9), b = ri(2, 9);
    let q, ans;
    if (kind === 'add') { q = a + '+' + b; ans = a + b; }
    else if (kind === 'sub') { q = (a + b) + '−' + b; ans = a; }
    else if (kind === 'mul') { q = a + '×' + b; ans = a * b; }
    else { q = (a * b) + '÷' + b; ans = a; }
    if (seen[q]) continue;
    seen[q] = 1;
    list.push({ q, a: ans });
  }
  return { kind, label: ONDOKU_KIND_LABEL_[kind] + '（今週の10問）', list };
}

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS ondoku_submits (
        id SERIAL PRIMARY KEY, day TEXT NOT NULL, student_id TEXT NOT NULL, name TEXT, grade TEXT,
        kind TEXT, problems JSONB, blob_url TEXT, mime TEXT, sec INTEGER, mp INTEGER NOT NULL DEFAULT 0,
        ts TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ, UNIQUE (day, student_id))`, [])
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// 15日たった録音を消す(記録の行は残し、音声だけ消す)。
async function cleanup_() {
  const rows = await sql().query('SELECT id, blob_url FROM ondoku_submits WHERE blob_url IS NOT NULL AND expires_at < now()', []);
  for (const r of rows) {
    try { await del(r.blob_url); } catch (e) { /* 続行 */ }
    await sql().query('UPDATE ondoku_submits SET blob_url = NULL WHERE id = $1', [r.id]);
  }
}

async function handleOndokuStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const day = dateKeyTokyo(new Date());
  const r = await sql().query('SELECT mp FROM ondoku_submits WHERE day = $1 AND student_id = $2', [day, id]);
  const c = await sql().query('SELECT COUNT(*)::int AS n FROM ondoku_submits WHERE student_id = $1', [id]);
  return { ok: true, day, done: r.length > 0, mp: ONDOKU_MP_, total: Number(c[0].n) || 0, today: ondokuProblems(day) };
}

async function handleOndokuSubmit(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const st = await findStudent(id);
  if (!st) return { ok: false, error: 'not_found' };
  if (id !== ADMIN_ID && !ONDOKU_GRADES_.includes(st.grade)) return { ok: false, error: 'grade_not_allowed' };
  const sec = Math.round(Number(body.sec) || 0);
  if (sec < ONDOKU_MIN_SEC_) return { ok: false, error: 'too_short' };
  const b64 = String(body.audioBase64 || '');
  const mime = /^audio\/(webm|mp4|ogg|mpeg|aac|x-m4a)/.test(String(body.mimeType || '')) ? String(body.mimeType).split(';')[0] : 'audio/webm';
  const bytes = Buffer.from(b64, 'base64');
  if (bytes.length < 2000) return { ok: false, error: 'too_short' };
  if (bytes.length > 3 * 1024 * 1024) return { ok: false, error: 'too_big' };
  const day = dateKeyTokyo(new Date());
  const pr = ondokuProblems(day);
  // 先に行を取る(1日1回。2回目はここで止まる)
  const ins = await sql().query(
    `INSERT INTO ondoku_submits (day, student_id, name, grade, kind, problems, sec, mp, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + ($9 || ' days')::interval)
     ON CONFLICT (day, student_id) DO NOTHING RETURNING id`,
    [day, id, st.name || '', st.grade || '', pr.kind, JSON.stringify(pr.list), Math.min(sec, ONDOKU_MAX_SEC_ + 5), ONDOKU_MP_, String(ONDOKU_RETENTION_DAYS_)]);
  if (!ins.length) return { ok: false, error: 'already_today' };
  const rowId = ins[0].id;
  let blob;
  try {
    const ext = mime.indexOf('mp4') >= 0 || mime.indexOf('aac') >= 0 || mime.indexOf('m4a') >= 0 ? 'm4a' : mime.indexOf('ogg') >= 0 ? 'ogg' : 'webm';
    blob = await put('ondoku/' + day + '/' + id + '.' + ext, bytes, { access: 'private', contentType: mime, addRandomSuffix: true });
  } catch (e) {
    await sql().query('DELETE FROM ondoku_submits WHERE id = $1', [rowId]);
    return { ok: false, error: 'upload_failed' };
  }
  await sql().query('UPDATE ondoku_submits SET blob_url = $2, mime = $3 WHERE id = $1', [rowId, blob.url, mime]);
  const p = await sql().query('UPDATE students SET points = points + $2 WHERE id = $1 RETURNING points', [id, ONDOKU_MP_]);
  try { await cleanup_(); } catch (e) { /* 続行 */ }
  return { ok: true, added: ONDOKU_MP_, newTotalPoints: p.length ? Number(p[0].points) : null };
}

async function checkAdmin_(body) {
  if (String(body.id || '').trim() !== ADMIN_ID) return false;
  const admin = await findStudent(ADMIN_ID);
  const pw = String(body.password || '');
  return !!(admin && admin.passwordHash && pw && sha256Hex(pw + admin.salt) === admin.passwordHash);
}

// 00001限定(パスワードも確かめる)：提出の一覧(新しい順・直近15日)。
async function handleOndokuList(body) {
  if (!(await checkAdmin_(body))) return { ok: false, error: 'wrong_password' };
  await ensureTable_();
  try { await cleanup_(); } catch (e) { /* 続行 */ }
  const rows = await sql().query(
    `SELECT id, day, student_id, name, grade, kind, problems, sec, mp, ts, (blob_url IS NOT NULL) AS has_audio
     FROM ondoku_submits WHERE ts >= now() - interval '16 days' ORDER BY ts DESC LIMIT 500`, []);
  return { ok: true, rows: rows.map((r) => Object.assign({}, r, { label: ONDOKU_KIND_LABEL_[r.kind] || r.kind })) };
}

// 00001限定(パスワードも確かめる)：録音の音声。
async function handleOndokuAudio(body) {
  if (!(await checkAdmin_(body))) return { ok: false, error: 'wrong_password' };
  await ensureTable_();
  const rows = await sql().query('SELECT blob_url, mime FROM ondoku_submits WHERE id = $1', [Number(body.subId) || 0]);
  if (!rows.length || !rows[0].blob_url) return { ok: false, error: 'not_found' };
  try {
    const r = await get(rows[0].blob_url, { access: 'private' });
    if (!r || !r.stream) return { ok: false, error: 'not_found' };
    const chunks = [];
    for await (const c of r.stream) chunks.push(Buffer.from(c));
    return { ok: true, mimeType: rows[0].mime || 'audio/webm', audioBase64: Buffer.concat(chunks).toString('base64') };
  } catch (e) {
    return { ok: false, error: 'not_found' };
  }
}

module.exports = { handleOndokuStatus, handleOndokuSubmit, handleOndokuList, handleOndokuAudio, ondokuProblems };
