const { sql } = require('../db');

// 🥇学年1位の生徒の勉強法(2026-12-01 先生の指示)。先生(00001)がアプリの中で書いて載せ、生徒は全員読める。
// 文章(と写真1枚・任意)を何本でも追加できる。直す・消すも先生だけ。
const ADMIN_ID = '00001';
const TITLE_MAX = 100;
const WHO_MAX = 100;
const BODY_MAX = 5000;
const IMAGE_MAX_BASE64 = 3 * 1024 * 1024;

let ready = null;
function ensureTable_() {
  if (!ready) {
    ready = sql().query(`CREATE TABLE IF NOT EXISTS study_tips (
      id SERIAL PRIMARY KEY, ts TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      title TEXT NOT NULL, who TEXT, body TEXT NOT NULL, mime TEXT, image_base64 TEXT)`, [])
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function handleStudyTipsList(body) {
  if (!String(body.id || '').trim()) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const rows = await sql().query('SELECT id, ts, updated_at, title, who, body, image_base64 IS NOT NULL AS has_image FROM study_tips ORDER BY id DESC LIMIT 200', []);
  return { ok: true, tips: rows.map((r) => ({ id: r.id, ts: r.ts, updatedAt: r.updated_at, title: r.title, who: r.who || '', body: r.body, hasImage: !!r.has_image })) };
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

async function handleStudyTipsDelete(body) {
  if (String(body.id || '').trim() !== ADMIN_ID) return { ok: false, error: 'forbidden' };
  await ensureTable_();
  await sql().query('DELETE FROM study_tips WHERE id = $1', [Number(body.tipId) || 0]);
  return { ok: true };
}

module.exports = { handleStudyTipsList, handleStudyTipsImage, handleStudyTipsSave, handleStudyTipsDelete };
