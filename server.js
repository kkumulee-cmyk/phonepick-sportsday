'use strict';
/**
 * 폰픽 운동회 — 실시간 서버
 * 화면 3종: 메인 스크린(display) · 플레이어 폰(play) · 관리자 콘솔(admin)
 */
const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
// Render는 RENDER_EXTERNAL_URL(https://xxx.onrender.com), Railway는 RAILWAY_PUBLIC_DOMAIN(xxx.up.railway.app)을 자동으로 넣어 줍니다
const RAILWAY_URL = process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN.replace(/^https?:\/\//, '')}` : '';
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || RAILWAY_URL || '').replace(/\/$/, '');
const ON_CLOUD = !!(process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID);
// QR을 못 찍는 사람용 짧은 주소(외부 단축 서비스 → /go). 클라우드(Render·Railway)에서만 기본값, 관리자 콘솔에서 변경 가능
const cleanLink = (x) => String(x || '').trim().replace(/^https?:\/\//, '').replace(/\/$/, '').slice(0, 100);
const SHORT_LINK = cleanLink(process.env.SHORT_LINK !== undefined ? process.env.SHORT_LINK : ON_CLOUD ? '숏.한국/폰픽_운동회' : '');
const HARD_MAX_PLAYERS = Number(process.env.HARD_MAX_PLAYERS) || 300;
const TICK_MS = 100;

const TEAM_PRESETS = [
  { name: '블루 돌핀', color: '#3b82f6' },
  { name: '레드 타이거', color: '#ef4444' },
  { name: '그린 이글', color: '#22c55e' },
  { name: '옐로 치타', color: '#eab308' },
  { name: '퍼플 울프', color: '#a855f7' },
  { name: '오렌지 폭스', color: '#f97316' },
];

const EVENTS = {
  run:   { name: '100m 달리기', icon: '🏃', duration: 40, desc: '폰을 손에 쥐고 제자리에서 힘차게 달리세요!', goal: 100, unit: 'm' },
  shout: { name: '함성 대결',   icon: '📣', duration: 10, desc: '폰 마이크에 대고 있는 힘껏 소리 지르세요!', unit: '점' },
  tap:   { name: '박 터뜨리기', icon: '👆', duration: 20, desc: '화면의 버튼을 최대한 빠르게 연타하세요!', unit: '회' },
  tug:   { name: '줄다리기',   icon: '🪢', duration: 30, desc: '팀원과 함께 폰을 몸 쪽으로 힘껏 당기세요!', unit: '회' },
  ox:    { name: 'OX 퀴즈',    icon: '⭕', duration: 10, desc: '문제를 보고 폰에서 O 또는 X를 고르세요!', unit: '문제' },
  balloon: { name: '풍선 불기', icon: '🎈', duration: 30, desc: '폰 마이크에 "후~" 바람을 불어 풍선을 터뜨리세요!', unit: '개' },
};
const OX_REVEAL_SEC = 5;      // 정답 공개 시간
// 기본 OX 문제 (관리자 콘솔에서 회사 맞춤 문제로 바꿀 수 있음)
const DEFAULT_QUIZ = `O 바나나는 식물학적으로 베리(장과)류에 속한다 // 바나나는 장과, 딸기는 오히려 장과가 아니에요
X 금붕어의 기억력은 3초밖에 되지 않는다 // 실제로는 몇 달 전 일도 기억해요
O 문어의 심장은 3개다
X 번개는 같은 곳에 두 번 치지 않는다 // 높은 건물은 1년에도 여러 번 맞아요
O 꿀은 상온에서 아주 오래 두어도 잘 상하지 않는다
X 만리장성은 우주에서 맨눈으로 보인다 // 폭이 좁아서 맨눈으로는 보기 어려워요
O 펭귄에게도 무릎이 있다 // 깃털 속에 숨어 있어요
X 혀는 부위마다 느끼는 맛이 정해져 있다 // 혀 전체가 모든 맛을 느껴요
O 해마는 수컷이 새끼를 낳는다
X 박쥐는 앞을 전혀 보지 못한다 // 대부분 눈으로도 잘 봐요
O 북극곰의 피부는 검은색이다 // 털은 투명하고 피부는 검어요
X 낙타의 혹에는 물이 저장되어 있다 // 혹에는 지방이 들어 있어요
O 토마토는 식물학적으로 과일(열매)이다
X 사람은 뇌의 10%만 사용한다 // 뇌의 거의 모든 영역을 써요
O 코알라는 하루에 18시간 넘게 잔다 // 하루 18~22시간을 자요
X 타조는 위험하면 머리를 모래에 파묻는다 // 널리 퍼진 속설이에요
O 달에서는 낮에도 하늘이 검게 보인다 // 빛을 흩뜨릴 대기가 없어요
X 카멜레온은 주변 배경에 맞추려고 몸 색을 바꾼다 // 주로 기분·체온·의사소통 때문이에요
O 기린의 목뼈 개수는 사람과 같은 7개다 // 하나하나가 아주 길어요
X 투우장의 소는 빨간색을 보고 흥분한다 // 소는 빨강을 잘 구분하지 못하고 천의 움직임에 반응해요
O 해파리는 뇌가 없다 // 신경망으로 움직여요
X 태양에서 가장 가까운 행성은 금성이다 // 수성이에요
O 태양계에서 가장 뜨거운 행성은 금성이다 // 두꺼운 대기가 열을 가둬서 수성보다 뜨거워요
O 소리는 공기보다 물속에서 더 빠르게 전달된다 // 약 4배 빨라요
X 손가락 관절을 꺾어 소리를 내면 관절염이 생긴다 // 연구에서 관련이 없다고 나왔어요
O 성인의 뼈는 약 206개다 // 아기는 300개 가까이 되고 자라면서 붙어요
X 지구 중심에서 가장 먼 산꼭대기는 에베레스트다 // 적도 근처 침보라소산 정상이 더 멀어요
O 고양이는 단맛을 거의 느끼지 못한다
O 상어의 뼈대는 연골로 되어 있다
O 꿀벌은 춤으로 꽃의 위치를 동료에게 알린다`;
function parseQuiz(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = raw.trim().match(/^([OoXx○×⭕❌])\s*[.):|\-]?\s*(.+)$/u);
    if (!m) continue;
    const [q, exp] = m[2].split('//').map((x) => x.trim());
    if (!q) continue;
    out.push({ a: /[Oo○⭕]/u.test(m[1]) ? 'O' : 'X', q: q.slice(0, 120), exp: (exp || '').slice(0, 120) });
    if (out.length >= 100) break;
  }
  return out;
}
const TUG_K = 0.01;            // 줄 이동 계수 (1인당 초당 1회 차이 → 약 10초에 승부)
const BALLOON_RATE = 30;       // 최대 세기로 불 때 초당 풍선 % (약 3.3초에 1개)
const PLACE_POINTS = [100, 70, 50, 30, 20, 10];

// ---------------------------------------------------------------------------
const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });

app.set('trust proxy', 1);
app.get('/healthz', (req, res) => res.json({ ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) }));
// ---- 간편 입장 ----
// /go : 인쇄용 고정 QR 주소. '대표 방'(가장 최근에 만든 방, 관리자가 바꿀 수 있음)으로 연결
// /1234 : 짧은 주소 + 방 코드 4자리로 바로 입장
let featuredCode = null;
function featuredRoom() {
  if (featuredCode && rooms.has(featuredCode)) return rooms.get(featuredCode);
  if (rooms.size === 1) return [...rooms.values()][0]; // 방이 하나뿐이면 그 방
  return null;
}
function setFeatured(code) {
  featuredCode = code;
  for (const r of rooms.values()) r.dirty = true; // 모든 관리자 화면에 연결 상태 갱신
}
app.get('/go', (req, res) => {
  const room = featuredRoom();
  res.set('Cache-Control', 'no-store');
  res.redirect(302, room ? `/play.html?room=${room.code}` : '/play.html?from=go');
});
app.get(/^\/(\d{4})\/?$/, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.redirect(302, `/play.html?room=${req.params[0]}`);
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.get('/api/qr', async (req, res) => {
  try {
    const text = String(req.query.text || '').slice(0, 500);
    const svg = await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
  } catch (e) {
    res.status(400).send('bad request');
  }
});

app.get('/api/rooms/:code/export.csv', (req, res) => {
  const room = rooms.get(req.params.code);
  if (!room || req.query.token !== room.adminToken) return res.status(403).send('forbidden');
  const rows = [['구분', '종목', '순위', '이름', '팀', '기록', '획득점수']];
  for (const h of room.history) {
    const ev = EVENTS[h.event].name;
    for (const t of h.teams) rows.push(['팀', ev, t.place, '', teamName(room, t.id), t.score, t.points]);
    h.players.forEach((p) => rows.push(['개인', ev, p.place, p.name, teamName(room, p.team), p.label, '']));
  }
  rows.push([]);
  rows.push(['종합', '', '순위', '', '팀', '총점', '']);
  activeTeams(room)
    .map((t) => ({ name: t.name, pts: t.points + t.bonus }))
    .sort((a, b) => b.pts - a.pts)
    .forEach((t, i) => rows.push(['종합', '', i + 1, '', t.name, t.pts, '']));
  const csv = '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  res.set('Content-Disposition', `attachment; filename="sportsday-${room.code}.csv"`);
  res.type('text/csv; charset=utf-8').send(csv);
});
const csvCell = (v) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// ---------------------------------------------------------------------------
// 방 상태
const rooms = new Map();
const rid = (n = 8) => crypto.randomBytes(n).toString('base64url');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round1 = (v) => Math.round(v * 10) / 10;

function lanUrl() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) return `http://${i.address}:${PORT}`;
    }
  }
  return '';
}
const LAN_URL = lanUrl();

function makeCode() {
  let c;
  do c = String(1000 + Math.floor(Math.random() * 9000));
  while (rooms.has(c));
  return c;
}

function createRoom(pin) {
  const room = {
    code: makeCode(),
    adminToken: rid(16),
    pin: String(pin || '').slice(0, 12),
    touched: Date.now(),
    settings: { maxPlayers: 50, teamCount: 4, locked: false, publicUrl: PUBLIC_URL, shortLink: SHORT_LINK, bigQr: false, sound: { bgm: true, sfx: true, bgmVol: 0.5, sfxVol: 0.8 } },
    teams: TEAM_PRESETS.map((t, i) => ({ id: i, name: t.name, color: t.color, points: 0, bonus: 0 })),
    players: new Map(),
    quiz: { text: DEFAULT_QUIZ, questions: parseQuiz(DEFAULT_QUIZ), used: new Set() }, // used: 이 방에서 이미 낸 문제
    screen: 'lobby', // lobby | countdown | playing | result | standings | podium
    current: null,
    lastResult: null,
    history: [],
    announcement: '',
    dirty: true,
  };
  rooms.set(room.code, room);
  return room;
}

const activeTeams = (room) => room.teams.slice(0, room.settings.teamCount);
const teamName = (room, id) => (room.teams[id] ? room.teams[id].name : '-');

function teamCounts(room) {
  const c = new Array(room.settings.teamCount).fill(0);
  for (const p of room.players.values()) if (p.team < c.length) c[p.team]++;
  return c;
}
function smallestTeam(room) {
  const c = teamCounts(room);
  const min = Math.min(...c);
  const cands = c.map((v, i) => (v === min ? i : -1)).filter((i) => i >= 0);
  return cands[Math.floor(Math.random() * cands.length)];
}

function freshLive() {
  return { dist: 0, finishMs: 0, energy: 0, level: 0, levelAt: 0, taps: 0, pulls: 0, balloon: 0, pops: 0, correct: 0, timeSum: 0, out: false, bucket: 0, bucketAt: Date.now(), acc: 0 };
}

function publicState(room) {
  const counts = teamCounts(room);
  return {
    code: room.code,
    screen: room.screen,
    settings: room.settings,
    lanUrl: LAN_URL,
    featured: featuredRoom() === room,
    featuredCode: featuredRoom() ? featuredRoom().code : null,
    teams: activeTeams(room).map((t) => ({
      id: t.id, name: t.name, color: t.color, points: t.points + t.bonus, bonus: t.bonus, count: counts[t.id],
    })),
    players: [...room.players.values()].map((p) => ({
      id: p.id, name: p.name, team: p.team, connected: p.bot || p.connected, bot: p.bot, avatar: p.avatar, total: p.total, rejoins: p.rejoins || 0,
    })),
    current: room.current && {
      event: room.current.event,
      startAt: room.current.startAt,
      endAt: room.current.endAt,
      duration: room.current.duration,
      goal: room.current.goal,
    },
    lastResult: room.lastResult,
    history: room.history.map((h) => ({ event: h.event, teams: h.teams })),
    announcement: room.announcement,
    events: EVENTS,
    quiz: { text: room.quiz.text, count: room.quiz.questions.length, unused: room.quiz.questions.filter((x) => !room.quiz.used.has(x.q)).length },
    serverNow: Date.now(),
  };
}

function playerBaseState(room) {
  const counts = teamCounts(room);
  return {
    code: room.code,
    screen: room.screen,
    teams: activeTeams(room).map((t) => ({ id: t.id, name: t.name, color: t.color, points: t.points + t.bonus, count: counts[t.id] })),
    current: room.current && {
      event: room.current.event, startAt: room.current.startAt, endAt: room.current.endAt, goal: room.current.goal,
    },
    lastResult: room.lastResult && { event: room.lastResult.event, teams: room.lastResult.teams },
    announcement: room.announcement,
    events: EVENTS,
    serverNow: Date.now(),
  };
}

function playerValue(p, ev) {
  if (ev === 'run') return p.live.dist;
  if (ev === 'shout') return round1(p.live.energy * 10);
  if (ev === 'tug') return p.live.pulls;
  if (ev === 'ox') return p.live.correct;
  if (ev === 'balloon') return round1(p.live.pops + p.live.balloon / 100);
  return p.live.taps;
}

function meState(room, p) {
  const cur = room.current;
  let live = null;
  if (cur && room.screen === 'playing' && cur.participants.has(p.id)) {
    live = { value: playerValue(p, cur.event), finished: !!p.live.finishMs };
    if (cur.event === 'tug') {
      const m = matchOf(cur, p.team);
      if (m) {
        const mine = m.a === p.team;
        // pos < 0 이면 A팀 쪽으로 끌려감. 내 관점: +1 = 우리 승리
        live.tug = { pos: round1((mine ? -m.pos : m.pos) * 100) / 100, opp: mine ? m.b : m.a, won: m.winner === null ? null : m.winner === p.team };
      }
    }
  }
  if (cur && cur.event === 'ox' && room.screen === 'playing') {
    live = live || { value: p.live.correct };
    live.quiz = oxPlayerView(cur, p);
  }
  const spectating = !!(cur && cur.event === 'tug' && !matchOf(cur, p.team));
  return { id: p.id, name: p.name, team: p.team, avatar: p.avatar, total: p.total, live, spectating, lastEvent: p.lastEvent, serverNow: Date.now() };
}
function sendMe(room, p) {
  if (p.socketId) io.to(p.socketId).emit('me', meState(room, p));
}

function emitState(room) {
  room.dirty = false;
  io.to(`${room.code}:view`).emit('state', publicState(room));
  io.to(`${room.code}:players`).emit('pstate', playerBaseState(room));
}

// ---------------------------------------------------------------------------
// 경기 로직
const matchOf = (cur, team) => (cur.matches || []).find((m) => m.a === team || m.b === team);

function buildMatches(room, a) {
  const tc = room.settings.teamCount;
  if (a && a.allPairs && tc % 2 === 0) {
    const out = [];
    for (let i = 0; i < tc; i += 2) out.push([i, i + 1]);
    return out;
  }
  const x = Number(a && a.teamA), y = Number(a && a.teamB);
  if (Number.isInteger(x) && Number.isInteger(y) && x !== y && x >= 0 && y >= 0 && x < tc && y < tc) return [[x, y]];
  return [[0, 1]];
}

// ---- OX 퀴즈: 시작 시각 기준으로 문제/정답공개 단계를 계산 ----
function oxPhase(cur, now = Date.now()) {
  const qz = cur.quiz, per = (qz.qSec + OX_REVEAL_SEC) * 1000;
  const el = Math.max(0, now - cur.startAt);
  const k = Math.min(qz.list.length - 1, Math.floor(el / per));
  const qStart = cur.startAt + k * per;
  const phase = now - qStart < qz.qSec * 1000 ? 'q' : 'reveal';
  return { k, phase, qStart, phaseEnd: phase === 'q' ? qStart + qz.qSec * 1000 : qStart + per };
}
function oxGrade(room, k) {
  const cur = room.current, qz = cur.quiz, item = qz.list[k];
  const ans = qz.answers[k] || new Map();
  const alive = [...cur.participants].map((id) => room.players.get(id)).filter((p) => p && !p.live.out);
  const right = alive.filter((p) => ans.get(p.id) && ans.get(p.id).a === item.a);
  for (const p of right) { p.live.correct++; p.live.timeSum += ans.get(p.id).at; }
  // 서바이벌: 오답·무응답은 탈락. 단, 생존자 전원이 틀리면 모두 살려 줌 (패자부활)
  if (qz.survival && right.length) for (const p of alive) if (!right.includes(p)) p.live.out = true;
  let O = 0, X = 0;
  for (const v of ans.values()) v.a === 'O' ? O++ : X++;
  qz.stats[k] = { O, X, correct: right.length, alive: qz.survival && right.length ? right.length : alive.length, revived: qz.survival && !right.length && alive.length > 0 };
  qz.graded = k;
}
function oxTick(room) {
  const cur = room.current, ph = oxPhase(cur);
  while (cur.quiz.graded < ph.k - 1) oxGrade(room, cur.quiz.graded + 1); // 놓친 채점 보정
  if (ph.phase === 'reveal' && cur.quiz.graded < ph.k) oxGrade(room, ph.k);
  const key = `${ph.k}|${ph.phase}`;
  if (key !== cur.quiz.lastKey) { // 단계가 바뀌면 폰에 즉시 알림
    cur.quiz.lastKey = key;
    for (const p of room.players.values()) sendMe(room, p);
  }
}
function oxPublicView(cur) {
  const qz = cur.quiz, ph = oxPhase(cur), item = qz.list[ph.k];
  const ans = qz.answers[ph.k];
  return {
    idx: ph.k, n: qz.list.length, phase: ph.phase, phaseEnd: ph.phaseEnd, q: item.q, survival: qz.survival,
    answered: ans ? ans.size : 0,
    reveal: ph.phase === 'reveal' && qz.stats[ph.k] ? { a: item.a, exp: item.exp, ...qz.stats[ph.k] } : null,
  };
}
function oxPlayerView(cur, p) {
  const qz = cur.quiz, ph = oxPhase(cur), item = qz.list[ph.k];
  const mine = qz.answers[ph.k] && qz.answers[ph.k].get(p.id);
  const v = { idx: ph.k, n: qz.list.length, phase: ph.phase, phaseEnd: ph.phaseEnd, q: item.q, my: mine ? mine.a : null, out: !!p.live.out, survival: qz.survival };
  if (ph.phase === 'reveal' && qz.graded >= ph.k) { v.ans = item.a; v.exp = item.exp; v.right = !!mine && mine.a === item.a; }
  return v;
}

function tugTick(room) {
  const cur = room.current;
  const counts = {};
  for (const id of cur.participants) { const p = room.players.get(id); if (p) counts[p.team] = (counts[p.team] || 0) + 1; }
  for (const m of cur.matches) {
    const ia = (cur.tickPull[m.a] || 0) / Math.max(1, counts[m.a] || 0) * (1000 / TICK_MS);
    const ib = (cur.tickPull[m.b] || 0) / Math.max(1, counts[m.b] || 0) * (1000 / TICK_MS);
    m.rateA = m.rateA * 0.85 + ia * 0.15; // 1인당 초당 당김 횟수 (부드럽게)
    m.rateB = m.rateB * 0.85 + ib * 0.15;
    if (m.winner !== null) continue;
    m.pos = clamp(m.pos + (m.rateB - m.rateA) * TUG_K, -1, 1);
    if (m.pos <= -1) m.winner = m.a;
    else if (m.pos >= 1) m.winner = m.b;
  }
  cur.tickPull = {};
}

function teamStats(room, teamId) {
  const cur = room.current;
  let sum = 0, n = 0, lvl = 0, finishSum = 0;
  const now = Date.now();
  for (const id of cur.participants) {
    const p = room.players.get(id);
    if (!p || p.team !== teamId) continue;
    n++;
    sum += playerValue(p, cur.event);
    if (cur.event === 'shout' && now - p.live.levelAt < 500) lvl += p.live.level;
    finishSum += p.live.finishMs ? p.live.finishMs : cur.duration * 1000 + 1;
  }
  return {
    n,
    score: n ? round1(sum / n) : 0,
    level: n ? round1(lvl / n * 100) / 100 : 0,
    avgFinish: n ? finishSum / n : Infinity,
  };
}

function takeTokens(p, n, rate, cap) {
  const now = Date.now();
  p.live.bucket = Math.min(cap, p.live.bucket + ((now - p.live.bucketAt) / 1000) * rate);
  p.live.bucketAt = now;
  const k = Math.max(0, Math.min(n, Math.floor(p.live.bucket)));
  p.live.bucket -= k;
  return k;
}

function applyInput(room, p, msg) {
  const cur = room.current;
  if (!msg || msg.t !== cur.event) return;
  const now = Date.now();
  if (cur.event === 'run') {
    if (p.live.finishMs) return;
    const n = takeTokens(p, clamp(Math.floor(Number(msg.n) || 0), 0, 20), 8, 8); // 초당 최대 8걸음
    p.live.dist = Math.min(cur.goal, p.live.dist + n);
    if (p.live.dist >= cur.goal) p.live.finishMs = now - cur.startAt;
  } else if (cur.event === 'shout') {
    const level = clamp(Number(msg.l) || 0, 0, 1);
    const dt = p.live.levelAt ? Math.min(0.3, (now - p.live.levelAt) / 1000) : 0.1;
    p.live.energy += level * dt;
    p.live.level = level;
    p.live.levelAt = now;
  } else if (cur.event === 'tap') {
    p.live.taps += takeTokens(p, clamp(Math.floor(Number(msg.n) || 0), 0, 40), 16, 16); // 초당 최대 16회
  } else if (cur.event === 'tug') {
    const m = matchOf(cur, p.team);
    if (!m || m.winner !== null) return;
    const n = takeTokens(p, clamp(Math.floor(Number(msg.n) || 0), 0, 20), 6, 6); // 초당 최대 6회
    p.live.pulls += n;
    cur.tickPull[p.team] = (cur.tickPull[p.team] || 0) + n;
  } else if (cur.event === 'ox') {
    if (p.live.out) return;
    const ph = oxPhase(cur, now);
    if (ph.phase !== 'q' || Number(msg.i) !== ph.k) return;
    const a = msg.a === 'O' ? 'O' : msg.a === 'X' ? 'X' : null;
    if (!a) return;
    (cur.quiz.answers[ph.k] = cur.quiz.answers[ph.k] || new Map()).set(p.id, { a, at: now - ph.qStart });
  } else if (cur.event === 'balloon') {
    const level = clamp(Number(msg.l) || 0, 0, 1);
    const dt = p.live.levelAt ? Math.min(0.3, (now - p.live.levelAt) / 1000) : 0.1;
    p.live.levelAt = now;
    p.live.balloon += level * dt * BALLOON_RATE;
    while (p.live.balloon >= 100) { p.live.balloon -= 100; p.live.pops++; }
  }
}

function startEvent(room, event, duration, opts) {
  if (!EVENTS[event]) return;
  const now = Date.now();
  const startAt = now + 5000; // 2초 타이틀 + 3·2·1
  let dur = clamp(Number(duration) || EVENTS[event].duration, 5, 180);
  let quiz = null;
  if (event === 'ox') {
    let list = room.quiz.questions.slice();
    if (!list.length) return false;
    const cnt = clamp(Math.floor(Number(opts && opts.count) || list.length), 1, list.length);
    if (opts && opts.random) {
      // 이미 낸 문제는 뒤로: 안 나온 문제부터 무작위로 뽑고, 모자라면 이미 낸 문제에서 채운 뒤 기록을 새로 시작
      const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
      const used = room.quiz.used;
      const fresh = shuffle(list.filter((x) => !used.has(x.q)));
      if (fresh.length >= cnt) list = fresh.slice(0, cnt);
      else {
        list = fresh.concat(shuffle(list.filter((x) => used.has(x.q))).slice(0, cnt - fresh.length));
        used.clear(); // 한 바퀴 다 돌았으니 기록 초기화
      }
    } else list = list.slice(0, cnt);
    for (const x of list) room.quiz.used.add(x.q);
    const qSec = clamp(Number(duration) || 10, 5, 60); // 문제당 시간
    quiz = { list, qSec, survival: !!(opts && opts.survival), answers: [], stats: [], graded: -1, lastKey: '' };
    dur = list.length * (qSec + OX_REVEAL_SEC);
  }
  const participants = new Set();
  const matches = event === 'tug'
    ? buildMatches(room, opts).map(([a, b]) => ({ a, b, pos: 0, rateA: 0, rateB: 0, winner: null }))
    : null;
  for (const p of room.players.values()) {
    p.live = freshLive();
    if (p.bot) p.live.acc = Math.random();
    if (!(p.connected || p.bot) || p.team >= room.settings.teamCount) continue;
    if (matches && !matches.some((m) => m.a === p.team || m.b === p.team)) continue; // 줄다리기: 경기 팀만
    participants.add(p.id);
  }
  room.current = { event, startAt, endAt: startAt + dur * 1000, duration: dur, goal: EVENTS[event].goal || 0, participants, matches, tickPull: {}, quiz };
  room.screen = 'countdown';
  room.announcement = '';
  room.dirty = true;
  return true;
}

function rankPlayers(room) {
  const cur = room.current;
  const list = [...cur.participants].map((id) => room.players.get(id)).filter(Boolean);
  if (cur.event === 'run') {
    list.sort((a, b) => {
      const fa = a.live.finishMs || Infinity, fb = b.live.finishMs || Infinity;
      return fa !== fb ? fa - fb : b.live.dist - a.live.dist;
    });
  } else if (cur.event === 'ox') {
    list.sort((a, b) => b.live.correct - a.live.correct || a.live.timeSum - b.live.timeSum); // 동점이면 빨리 답한 사람
  } else {
    list.sort((a, b) => playerValue(b, cur.event) - playerValue(a, cur.event));
  }
  return list;
}

function labelFor(p, ev) {
  if (ev === 'run') return p.live.finishMs ? `${(p.live.finishMs / 1000).toFixed(2)}초 완주` : `${p.live.dist}m`;
  if (ev === 'shout') return `${playerValue(p, ev)}점`;
  if (ev === 'tug') return `${p.live.pulls}회 당김`;
  if (ev === 'ox') return `${p.live.correct}문제 정답${p.live.out ? ' (탈락)' : ''}`;
  if (ev === 'balloon') return `${p.live.pops}개 터뜨림`;
  return `${p.live.taps}회`;
}

function endEvent(room) {
  const cur = room.current;
  if (!cur) return;
  const ev = cur.event;
  if (ev === 'tug') return endTug(room);
  const teams = activeTeams(room).map((t) => ({ id: t.id, ...teamStats(room, t.id) }));
  teams.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return ev === 'run' ? a.avgFinish - b.avgFinish : 0;
  });
  let place = 0, prevKey = null;
  const teamResults = teams.map((t, i) => {
    const key = `${t.score}|${ev === 'run' ? t.avgFinish : ''}`;
    if (key !== prevKey) place = i + 1;
    prevKey = key;
    const points = t.n ? PLACE_POINTS[place - 1] || 0 : 0;
    room.teams[t.id].points += points;
    return { id: t.id, score: t.score, place, points, n: t.n };
  });

  finishEvent(room, teamResults, null);
}

function endTug(room) {
  const cur = room.current;
  const teamResults = [];
  const matches = cur.matches.map((m) => {
    const winner = m.winner !== null ? m.winner : m.pos < -0.02 ? m.a : m.pos > 0.02 ? m.b : null; // 시간 종료 시 줄 위치로 판정
    for (const id of [m.a, m.b]) {
      const st = teamStats(room, id);
      const place = winner === null || winner === id ? 1 : 2;
      const points = st.n ? (winner === null ? 70 : winner === id ? 100 : 50) : 0;
      room.teams[id].points += points;
      teamResults.push({ id, score: st.score, place, points, n: st.n });
    }
    return { a: m.a, b: m.b, winner };
  });
  teamResults.sort((x, y) => x.place - y.place || y.score - x.score);
  finishEvent(room, teamResults, matches);
}

function finishEvent(room, teamResults, matches) {
  const ev = room.current.event;
  const ranked = rankPlayers(room);
  ranked.forEach((p, i) => {
    if (i < 10) p.total += 10 - i;
    p.lastEvent = { event: ev, place: i + 1, of: ranked.length, label: labelFor(p, ev) };
  });
  const top = ranked.slice(0, 5).map((p, i) => ({ id: p.id, name: p.name, team: p.team, avatar: p.avatar, place: i + 1, label: labelFor(p, ev) }));
  room.lastResult = { event: ev, teams: teamResults, top, n: ranked.length, matches };
  room.history.push({
    event: ev,
    at: Date.now(),
    teams: teamResults,
    players: ranked.map((p, i) => ({ place: i + 1, name: p.name, team: p.team, label: labelFor(p, ev) })),
  });
  room.current = null;
  room.screen = 'result';
  room.dirty = true;
  for (const p of room.players.values()) sendMe(room, p);
}

function cancelEvent(room) {
  room.current = null;
  room.screen = 'lobby';
  room.dirty = true;
  for (const p of room.players.values()) sendMe(room, p);
}

// 봇(테스트용 가상 참가자)
const BOT_NAMES = ['김봇', '이봇', '박봇', '최봇', '정봇', '강봇', '조봇', '윤봇', '장봇', '임봇', '한봇', '오봇', '서봇', '신봇', '권봇', '황봇'];
function addBots(room, n) {
  for (let i = 0; i < n && room.players.size < HARD_MAX_PLAYERS; i++) {
    const id = rid(5);
    room.players.set(id, {
      id, token: rid(12), bot: true, connected: true, socketId: null,
      name: `${BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]}${Math.floor(Math.random() * 90 + 10)}`,
      team: smallestTeam(room), avatar: randomAvatar(), total: 0, live: freshLive(), lastEvent: null,
      skill: 0.6 + Math.random() * 0.6,
    });
  }
  room.dirty = true;
}
function botTick(room) {
  const cur = room.current;
  for (const id of cur.participants) {
    const p = room.players.get(id);
    if (!p || !p.bot) continue;
    const jitter = 0.6 + Math.random() * 0.8;
    if (cur.event === 'run') {
      p.live.acc += 0.1 * 5.5 * p.skill * jitter;
      const n = Math.floor(p.live.acc);
      p.live.acc -= n;
      if (n) applyInput(room, p, { t: 'run', n });
    } else if (cur.event === 'shout') {
      applyInput(room, p, { t: 'shout', l: clamp(p.skill * 0.6 * jitter, 0, 1) });
    } else if (cur.event === 'tug') {
      p.live.acc += 0.1 * 4 * p.skill * jitter;
      const n = Math.floor(p.live.acc);
      p.live.acc -= n;
      if (n) applyInput(room, p, { t: 'tug', n });
    } else if (cur.event === 'ox') {
      const ph = oxPhase(cur);
      const done = cur.quiz.answers[ph.k] && cur.quiz.answers[ph.k].has(p.id);
      if (ph.phase === 'q' && !done && Math.random() < 0.12) {
        const right = cur.quiz.list[ph.k].a;
        const a = Math.random() < 0.4 + p.skill * 0.35 ? right : right === 'O' ? 'X' : 'O';
        applyInput(room, p, { t: 'ox', a, i: ph.k });
      }
    } else if (cur.event === 'balloon') {
      applyInput(room, p, { t: 'balloon', l: clamp(p.skill * 0.55 * jitter, 0, 1) });
    } else if (cur.event === 'tap') {
      p.live.acc += 0.1 * 8 * p.skill * jitter;
      const n = Math.floor(p.live.acc);
      p.live.acc -= n;
      if (n) applyInput(room, p, { t: 'tap', n });
    }
  }
}

const randomAvatar = () => ({ skin: Math.floor(Math.random() * 4), hair: Math.floor(Math.random() * 5) });

function liveState(room) {
  const cur = room.current;
  const teams = activeTeams(room).map((t) => {
    const s = teamStats(room, t.id);
    return { id: t.id, score: s.score, level: s.level, n: s.n };
  });
  const players = [];
  for (const id of cur.participants) {
    const p = room.players.get(id);
    if (p) players.push([p.id, playerValue(p, cur.event), p.live.finishMs ? 1 : 0]);
  }
  const matches = cur.matches && cur.matches.map((m) => ({ a: m.a, b: m.b, pos: round1(m.pos * 1000) / 1000, rateA: round1(m.rateA), rateB: round1(m.rateB), winner: m.winner }));
  const quiz = cur.quiz ? oxPublicView(cur) : null;
  return { serverNow: Date.now(), event: cur.event, startAt: cur.startAt, endAt: cur.endAt, goal: cur.goal, teams, players, matches, quiz };
}

let tickCount = 0;
setInterval(() => {
  tickCount++;
  const now = Date.now();
  for (const room of rooms.values()) {
    const cur = room.current;
    if (cur) {
      if (room.screen === 'countdown' && now >= cur.startAt) {
        room.screen = 'playing';
        room.dirty = true;
      }
      if (room.screen === 'playing') {
        botTick(room);
        if (cur.event === 'tug') tugTick(room);
        if (cur.event === 'ox') oxTick(room);
        const allFinished = (cur.event === 'run' && cur.participants.size > 0 &&
          [...cur.participants].every((id) => { const p = room.players.get(id); return !p || p.live.finishMs; })) ||
          (cur.event === 'tug' && cur.matches.every((m) => m.winner !== null));
        if (now >= cur.endAt || allFinished) {
          endEvent(room);
        } else {
          io.to(`${room.code}:view`).emit('live', liveState(room));
          if (tickCount % 4 === 0) for (const p of room.players.values()) sendMe(room, p);
        }
      }
    }
    if (room.dirty) emitState(room);
  }
}, TICK_MS);

// 오래된 방 정리 (12시간)
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) if (now - room.touched > 12 * 3600 * 1000) rooms.delete(code);
}, 10 * 60 * 1000);

// ---------------------------------------------------------------------------
// 소켓
io.on('connection', (socket) => {
  const getRoom = () => {
    const r = socket.data.code && rooms.get(socket.data.code);
    if (r) r.touched = Date.now();
    return r;
  };

  // ---- 관리자 ----
  function joinAdmin(room) {
    socket.data = { role: 'admin', code: room.code };
    socket.join(`${room.code}:view`);
    socket.emit('state', publicState(room));
  }
  socket.on('admin:create', (msg, cb) => {
    const room = createRoom(msg && msg.pin);
    setFeatured(room.code); // 새로 만든 방이 고정 QR(/go)의 대표 방이 됨
    joinAdmin(room);
    cb && cb({ ok: true, code: room.code, adminToken: room.adminToken });
  });
  socket.on('admin:join', (msg, cb) => {
    const room = rooms.get(String((msg && msg.code) || ''));
    if (!room) return cb && cb({ ok: false, error: '방을 찾을 수 없습니다.' });
    const okToken = msg.adminToken && msg.adminToken === room.adminToken;
    const okPin = room.pin && msg.pin && String(msg.pin) === room.pin;
    if (!okToken && !okPin) return cb && cb({ ok: false, error: '관리자 인증 실패 (PIN 확인)' });
    joinAdmin(room);
    cb && cb({ ok: true, code: room.code, adminToken: room.adminToken });
  });

  socket.on('admin:action', (a, cb) => {
    const room = getRoom();
    if (!room || socket.data.role !== 'admin' || !a) return cb && cb({ ok: false });
    const p = a.playerId ? room.players.get(a.playerId) : null;
    const busy = !!room.current;
    switch (a.type) {
      case 'settings': {
        const s = room.settings;
        if (a.maxPlayers !== undefined) s.maxPlayers = clamp(Math.floor(a.maxPlayers) || 50, 2, HARD_MAX_PLAYERS);
        if (a.locked !== undefined) s.locked = !!a.locked;
        if (a.sound && typeof a.sound === 'object') {
          const snd = s.sound;
          if (a.sound.bgm !== undefined) snd.bgm = !!a.sound.bgm;
          if (a.sound.sfx !== undefined) snd.sfx = !!a.sound.sfx;
          if (a.sound.bgmVol !== undefined) snd.bgmVol = clamp(Number(a.sound.bgmVol) || 0, 0, 1);
          if (a.sound.sfxVol !== undefined) snd.sfxVol = clamp(Number(a.sound.sfxVol) || 0, 0, 1);
        }
        if (a.publicUrl !== undefined) s.publicUrl = String(a.publicUrl).trim().replace(/\/$/, '').slice(0, 200);
        if (a.shortLink !== undefined) s.shortLink = cleanLink(a.shortLink);
        if (a.teamCount !== undefined && !busy) {
          s.teamCount = clamp(Math.floor(a.teamCount) || 2, 2, TEAM_PRESETS.length);
          for (const pl of room.players.values()) if (pl.team >= s.teamCount) pl.team = smallestTeam(room);
        }
        break;
      }
      case 'renameTeam':
        if (room.teams[a.team]) room.teams[a.team].name = String(a.name || '').trim().slice(0, 12) || TEAM_PRESETS[a.team].name;
        break;
      case 'bonus':
        if (room.teams[a.team]) room.teams[a.team].bonus += clamp(Number(a.delta) || 0, -1000, 1000);
        break;
      case 'kick':
        if (p) {
          if (p.socketId) io.to(p.socketId).emit('kicked');
          if (room.current) room.current.participants.delete(p.id);
          room.players.delete(p.id);
        }
        break;
      case 'move':
        if (p && a.team >= 0 && a.team < room.settings.teamCount) { p.team = a.team; sendMe(room, p); }
        break;
      case 'balance': {
        if (busy) break;
        const list = [...room.players.values()].sort(() => Math.random() - 0.5);
        list.forEach((pl, i) => { pl.team = i % room.settings.teamCount; sendMe(room, pl); });
        break;
      }
      case 'addBots':
        addBots(room, clamp(Math.floor(a.n) || 10, 1, 100));
        break;
      case 'removeBots':
        for (const [id, pl] of room.players) if (pl.bot) { room.players.delete(id); room.current && room.current.participants.delete(id); }
        break;
      case 'removeOffline':
        for (const [id, pl] of room.players) if (!pl.bot && !pl.connected) { room.players.delete(id); room.current && room.current.participants.delete(id); }
        break;
      case 'start':
        if (!busy && startEvent(room, a.event, a.duration, a) === false) return cb && cb({ ok: false, error: 'OX 문제가 없어요' });
        break;
      case 'quizReset':
        room.quiz.used.clear();
        break;
      case 'quizSet': {
        const qs = parseQuiz(a.text);
        if (!qs.length) return cb && cb({ ok: false, error: '인식된 문제가 없어요. "O 문제내용" 형식으로 적어 주세요.' });
        room.quiz = { text: String(a.text).slice(0, 20000), questions: qs, used: new Set() };
        room.dirty = true;
        return cb && cb({ ok: true, count: qs.length });
      }
      case 'stop':
        if (room.screen === 'playing') endEvent(room); else if (busy) cancelEvent(room);
        break;
      case 'cancel':
        if (busy) cancelEvent(room);
        break;
      case 'screen':
        if (!busy && ['lobby', 'result', 'standings', 'podium'].includes(a.screen)) room.screen = a.screen;
        break;
      case 'sfx': // 진행자용 효과음 버튼 → 메인 스크린에서 재생
        if (['clap', 'cheer', 'drumroll', 'fanfare', 'ding', 'whistle', 'endWhistle'].includes(a.name)) io.to(`${room.code}:view`).emit('sfx', a.name);
        return cb && cb({ ok: true });
      case 'feature': // 이 방을 고정 QR(/go)의 대표 방으로
        setFeatured(room.code);
        break;
      case 'bigQr': // 메인 스크린 QR 크게 보기
        room.settings.bigQr = !!a.on;
        break;
      case 'announce':
        room.announcement = String(a.text || '').slice(0, 80);
        break;
      case 'resetScores':
        if (busy) break;
        room.teams.forEach((t) => { t.points = 0; t.bonus = 0; });
        for (const pl of room.players.values()) { pl.total = 0; pl.lastEvent = null; }
        room.history = [];
        room.lastResult = null;
        room.screen = 'lobby';
        break;
      default:
        return cb && cb({ ok: false });
    }
    room.dirty = true;
    cb && cb({ ok: true });
  });

  // ---- 메인 스크린 ----
  socket.on('display:join', (msg, cb) => {
    const room = rooms.get(String((msg && msg.code) || ''));
    if (!room) return cb && cb({ ok: false, error: '방을 찾을 수 없습니다.' });
    socket.data = { role: 'display', code: room.code };
    socket.join(`${room.code}:view`);
    socket.emit('state', publicState(room));
    cb && cb({ ok: true });
  });

  // ---- 플레이어 ----
  socket.on('player:peek', (msg, cb) => {
    const room = rooms.get(String((msg && msg.code) || ''));
    if (!room) return cb && cb({ ok: false, error: '방 코드를 확인해 주세요.' });
    const st = playerBaseState(room);
    cb && cb({ ok: true, teams: st.teams, locked: room.settings.locked, full: room.players.size >= room.settings.maxPlayers });
  });

  socket.on('player:join', (msg, cb) => {
    msg = msg || {};
    const room = rooms.get(String(msg.code || ''));
    if (!room) return cb && cb({ ok: false, error: '방 코드를 확인해 주세요.' });
    let p = msg.token ? [...room.players.values()].find((x) => x.token === msg.token && !x.bot) : null;
    if (p) { // 재접속 기록: 진행자 콘솔에 🔄 횟수, 서버 로그에 이유
      p.rejoins = (p.rejoins || 0) + 1;
      const why = { reload: '새로고침', back: '뒤로/앞으로', open: '다시 열기', net: '네트워크 끊김' }[msg.why] || '알 수 없음';
      console.log(`[${room.code}] 재접속 ${p.name} (${why}, ${p.rejoins}번째, 경기중=${!!room.current})`);
    }
    if (!p) {
      if (msg.token && msg.rejoinOnly) return cb && cb({ ok: false, error: 'expired' });
      if (room.settings.locked) return cb && cb({ ok: false, error: '지금은 입장이 잠겨 있어요. 진행자에게 문의하세요.' });
      if (room.players.size >= room.settings.maxPlayers) return cb && cb({ ok: false, error: `정원(${room.settings.maxPlayers}명)이 가득 찼어요.` });
      const name = String(msg.name || '').trim().replace(/\s+/g, ' ').slice(0, 10);
      if (!name) return cb && cb({ ok: false, error: '이름을 입력해 주세요.' });
      const team = Number.isInteger(msg.team) && msg.team >= 0 && msg.team < room.settings.teamCount ? msg.team : smallestTeam(room);
      const id = rid(5);
      p = { id, token: rid(12), bot: false, connected: true, socketId: null, name, team, avatar: randomAvatar(), total: 0, live: freshLive(), lastEvent: null };
      room.players.set(id, p);
    }
    // 이전 연결 정리
    if (p.socketId && p.socketId !== socket.id) {
      const old = io.sockets.sockets.get(p.socketId);
      if (old) { old.emit('replaced'); old.data = {}; old.disconnect(true); }
    }
    p.socketId = socket.id;
    p.connected = true;
    socket.data = { role: 'player', code: room.code, pid: p.id };
    socket.join(`${room.code}:players`);
    room.dirty = true;
    room.touched = Date.now();
    cb && cb({ ok: true, token: p.token, me: meState(room, p), state: playerBaseState(room) });
  });

  socket.on('input', (msg) => {
    if (socket.data.role !== 'player') return;
    const room = rooms.get(socket.data.code);
    if (!room || !room.current || room.screen !== 'playing') return;
    const p = room.players.get(socket.data.pid);
    if (!p) return;
    const now = Date.now();
    if (now < room.current.startAt || now > room.current.endAt) return;
    if (!room.current.participants.has(p.id)) {
      if (p.team >= room.settings.teamCount) return;
      if (room.current.event === 'tug' && !matchOf(room.current, p.team)) return;
      p.live = freshLive();
      room.current.participants.add(p.id); // 늦게 들어온 참가자도 참여
    }
    applyInput(room, p, msg);
  });

  socket.on('disconnect', (reason) => {
    const { role, code, pid } = socket.data || {};
    if (role !== 'player') return;
    const room = rooms.get(code);
    const p = room && room.players.get(pid);
    if (p && p.socketId === socket.id) {
      console.log(`[${code}] 연결 끊김 ${p.name} (${reason}, 경기중=${!!room.current})`);
      p.connected = false;
      p.socketId = null;
      room.dirty = true;
    }
  });
});

// 배포/재시작 시 정상 종료 (Render는 SIGTERM을 보냄)
process.on('SIGTERM', () => {
  console.log('SIGTERM 수신 — 서버를 종료합니다. (메모리의 방 정보는 사라집니다)');
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🏟️  폰픽 운동회 서버 실행 중`);
  console.log(`   관리자 콘솔 : http://localhost:${PORT}/admin.html`);
  if (LAN_URL) console.log(`   같은 Wi-Fi  : ${LAN_URL}`);
  if (PUBLIC_URL) console.log(`   공개 주소   : ${PUBLIC_URL}`);
  console.log('');
});
