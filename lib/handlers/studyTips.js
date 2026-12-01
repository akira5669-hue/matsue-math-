const { sql } = require('../db');

// 🥇学年1位の生徒の勉強法(2026-12-01 先生の指示)。先生(00001)がアプリの中で書いて載せ、生徒は全員読める。
// 文章(と写真1枚・任意)を何本でも追加できる。直す・消すも先生だけ。
const ADMIN_ID = '00001';
const TITLE_MAX = 100;
const WHO_MAX = 100;
const BODY_MAX = 5000;
const IMAGE_MAX_BASE64 = 3 * 1024 * 1024;
// 読んで「いいね」(1つの記事に1人1回)。MPは記事ごとではなく、全部の記事にいいねしたら合わせて+5MP(1人1回だけ。1日のMP上限とは別)。
// 2026-12-01 先生の指示(はじめは記事ごとに+5MPだったが「①から⑥を合わせて5MP」に変更)。
const LIKE_MP = 5;

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS study_tips (
      id SERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      title TEXT NOT NULL, who TEXT, body TEXT NOT NULL, mime TEXT, image_base64 TEXT)`, [])
      .then(() => sql().query('CREATE TABLE IF NOT EXISTS study_tip_likes (tip_id INTEGER NOT NULL, student_id TEXT NOT NULL, mp INTEGER NOT NULL DEFAULT 0, ts TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (tip_id, student_id))', []))
      .then(() => sql().query('CREATE TABLE IF NOT EXISTS study_tip_bonus (student_id TEXT PRIMARY KEY, mp INTEGER NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now())', []))
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function handleStudyTipsList(body) {
  if (!String(body.id || '').trim()) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const rows = await sql().query('SELECT id, ts, updated_at, title, who, body, image_base64 IS NOT NULL AS has_image FROM study_tips ORDER BY id DESC LIMIT 200', []);
  const id = String(body.id).trim();
  const cnt = await sql().query('SELECT tip_id, count(*)::int AS n, bool_or(student_id = $1) AS mine FROM study_tip_likes GROUP BY tip_id', [id]);
  const likes = {};
  cnt.forEach((c) => { likes[c.tip_id] = { n: Number(c.n) || 0, mine: !!c.mine }; });
  const b = await sql().query('SELECT 1 FROM study_tip_bonus WHERE student_id = $1', [id]);
  return { ok: true, likeMp: LIKE_MP, bonusDone: b.length > 0, tips: rows.map((r) => ({ id: r.id, ts: r.ts, updatedAt: r.updated_at, title: r.title, who: r.who || '', body: r.body, hasImage: !!r.has_image, likes: (likes[r.id] || {}).n || 0, liked: !!(likes[r.id] || {}).mine })) };
}

async function handleStudyTipsImage(body) {
  if (!String(body.id || '').trim()) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const rows = await sql().query('SELECT mime, image_base64 FROM study_tips WHERE id = $1', [Number(body.tipId) || 0]);
  if (!rows.length || !rows[0].image_base64) return { ok: false, error: 'not_found' };
  return { ok: true, mimeType: rows[0].mime || 'image/jpeg', imageBase64: rows[0].image_base64 };
}

async function handleStudyTipsSave(body) {
  if (String(body.id || '').trim() !== ADMIN_ID) return { ok: false, error: 'forbidden' };
  const title = String(body.title || '').trim().slice(0, TITLE_MAX);
  const who = String(body.who || '').trim().slice(0, WHO_MAX);
  const text = String(body.body || '').trim().slice(0, BODY_MAX);
  if (!title || !text) return { ok: false, error: 'empty' };
  let img = null;
  if (body.imageBase64) {
    img = String(body.imageBase64);
    if (img.length > IMAGE_MAX_BASE64) return { ok: false, error: 'image_too_large' };
  }
  await ensureTable_();
  const tipId = Number(body.tipId) || 0;
  if (tipId) {
    // 写真：新しい写真があれば入れかえ、removeImageなら消す、どちらでもなければそのまま
    const rows = img
      ? await sql().query('UPDATE study_tips SET title=$2, who=$3, body=$4, mime=$5, image_base64=$6, updated_at=now() WHERE id=$1 RETURNING id', [tipId, title, who, text, 'image/jpeg', img])
      : body.removeImage
        ? await sql().query('UPDATE study_tips SET title=$2, who=$3, body=$4, mime=NULL, image_base64=NULL, updated_at=now() WHERE id=$1 RETURNING id', [tipId, title, who, text])
        : await sql().query('UPDATE study_tips SET title=$2, who=$3, body=$4, updated_at=now() WHERE id=$1 RETURNING id', [tipId, title, who, text]);
    if (!rows.length) return { ok: false, error: 'not_found' };
    return { ok: true, tipId };
  }
  const rows = await sql().query('INSERT INTO study_tips (title, who, body, mime, image_base64) VALUES ($1,$2,$3,$4,$5) RETURNING id', [title, who, text, img ? 'image/jpeg' : null, img]);
  return { ok: true, tipId: rows[0].id };
}

async function handleStudyTipsLike(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const tipId = Number(body.tipId) || 0;
  await ensureTable_();
  const t = await sql().query('SELECT id FROM study_tips WHERE id = $1', [tipId]);
  if (!t.length) return { ok: false, error: 'not_found' };
  const st = await sql().query('SELECT id FROM students WHERE id = $1', [id]);
  if (!st.length) return { ok: false, error: 'not_found' };
  const ins = await sql().query('INSERT INTO study_tip_likes (tip_id, student_id, mp) VALUES ($1, $2, 0) ON CONFLICT DO NOTHING RETURNING tip_id', [tipId, id]);
  const n = await sql().query('SELECT count(*)::int AS n FROM study_tip_likes WHERE tip_id = $1', [tipId]);
  const likes = Number(n[0].n) || 0;
  // 今ある記事ぜんぶにいいねしたら、+5MP(1人1回だけ)
  const left = await sql().query('SELECT count(*)::int AS n FROM study_tips t WHERE NOT EXISTS (SELECT 1 FROM study_tip_likes l WHERE l.tip_id = t.id AND l.student_id = $1)', [id]);
  const remaining = Number(left[0].n) || 0;
  if (remaining > 0) return { ok: true, added: 0, already: !ins.length, likes, remaining };
  const bonus = await sql().query('INSERT INTO study_tip_bonus (student_id, mp) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING mp', [id, LIKE_MP]);
  if (!bonus.length) return { ok: true, added: 0, already: !ins.length, likes, remaining: 0, bonusDone: true };
  const up = await sql().query('UPDATE students SET points = points + $2 WHERE id = $1 RETURNING points', [id, LIKE_MP]);
  return { ok: true, added: LIKE_MP, points: up.length ? Number(up[0].points) : null, likes, remaining: 0, bonusDone: true };
}

async function handleStudyTipsDelete(body) {
  if (String(body.id || '').trim() !== ADMIN_ID) return { ok: false, error: 'forbidden' };
  await ensureTable_();
  await sql().query('DELETE FROM study_tips WHERE id = $1', [Number(body.tipId) || 0]);
  return { ok: true };
}

module.exports = { handleStudyTipsList, handleStudyTipsImage, handleStudyTipsSave, handleStudyTipsDelete, handleStudyTipsLike };
