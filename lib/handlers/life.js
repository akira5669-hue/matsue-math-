// 🌱人生チャレンジ(2027-03-01〜2028-02-29、2027-01-01 先生の指示)。1年で人生の一生(0歳〜88歳)を12か月で体験する。
// ・全員参加(申しこみなし)。年は日付で自動に進む(3月:0〜5歳 … 2月:61〜88歳)。
// ・毎月1つイベントがあり、その月のうちならいつでもできる。試験(自分の学年の問題10問、問題はクライアントで作る)と、
//   MPを使う「えらぶ」で結果が決まる。高校受験はレベルも入る。しなかった月は、月が変わると いちばん安い道(MPなし・0点)になる(ごほうびなし)。
// ・学力ポイント(受験・就職・昇進)と、しあわせポイント(結婚・家・家族・健康)。最後に人生の結果で称号とMP。
// ・ごほうびのMPは毎月のイベントで少しずつ(1日の上限とは別)。先生(00001)は月を選んでテストできる。
const { sql } = require('../db');
const { findStudent } = require('../students');
const { dateKeyTokyo } = require('../util');
const { logShopPurchase_ } = require('./shop');

const LIFE_START_ = '2027-03-01';
const LIFE_END_ = '2028-02-29';
const MONTHS_ = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2];
const AGES_ = [[0, 5], [6, 8], [9, 12], [13, 15], [16, 18], [19, 21], [22, 25], [26, 31], [32, 37], [38, 45], [46, 60], [61, 88]];

// g=学力 h=しあわせ。test=10問の試験あり。
const EVENTS_ = [
  { title: '👶 習い事', desc: '小さいころの習い事をえらぼう。あとの受験やしあわせに少し関係するよ。', test: false, choices: [
    { id: 'none', label: 'なし（家で元気に遊ぶ）', mp: 0, g: 0, h: 1 },
    { id: 'taiso', label: '体操教室', mp: 100, g: 0, h: 2 },
    { id: 'eikaiwa', label: '英会話', mp: 200, g: 1, h: 1 },
    { id: 'youji', label: '幼児教室', mp: 300, g: 2, h: 0 }] },
  { title: '🎒 小学校入学', desc: '小学校に入学！ 小学校のテスト（10問）を受けよう。正解が多いほど学力が上がるよ。', test: true, choices: [
    { id: 'none', label: '塾には行かない', mp: 0, g: 0, h: 0 },
    { id: 'juku', label: '塾に通う', mp: 300, g: 2, h: 0 }] },
  { title: '🏫 中学入学', desc: '公立の中学に行くか、中学受験をするか。中学受験は試験の点と学力で合否が決まるよ（合格すると学力がさらにアップ）。', test: true, choices: [
    { id: 'public', label: '公立の中学へ（受験しない）', mp: 0, g: 0, h: 0 },
    { id: 'juken', label: '中学受験をする（塾代）', mp: 500, g: 2, h: 0 }] },
  { title: '✏️ 高校受験', desc: '高校受験！ 試験の点＋学力＋レベル（Lv100ごとに+1、最大+10）で、合格する高校が決まるよ。', test: true, choices: [
    { id: 'none', label: '塾には行かない', mp: 0, g: 0, h: 0 },
    { id: 'juku', label: '受験の塾に通う', mp: 500, g: 3, h: 0 }] },
  { title: '📚 大学受験', desc: '大学受験！ 試験の点＋学力で、合格する大学が決まるよ。', test: true, choices: [
    { id: 'none', label: '予備校には行かない', mp: 0, g: 0, h: 0 },
    { id: 'yobiko', label: '予備校に通う', mp: 1000, g: 4, h: 0 }] },
  { title: '🎓 大学生活と就職活動', desc: '大学生活をどうすごす？ 就職活動の試験（10問）もあるよ。', test: true, choices: [
    { id: 'none', label: 'サークルとアルバイト', mp: 0, g: 0, h: 1 },
    { id: 'shikaku', label: '資格の勉強', mp: 500, g: 2, h: 0 },
    { id: 'ryugaku', label: '海外に留学', mp: 2000, g: 5, h: 2 }] },
  { title: '💼 就職', desc: 'いよいよ社会人！ これまでの学力で、つける仕事が決まるよ。学力がとても高いと「なりたい職業」になれる！', test: false, choices: [
    { id: 'go', label: '就職する', mp: 0, g: 0, h: 0 }] },
  { title: '💒 結婚', desc: '結婚する？ 結婚式はどうする？', test: false, choices: [
    { id: 'none', label: '結婚しない（ひとりの人生を楽しむ）', mp: 0, g: 0, h: 1 },
    { id: 'jimi', label: '結婚する（小さな結婚式）', mp: 500, g: 0, h: 3 },
    { id: 'goka', label: '結婚する（豪華な結婚式）', mp: 3000, g: 0, h: 6 }] },
  { title: '🏠 マイホームと子供', desc: '住む家をえらぼう。結婚していると、子供が生まれるよ（広い家だと2人）。', test: false, choices: [
    { id: 'rent', label: '賃貸のまま', mp: 0, g: 0, h: 0 },
    { id: 'mansion', label: 'マンションを買う', mp: 3000, g: 0, h: 3 },
    { id: 'house', label: '一戸建てを買う', mp: 6000, g: 0, h: 5 },
    { id: 'gotei', label: '豪邸を買う', mp: 10000, g: 0, h: 8 }] },
  { title: '🧒 子供の成長', desc: '子供が大きくなってきた。教育にお金をかける？（子供がいないときは、自分の趣味や旅行に使うお金）', test: false, choices: [
    { id: 'none', label: 'かけない', mp: 0, g: 0, h: 0 },
    { id: 'some', label: '少しかける', mp: 1000, g: 0, h: 3 },
    { id: 'lots', label: 'たくさんかける', mp: 3000, g: 0, h: 6 }] },
  { title: '👔 昇進と定年', desc: '仕事の集大成！ 試験の点＋学力で、どこまで出世できるかが決まるよ。退職金ももらえる。', test: true, choices: [
    { id: 'go', label: '最後までがんばる', mp: 0, g: 0, h: 0 }] },
  { title: '🌸 健康と寿命', desc: '老後の健康にお金をかけると、長生きできるよ。最後に、人生の結果が出る！', test: false, choices: [
    { id: 'none', label: 'とくに何もしない', mp: 0, g: 0, h: 0 },
    { id: 'dock', label: '毎年、人間ドックに行く', mp: 500, g: 0, h: 1 },
    { id: 'gym', label: 'ジムに通って体をきたえる', mp: 1000, g: 0, h: 2 }] },
];

function today_() { return dateKeyTokyo(new Date()); }
// 今が何番目の月か(0=3月 … 11=2月)。始まる前は-1、終わったあとは12。
function realIdx_(d) {
  if (d < LIFE_START_) return -1;
  if (d > LIFE_END_) return 12;
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  return (y - 2027) * 12 + m - 3;
}
function isOpen_(id) { return id === '00001' || today_() >= LIFE_START_; }

async function ensureTable_() {
  await sql().query(`CREATE TABLE IF NOT EXISTS life_progress (
    student_id TEXT PRIMARY KEY, data JSONB NOT NULL DEFAULT '{}'::jsonb, seq INTEGER NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ DEFAULT now())`, []);
}
async function get_(id) {
  await sql().query('INSERT INTO life_progress (student_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
  return (await sql().query('SELECT * FROM life_progress WHERE student_id = $1', [id]))[0];
}
function curIdx_(id, data) {
  if (id === '00001' && Number.isInteger(data.testIdx)) return data.testIdx;
  const r = realIdx_(today_());
  if (id === '00001' && r < 0) return 0;
  return r;
}

// これまでの結果から今の状態を計算する
function state_(ev) {
  const s = { g: 0, h: 0, school: '', high: '', univ: '', jobTier: 0, job: '', married: false, kids: 0, house: '', role: '', life: 0, title: '', score: 0 };
  ev.forEach((e) => { if (!e) return; s.g += e.dg || 0; s.h += e.dh || 0; Object.assign(s, e.set || {}); });
  return s;
}
const scoreG_ = (score) => Math.floor((Number(score) || 0) / 2);

// i番目のイベントの結果を決める。choice=えらんだもの, score=試験の正解数(0〜10)
function resolve_(i, choice, score, st, row) {
  const ch = EVENTS_[i].choices.find((c) => c.id === choice) || EVENTS_[i].choices[0];
  let dg = ch.g, dh = ch.h, reward = 0, text = '', set = {};
  const test = EVENTS_[i].test ? Math.max(0, Math.min(10, Math.floor(Number(score) || 0))) : null;
  if (test !== null) dg += scoreG_(test);
  const g = st.g + dg; // この月の分も入れた学力
  if (i === 0) { reward = 5; text = ch.id === 'none' ? '家で元気に遊んですごした' : ch.label + 'に通った'; }
  else if (i === 1) { reward = 10; text = '小学校のテスト ' + test + '/10点' + (ch.id === 'juku' ? '（塾に通った）' : ''); }
  else if (i === 2) {
    if (ch.id === 'juken') {
      if (test + g >= 12) { dg += 3; reward = 30; set.school = '私立中学'; text = '中学受験に合格！ 私立中学へ（' + test + '/10点）'; }
      else { reward = 10; set.school = '公立中学'; text = '中学受験は不合格…公立中学へ（' + test + '/10点）'; }
    } else { reward = 10; set.school = '公立中学'; text = '公立中学に入学（テスト ' + test + '/10点）'; }
  } else if (i === 3) {
    const lv = Math.min(10, Math.floor((Number(row && row.level) || 0) / 100));
    const total = test + g + lv;
    const t = total >= 35 ? ['トップ校', 50, 3] : total >= 27 ? ['上位校', 35, 2] : total >= 18 ? ['中堅校', 20, 1] : ['一般校', 10, 0];
    dg += t[2]; reward = t[1]; set.high = t[0];
    text = t[0] + 'に合格！（試験 ' + test + '/10点・学力 ' + g + '・レベル +' + lv + ' ＝ ' + total + '点）';
  } else if (i === 4) {
    const total = test + g;
    const t = total >= 40 ? ['難関大学', 50, 3] : total >= 30 ? ['有名大学', 35, 2] : total >= 20 ? ['中堅大学', 20, 1] : ['専門学校', 10, 0];
    dg += t[2]; reward = t[1]; set.univ = t[0];
    text = t[0] + 'に合格！（試験 ' + test + '/10点・学力 ' + g + ' ＝ ' + total + '点）';
  } else if (i === 5) {
    const total = test + g;
    reward = total >= 30 ? 30 : total >= 20 ? 20 : 10;
    text = ch.label + '（就職試験 ' + test + '/10点）';
  } else if (i === 6) {
    const want = String((row && row.desired_profession) || '').trim();
    const t = g >= 44 ? [4, want || '大企業の社長候補', 100] : g >= 30 ? [3, '大企業の社員', 70] : g >= 16 ? [2, '中堅企業の社員', 40] : [1, '地元の会社の社員', 20];
    set.jobTier = t[0]; set.job = t[1]; reward = t[2];
    text = (t[0] === 4 && want ? 'ゆめがかなって「' + want + '」になった！' : t[1] + 'になった！') + '（学力 ' + g + '・初任給 ' + t[2] + 'MP）';
  } else if (i === 7) {
    set.married = ch.id !== 'none'; reward = ch.id === 'goka' ? 30 : ch.id === 'jimi' ? 20 : 10;
    text = ch.id === 'none' ? 'ひとりの人生を楽しむことにした' : ch.label.replace('結婚する（', '').replace('）', '') + 'をあげて結婚した！';
  } else if (i === 8) {
    set.house = { rent: '賃貸', mansion: 'マンション', house: '一戸建て', gotei: '豪邸' }[ch.id];
    reward = { rent: 10, mansion: 15, house: 20, gotei: 30 }[ch.id];
    const kids = st.married ? ((ch.id === 'house' || ch.id === 'gotei') ? 2 : 1) : 0;
    set.kids = kids; dh += kids * 3;
    text = (ch.id === 'rent' ? '賃貸のまま住みつづけた' : set.house + 'を買った！') + (kids ? '　子供が' + kids + '人生まれた！' : '');
  } else if (i === 9) {
    reward = ch.id === 'lots' ? 30 : ch.id === 'some' ? 20 : 10;
    text = st.kids ? (ch.id === 'none' ? '子供はのびのび育った' : '子供の教育に' + (ch.id === 'lots' ? 'たくさん' : '少し') + 'お金をかけた') : (ch.id === 'none' ? 'こつこつ貯金した' : '趣味や旅行を' + (ch.id === 'lots' ? 'たっぷり' : '少し') + '楽しんだ');
  } else if (i === 10) {
    const total = test + g + st.jobTier * 3;
    const r = total >= 60 ? [4, 100] : total >= 50 ? [3, 80] : total >= 40 ? [2, 60] : total >= 30 ? [1, 40] : [0, 20];
    const role = st.jobTier === 4 && st.job.indexOf('社長候補') === -1
      ? st.job + (['として活躍', 'として大活躍', 'のベテラン', 'の第一人者', 'の伝説'][r[0]])
      : ['一般社員', '係長', '課長', '部長', '社長'][r[0]];
    set.role = role; reward = r[1];
    text = role + 'で定年！ 退職金 ' + r[1] + 'MP（試験 ' + test + '/10点）';
  } else if (i === 11) {
    const life = 80 + ({ none: 0, dock: 4, gym: 8 })[ch.id];
    const sc = g + (st.h + dh) + st.jobTier * 5 + (life - 80);
    const t = sc >= 90 ? ['伝説の人生', 200] : sc >= 75 ? ['大成功の人生', 150] : sc >= 60 ? ['しあわせいっぱいの人生', 100] : sc >= 45 ? ['充実した人生', 70] : ['マイペースな人生', 50];
    set.life = life; set.title = t[0]; set.score = sc; reward = t[1];
    text = life + '歳まで生きた！ 人生の結果は【' + t[0] + '】（' + sc + '点）';
  }
  return { choice: ch.id, mp: ch.mp, score: test, dg, dh, reward, text, set };
}

// 月が過ぎてもしていないイベントは、いちばん安い道(0点・ごほうびなし)にする
function fillMissed_(data, upto, row) {
  const ev = Array.isArray(data.ev) ? data.ev.slice() : [];
  let changed = false;
  for (let i = 0; i < Math.min(upto, 12); i++) {
    if (ev[i]) continue;
    const r = resolve_(i, EVENTS_[i].choices[0].id, 0, state_(ev), row);
    r.reward = 0; r.mp = 0; r.auto = true; r.text += '（この月はイベントをしなかった）';
    ev[i] = r; changed = true;
  }
  return { ev, changed };
}

function ageNow_(idx, ev) {
  if (idx >= 12 || (idx === 11 && ev[11])) { const s = state_(ev); return s.life || 88; }
  if (idx < 0) return 0;
  const [a, b] = AGES_[idx];
  const d = today_(), day = Number(d.slice(8, 10));
  const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7));
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Math.min(b, a + Math.floor((day - 1) * (b - a + 1) / dim));
}

async function load_(id, row) {
  await ensureTable_();
  const p = await get_(id);
  const data = p.data || {};
  const idx = curIdx_(id, data);
  const f = fillMissed_(data, idx, row);
  if (f.changed) {
    await sql().query('UPDATE life_progress SET data = jsonb_set(data, \'{ev}\', $2::jsonb), seq = seq + 1, updated_at = now() WHERE student_id = $1 AND seq = $3', [id, JSON.stringify(f.ev), p.seq]);
    return load_(id, row);
  }
  return { p, data, idx, ev: f.ev };
}

function view_(id, row, L) {
  const st = state_(L.ev);
  return {
    open: isOpen_(id), start: LIFE_START_, idx: L.idx, months: MONTHS_, ages: AGES_, age: ageNow_(L.idx, L.ev),
    events: EVENTS_.map((e) => ({ title: e.title, desc: e.desc, test: e.test, choices: e.choices })),
    ev: L.ev, state: st, points: Number(row.points) || 0, level: Number(row.level) || 0,
    testIdx: id === '00001' && Number.isInteger(L.data.testIdx) ? L.data.testIdx : null,
  };
}

async function handleLifeStatus(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  const row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  if (!isOpen_(id)) return { ok: true, open: false, start: LIFE_START_ };
  const L = await load_(id, row);
  return Object.assign({ ok: true }, view_(id, row, L));
}

// その月のイベントをする { id, idx, choice, score }
async function handleLifeEvent(body) {
  const id = String(body.id || '').trim();
  if (!id) return { ok: false, error: 'missing_id' };
  if (!isOpen_(id)) return { ok: false, error: 'closed' };
  let row = await findStudent(id);
  if (!row) return { ok: false, error: 'not_found' };
  const L = await load_(id, row);
  const i = Number(body.idx);
  if (i !== L.idx || i < 0 || i > 11) return { ok: false, error: 'wrong_month' };
  if (L.ev[i]) return { ok: false, error: 'already_done' };
  const ch = EVENTS_[i].choices.find((c) => c.id === String(body.choice || ''));
  if (!ch) return { ok: false, error: 'bad_choice' };
  const r = resolve_(i, ch.id, body.score, state_(L.ev), row);
  // 先にMPをはらう(足りなければやめる)。ごほうびも同時に入れる
  const up = await sql().query('UPDATE students SET points = points - $1 + $2 WHERE id = $3 AND points >= $1 RETURNING points', [r.mp, r.reward, id]);
  if (!up.length) return { ok: false, error: 'insufficient_points', need: r.mp };
  const ev = L.ev.slice(); ev[i] = r;
  const u = await sql().query('UPDATE life_progress SET data = jsonb_set(data, \'{ev}\', $2::jsonb), seq = seq + 1, updated_at = now() WHERE student_id = $1 AND seq = $3 RETURNING *', [id, JSON.stringify(ev), L.p.seq]);
  if (!u.length) { await sql().query('UPDATE students SET points = points + $1 - $2 WHERE id = $3', [r.mp, r.reward, id]); return { ok: false, error: 'busy' }; }
  if (r.mp > 0) { try { await logShopPurchase_(id, row, '🌱人生チャレンジ ' + ch.label, r.mp); } catch (e) { } }
  row = await findStudent(id);
  return Object.assign({ ok: true, result: r }, view_(id, row, { p: u[0], data: u[0].data, idx: L.idx, ev }));
}

// 先生(00001)のテスト用 { id:'00001', idx: 0〜12 } で月をえらぶ / { reset: true } で最初から
async function handleLifeAdmin(body) {
  const id = String(body.id || '').trim();
  if (id !== '00001') return { ok: false, error: 'forbidden' };
  await ensureTable_();
  await get_(id);
  if (body.reset) await sql().query("UPDATE life_progress SET data = '{}'::jsonb, seq = seq + 1 WHERE student_id = $1", [id]);
  if (body.idx !== undefined && body.idx !== null) {
    const n = Math.max(0, Math.min(12, Math.floor(Number(body.idx)) || 0));
    await sql().query("UPDATE life_progress SET data = jsonb_set(data, '{testIdx}', to_jsonb($2::int)), seq = seq + 1 WHERE student_id = $1", [id, n]);
  }
  return handleLifeStatus({ id });
}

module.exports = { handleLifeStatus, handleLifeEvent, handleLifeAdmin, EVENTS_, resolve_, state_ };
