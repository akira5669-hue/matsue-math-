const { sql } = require('../db');
const { findStudent } = require('../students');
const { sendAdminEmail } = require('../mail');
const { dateKeyTokyo } = require('../util');

// 💡リクエスト(2026-12-10〜、先生の指示)。アプリの構成・問題などの「こうしてほしい」を生徒が先生に送る。
// 送れるのはレベルREQ_MIN_LEVEL以上の生徒だけ(先生(00001)は条件なし)。1日REQ_PER_DAY件まで。MPのお礼はなし。
// 届いたものはfeature_requestsに保存し、先生にメールでも届ける。Claudeは scripts/requests.js で読み、返事(お知らせ)を送る。
const REQ_MIN_LEVEL = 800; // 2026-12-11 500→800(先生の指示)
const REQ_PER_DAY = 1;
const TEXT_MAX = 1000;
const KINDS = ['アプリの構成・画面', '新しい問題・単元', '問題の難しさ・量', 'イベント・ゲーム', 'その他'];

let tablesReady = null;
function ensureTables_() {
  if (!tablesReady) {
    tablesReady = sql().query(`CREATE TABLE IF NOT EXISTS feature_requests (
      id SERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(), date_key TEXT NOT NULL, student_id TEXT NOT NULL,
      name TEXT, grade TEXT, level INTEGER, kind TEXT, what TEXT, why TEXT,
      status TEXT NOT NULL DEFAULT 'new', reply TEXT, replied_at TIMESTAMPTZ)`, [])
      .catch((e) => { tablesReady = null; throw e; });
  }
  return tablesReady;
}

async function todayCount_(id, today) {
  const r = await sql().query('SELECT count(*)::int AS n FROM feature_requests WHERE student_id = $1 AND date_key = $2', [id, today]);
  return Number(r[0].n) || 0;
}

async function handleRequestStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTables_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const level = Number(row.level) || 1;
  const n = await todayCount_(id, dateKeyTokyo(new Date()));
  // 自分が送ったもの(新しい順・10件)と、その返事
  const mine = await sql().query('SELECT id, ts, kind, what, status, reply FROM feature_requests WHERE student_id = $1 ORDER BY id DESC LIMIT 10', [id]);
  return {
    ok: true, level, minLevel: REQ_MIN_LEVEL, allowed: id === '00001' || level >= REQ_MIN_LEVEL, todayCount: n, perDay: REQ_PER_DAY, kinds: KINDS,
    mine: mine.map((r) => ({ id: r.id, ts: r.ts, kind: r.kind, what: r.what, status: r.status, reply: r.reply || '' })),
  };
}

async function handleRequestSubmit(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTables_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const level = Number(row.level) || 1;
  if (id !== '00001' && level < REQ_MIN_LEVEL) return { ok: false, error: 'level_low', level, minLevel: REQ_MIN_LEVEL };
  const kind = KINDS.includes(body.kind) ? body.kind : 'その他';
  const what = String(body.what || '').trim().slice(0, TEXT_MAX);
  const why = String(body.why || '').trim().slice(0, TEXT_MAX);
  if (what.length < 5) return { ok: false, error: 'too_short' };
  const today = dateKeyTokyo(new Date());
  const ins = await sql().query(
    `INSERT INTO feature_requests (date_key, student_id, name, grade, level, kind, what, why)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8
     WHERE (SELECT count(*) FROM feature_requests WHERE student_id = $2 AND date_key = $1) < $9 RETURNING id`,
    [today, id, row.name, row.grade || '', level, kind, what, why, REQ_PER_DAY]
  );
  if (!ins.length) return { ok: false, error: 'limit', perDay: REQ_PER_DAY };
  await sendAdminEmail(
    `【リクエスト】${kind}：${row.name}（${row.grade || ''}・Lv.${level}）`,
    [
      `リクエスト番号: ${ins[0].id}`,
      `ID: ${id}　名前: ${row.name}　学年: ${row.grade || ''}　Lv.${level}`,
      `種類: ${kind}`,
      '',
      `■こうしてほしい\n${what}`,
      '',
      `■理由・くわしく\n${why || '（なし）'}`,
    ].join('\n')
  );
  return { ok: true, requestId: ins[0].id, todayCount: await todayCount_(id, today), perDay: REQ_PER_DAY };
}

// 先生(00001)用：届いたリクエストの一覧(新しい順・50件)
async function handleRequestList(body) {
  if (String(body.id || '').trim() !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTables_();
  const rows = await sql().query('SELECT id, ts, student_id, name, grade, level, kind, what, why, status, reply FROM feature_requests ORDER BY id DESC LIMIT 50', []);
  return { ok: true, requests: rows.map((r) => ({ id: r.id, ts: r.ts, studentId: r.student_id, name: r.name, grade: r.grade, level: r.level, kind: r.kind, what: r.what, why: r.why, status: r.status, reply: r.reply || '' })) };
}

// 💡これまでに追加したリクエスト(リクエスト#72、2026-12-30)：採用したものだけを、名前なしで全員に見せる。
async function handleRequestAdopted() {
  await ensureTables_();
  const rows = await sql().query("SELECT id, to_char(replied_at AT TIME ZONE 'Asia/Tokyo', 'FMMM/FMDD') AS d, what, reply FROM feature_requests WHERE status = 'adopted' ORDER BY id DESC LIMIT 200", []);
  return { ok: true, list: rows.map((x) => ({ id: x.id, date: x.d || '', what: String(x.what || '').slice(0, 200), reply: String(x.reply || '').slice(0, 400) })) };
}

module.exports = { handleRequestStatus, handleRequestSubmit, handleRequestList, handleRequestAdopted, REQ_STATUS_LABELS: { new: '先生が読む前', seen: '先生が読みました', adopted: '採用！', later: 'いつか考える', declined: '今回は見送り' } };
