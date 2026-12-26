// 🏠マイホーム購入企画(2026-12-26 先生の指示)
// ・レベル500以上なら、全国の好きな町(lib/myhomeData.js)に家を1軒買える(最大12000MP〜最安2000MP)。
// ・都市部(u)はマンションだけ、農村・過疎部(r)は戸建てだけ、中間(m)はどちらか選べる。
// ・買うと自分の部屋が1つ持てて、持っている武器や小物を飾れる(飾っても使える。飾る物の記録だけ持つ)。
// ・1人1軒。引っ越すと、今の家は買った値段の半分で売れる(飾った物は新しい部屋へそのまま)。
// ・ほかの人がどの町に住んでいるか(ニックネーム)は見られる。部屋の中は見られない。
// ・2026-12-27から全員(それまでは先生00001だけのプレビュー)。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { MYHOME_TOWNS, MYHOME_TOWN_BY_KEY } = require('../myhomeData');
const { nicknameForId } = require('./ranking');
const { logShopPurchase_ } = require('./shop');

const MYHOME_START_ = '2026-12-27'; // 2026-12-26 先生の指示：12月27日から全員が買える
const { dateKeyTokyo } = require('../util');
const MYHOME_MIN_LEVEL_ = 500;
const MYHOME_DECOR_MAX_ = 12;
const DECOR_RE_ = /^(item|flame|ds|gem|fig):[A-Za-z0-9_]{0,40}$/;

function openFor_(id) { return id === '00001' || dateKeyTokyo(new Date()) >= MYHOME_START_; }

let ready_ = null;
function ensureTable_() {
  if (!ready_) {
    ready_ = sql().query(`CREATE TABLE IF NOT EXISTS my_home (
      student_id TEXT PRIMARY KEY, town_key TEXT NOT NULL, home_type TEXT NOT NULL, price INTEGER NOT NULL,
      bought_at TIMESTAMPTZ NOT NULL DEFAULT now(), decor JSONB NOT NULL DEFAULT '[]'::jsonb)`, []).catch((e) => { ready_ = null; throw e; });
  }
  return ready_;
}

function typesFor_(kind) { return kind === 'u' ? ['mansion'] : kind === 'r' ? ['house'] : ['mansion', 'house']; }
function typeLabel_(t) { return t === 'mansion' ? 'マンション' : '戸建て'; }
function homeOut_(h) {
  if (!h) return null;
  const t = MYHOME_TOWN_BY_KEY[h.town_key];
  return {
    key: h.town_key, pref: t ? t.pref : '', city: t ? t.city : '', type: h.home_type, price: Number(h.price) || 0,
    sellMp: Math.floor((Number(h.price) || 0) / 2), boughtAt: h.bought_at, decor: Array.isArray(h.decor) ? h.decor : [],
  };
}
async function myHome_(id) {
  const r = await sql().query('SELECT * FROM my_home WHERE student_id = $1', [id]);
  return r[0] || null;
}

async function handleMyhomeStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const counts = await sql().query('SELECT town_key, count(*)::int AS n FROM my_home GROUP BY town_key', []);
  const cnt = {};
  counts.forEach((c) => { cnt[c.town_key] = c.n; });
  return {
    ok: true, open: openFor_(id), minLevel: MYHOME_MIN_LEVEL_, level: Number(row.level) || 0, points: Number(row.points) || 0,
    home: homeOut_(await myHome_(id)),
    towns: MYHOME_TOWNS.map((t) => ({ key: t.key, pref: t.pref, city: t.city, kind: t.kind, mp: t.mp, residents: cnt[t.key] || 0 })),
    decorMax: MYHOME_DECOR_MAX_,
  };
}

async function handleMyhomeBuy(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!openFor_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (id !== '00001' && (Number(row.level) || 0) < MYHOME_MIN_LEVEL_) return { ok: false, error: 'level', minLevel: MYHOME_MIN_LEVEL_ };
  const town = MYHOME_TOWN_BY_KEY[String(body.key || '')];
  if (!town) return { ok: false, error: 'bad_town' };
  const type = String(body.type || '');
  if (typesFor_(town.kind).indexOf(type) === -1) return { ok: false, error: 'bad_type' };
  const cur = await myHome_(id);
  if (cur && cur.town_key === town.key && cur.home_type === type) return { ok: false, error: 'same_home' };
  const sell = cur ? Math.floor((Number(cur.price) || 0) / 2) : 0;
  const net = town.mp - sell; // 今の家を半額で売って、新しい家を買う(マイナスならMPがふえる)
  const up = await sql().query('UPDATE students SET points = points - $1 WHERE id = $2 AND points >= $1 RETURNING points', [net, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points', need: net, points: Number(row.points) || 0 };
  // 前の家の記録が同時に変わっていたら(2台で同時に押したなど)、払ったMPを戻す
  const upd = cur
    ? await sql().query('UPDATE my_home SET town_key = $1, home_type = $2, price = $3, bought_at = now() WHERE student_id = $4 AND town_key = $5 AND home_type = $6 RETURNING *',
      [town.key, type, town.mp, id, cur.town_key, cur.home_type])
    : await sql().query('INSERT INTO my_home (student_id, town_key, home_type, price) VALUES ($1, $2, $3, $4) ON CONFLICT (student_id) DO NOTHING RETURNING *',
      [id, town.key, type, town.mp]);
  if (!upd.length) {
    await sql().query('UPDATE students SET points = points + $1 WHERE id = $2', [net, id]);
    return { ok: false, error: 'busy' };
  }
  try { await logShopPurchase_(id, row, '🏠マイホーム ' + town.pref + town.city + 'の' + typeLabel_(type) + (cur ? '（引っ越し・前の家を' + sell + 'MPで売却）' : ''), net); } catch (e) { }
  return { ok: true, home: homeOut_(upd[0]), sold: cur ? sell : 0, paid: town.mp, newTotalPoints: Number(up[0].points) || 0 };
}

async function handleMyhomeDecor(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!openFor_(id)) return { ok: false, error: 'closed' };
  await ensureTable_();
  const list = Array.isArray(body.decor) ? body.decor.map(String).filter((k) => DECOR_RE_.test(k)) : [];
  const uniq = Array.from(new Set(list)).slice(0, MYHOME_DECOR_MAX_);
  const r = await sql().query('UPDATE my_home SET decor = $1::jsonb WHERE student_id = $2 RETURNING *', [JSON.stringify(uniq), id]);
  if (!r.length) return { ok: false, error: 'no_home' };
  return { ok: true, home: homeOut_(r[0]) };
}

// その町に住んでいる人(ニックネームと家の種類だけ。部屋の中は見せない)
async function handleMyhomeTown(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  await ensureTable_();
  const town = MYHOME_TOWN_BY_KEY[String(body.key || '')];
  if (!town) return { ok: false, error: 'bad_town' };
  const r = await sql().query('SELECT student_id, home_type FROM my_home WHERE town_key = $1 ORDER BY bought_at', [town.key]);
  return {
    ok: true, pref: town.pref, city: town.city,
    residents: r.map((x) => ({ name: x.student_id === '00001' ? '先生' : nicknameForId(x.student_id), type: x.home_type, me: x.student_id === id })),
  };
}

module.exports = { handleMyhomeStatus, handleMyhomeBuy, handleMyhomeDecor, handleMyhomeTown };
