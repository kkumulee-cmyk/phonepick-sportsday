/* 메인 스크린 (프로젝터) */
(() => {
  const { $, esc, now, syncClock, drawAvatar, fitCanvas, roundRect, confetti, medal } = PP;
  const params = new URLSearchParams(location.search);
  let code = params.get('room') || '';
  const socket = io();

  let S = null;           // 최신 방 상태
  let live = null;        // 경기 중 실시간 데이터
  let lastScreen = '';
  const walkers = new Map();
  const shown = new Map(); // 달리기 표시 보간값
  const finished = new Set();  // 완주 효과음 중복 방지
  const tugDone = new Set();

  const teamOf = (id) => (S && S.teams.find((t) => t.id === id)) || { name: '-', color: '#888' };
  const playerOf = (id) => S && S.players.find((p) => p.id === id);

  // ---- 입장 ----
  function join() {
    socket.emit('display:join', { code }, (r) => {
      if (!r || !r.ok) {
        $('#gate').classList.remove('hidden');
        $('#gateErr').textContent = code ? (r && r.error) || '연결 실패' : '';
        return;
      }
      $('#gate').classList.add('hidden');
      history.replaceState(null, '', `?room=${code}`);
    });
  }
  $('#gateBtn').onclick = () => { code = $('#gateCode').value.trim(); join(); };
  $('#gateCode').onkeydown = (e) => e.key === 'Enter' && $('#gateBtn').click();
  socket.on('connect', join);

  socket.on('state', (s) => {
    syncClock(s.serverNow);
    S = s;
    if (s.screen !== 'playing') live = null;
    render();
  });
  socket.on('live', (l) => { syncClock(l.serverNow); live = l; });

  // ---- 사운드 ----
  const snd = PPSound;
  const soundBtn = $('#soundBtn');
  function unlockSound() {
    snd.unlock().then(() => { soundBtn.classList.add('hidden'); if (S) applyMood(true); }).catch(() => {});
  }
  soundBtn.onclick = (e) => { e.stopPropagation(); unlockSound(); };
  document.addEventListener('pointerdown', () => { if (!snd.ready()) unlockSound(); });
  // 브라우저는 클릭 전에는 소리를 막으므로 안내 버튼 표시
  setTimeout(() => { if (!snd.ready()) soundBtn.classList.remove('hidden'); }, 500);
  // 마이크 종목(함성·풍선) 중에는 효과음도 끔 — 스피커 소리가 폰 마이크에 들어가 점수에 섞임
  const isMicEvent = () => !!(S && S.current && (S.current.event === 'shout' || S.current.event === 'balloon'));
  const micLive = () => isMicEvent() && S.screen === 'playing';
  const sfx = (name, ...a) => { if (!micLive()) snd.play(name, ...a); };
  socket.on('sfx', (name) => sfx(name));

  let mood = '';
  const later = [];
  const after = (ms, fn) => later.push(setTimeout(fn, ms));
  const clearLater = () => { while (later.length) clearTimeout(later.pop()); };
  /** 화면 상태 → BGM 선택 */
  function applyMood(force) {
    snd.setOptions(S.settings.sound);
    const scr = S.screen;
    const ev = S.current && S.current.event;
    let want;
    if (scr === 'lobby' || scr === 'standings') want = 'lobby';
    else if (scr === 'countdown') want = null;
    else if (scr === 'playing') want = ev === 'shout' || ev === 'balloon' ? null : ev === 'ox' ? 'lobby' : 'game'; // 마이크 종목은 BGM 끔
    else want = 'victory';
    const key = `${scr}|${want}`;
    if (!force && key === mood) return;
    mood = key;
    if (scr === 'result' || scr === 'podium') return; // 결과/시상식은 연출 뒤에 BGM
    snd.setBgm(want);
  }
  function onScreenChange(prev, scr) {
    clearLater();
    if (scr === 'result' && prev === 'playing') {
      snd.setBgm(null); snd.play('endWhistle');
      after(1100, () => snd.play('fanfare'));
      after(1600, () => snd.play('clap'));
      after(4200, () => snd.setBgm('victory'));
    } else if (scr === 'result') {
      snd.setBgm(null); snd.play('fanfare'); after(2500, () => snd.setBgm('victory'));
    } else if (scr === 'podium') {
      snd.setBgm(null); snd.play('drumroll', 2.4);
      after(2500, () => snd.play('win'));
      after(6500, () => snd.setBgm('victory'));
    } else if (scr === 'countdown') {
      snd.play('drumroll', 1.9); // 종목 소개 2초 동안 긴장감
    } else if (scr === 'standings' && prev !== 'standings') {
      snd.play('ding');
    }
  }
  let lastCount = 0, lastAnn = '';
  function soundOnState() {
    const cnt = S.players.length;
    if (S.screen === 'lobby' && cnt > lastCount && lastScreen === 'lobby') snd.play('join');
    lastCount = cnt;
    if (S.announcement && S.announcement !== lastAnn) snd.play('ding');
    lastAnn = S.announcement;
    if (S.screen !== lastScreen) onScreenChange(lastScreen, S.screen);
    applyMood(false);
  }

  // ---- 화면 전환 ----
  const TITLES = { lobby: '대기실', countdown: '곧 시작합니다', playing: '경기 중', result: '경기 결과', standings: '종합 순위', podium: '시상식' };
  // QR 크게 보기 (관리자 콘솔에서 켜고 끔)
  let bigQrFor = '';
  function renderBigQr() {
    const on = !!S.settings.bigQr;
    $('#bigQr').classList.toggle('hidden', !on);
    if (!on) return;
    const url = `${joinBase()}/play.html?room=${S.code}`;
    if (bigQrFor !== url) { bigQrFor = url; $('#bigQrImg').src = `/api/qr?text=${encodeURIComponent(url)}`; }
    $('#bigAddr').textContent = shortAddr();
    $('#bigCode').textContent = S.code;
    $('#bigCount').textContent = `지금 ${S.players.filter((p) => p.connected).length}명 입장했어요`;
  }

  function render() {
    soundOnState();
    renderBigQr();
    const scr = S.screen;
    $('#hCode').textContent = S.code;
    $('#hCount').textContent = S.players.filter((p) => p.connected).length;
    const ev = S.current && S.events[S.current.event];
    $('#hTitle').textContent = ev && (scr === 'countdown' || scr === 'playing') ? `${ev.icon} ${ev.name}` : TITLES[scr];
    const ann = $('#announce');
    ann.textContent = S.announcement;
    ann.classList.toggle('hidden', !S.announcement);

    for (const id of ['lobby', 'countdown', 'playing', 'result', 'standings', 'podium']) $('#' + id).classList.toggle('hidden', id !== scr);

    if (scr === 'lobby') renderLobby();
    if (scr === 'countdown' && lastScreen !== 'countdown') {
      $('#cdIcon').textContent = ev.icon;
      $('#cdTitle').textContent = ev.name;
      $('#cdDesc').textContent = ev.desc;
    }
    if (scr === 'playing' && lastScreen !== 'playing') setupPlaying();
    if (scr === 'result' && lastScreen !== 'result') renderResult();
    if (scr === 'standings') renderStandings(lastScreen !== 'standings');
    if (scr === 'podium' && lastScreen !== 'podium') renderPodium();
    lastScreen = scr;
  }

  // ---- 대기실 ----
  let qrFor = '';
  function joinBase() {
    if (S.settings.publicUrl) return S.settings.publicUrl;
    if (/^(localhost|127\.|\[::1\])/.test(location.hostname) && S.lanUrl) return S.lanUrl;
    return location.origin;
  }
  // 주소창에 직접 칠 짧은 주소: 도메인/방코드 (https:// 없이)
  // 단축 주소(→ /go)는 이 방이 /go 대표 방일 때만, 아니면 서버주소/방코드
  const shortAddr = () => (S.featured && S.settings.shortLink) || `${joinBase().replace(/^https?:\/\//, '')}/${S.code}`;
  function renderLobby() {
    const url = `${joinBase()}/play.html?room=${S.code}`;
    if (qrFor !== url + shortAddr()) {
      qrFor = url + shortAddr();
      $('#qr').src = `/api/qr?text=${encodeURIComponent(url)}`;
      $('#joinUrl').innerHTML = `QR이 안 되면 주소창에<br><b>${esc(shortAddr())}</b>`;
    }
    $('#roomCode').textContent = S.code;
    $('#teamStrip').innerHTML = S.teams.map((t) =>
      `<div class="teamChip" style="border-color:${t.color}"><span>${esc(t.name)}</span><span>${t.count}명</span></div>`).join('');
  }

  function drawPlaza() {
    const { ctx, w, h } = fitCanvas($('#plaza'));
    // 배경: 경기장 바닥
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#12307a'); g.addColorStop(1, '#0a1a4a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(94,234,212,.18)'; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(w / 2, h * 0.47, w * (0.18 + i * 0.12), h * (0.16 + i * 0.1), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

    if (!S.players.length) {
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.font = '700 28px Pretendard, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('참가자를 기다리는 중…', w / 2, h * 0.47);
    }
    const ids = new Set();
    const n = S.players.length;
    const size = n > 120 ? 34 : n > 60 ? 42 : 52;
    const t = performance.now();
    const list = S.players.map((p) => {
      ids.add(p.id);
      let wk = walkers.get(p.id);
      if (!wk) {
        wk = { x: Math.random(), y: 0.15 + Math.random() * 0.6, tx: Math.random(), ty: 0.15 + Math.random() * 0.6, sp: 0.0008 + Math.random() * 0.0008, ph: Math.random() * 6, born: t };
        walkers.set(p.id, wk);
      }
      const dx = wk.tx - wk.x, dy = wk.ty - wk.y, d = Math.hypot(dx, dy);
      if (d < 0.01) { if (Math.random() < 0.01) { wk.tx = 0.05 + Math.random() * 0.9; wk.ty = 0.12 + Math.random() * 0.62; } }
      else { wk.x += (dx / d) * wk.sp; wk.y += (dy / d) * wk.sp; wk.ph += 0.25; }
      return { p, wk };
    });
    for (const id of walkers.keys()) if (!ids.has(id)) walkers.delete(id);
    list.sort((a, b) => a.wk.y - b.wk.y);
    for (const { p, wk } of list) {
      const pop = Math.min(1, (t - wk.born) / 400);
      drawAvatar(ctx, 30 + wk.x * (w - 60), 40 + wk.y * (h - 130), size * pop, teamOf(p.team).color, p.avatar, wk.ph, p.name, !p.connected);
    }
  }

  // ---- 카운트다운 ----
  function tickCountdown() {
    const left = S.current.startAt - now();
    const el = $('#cdNum');
    let txt = left > 3000 ? '' : left > 0 ? String(Math.ceil(left / 1000)) : 'GO!';
    if (el.textContent !== txt) {
      if (txt === 'GO!') { if (!isMicEvent()) { snd.play('go'); snd.play('whistle'); } } else if (txt) snd.play('beep'); // 마이크 종목은 GO 소리 생략(측정 시작과 겹침)
      el.textContent = txt;
      el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    }
  }

  // ---- 경기 중 ----
  function setupPlaying() {
    const ev = S.current.event;
    const def = S.events[ev];
    $('#pTitle').textContent = `${def.icon} ${def.name} — ${def.desc}`;
    shown.clear(); finished.clear(); tugDone.clear();
    const bars = $('#bars');
    const isBars = ['shout', 'tap', 'balloon'].includes(ev);
    bars.classList.toggle('hidden', !isBars);
    $('#track').classList.toggle('hidden', isBars || ev === 'ox');
    $('#quiz').classList.toggle('hidden', ev !== 'ox');
    quizKey = '';
    if (isBars) {
      bars.innerHTML = S.teams.map((t) => `
        <div class="barCol" data-team="${t.id}">
          <div class="barVal">0</div>
          <div class="barTrack">
            ${ev === 'shout' ? `<div class="ring" style="background:radial-gradient(circle, ${t.color}aa, transparent 70%)"></div>` : ''}
            <div class="barFill" style="height:0;background:linear-gradient(0deg, ${t.color}, ${t.color}99)"></div>
            <div class="barIcon" style="bottom:0">${BAR_ICON[ev]}</div>
          </div>
          <div class="barName" style="color:${t.color}">${esc(t.name)}</div>
        </div>`).join('');
    }
  }

  // OX 퀴즈 화면
  let quizKey = '';
  function updateQuiz() {
    const q = live.quiz;
    if (!q) return;
    const key = `${q.idx}|${q.phase}|${q.reveal ? 1 : 0}`;
    const changed = key !== quizKey;
    quizKey = key;
    const alive = q.reveal ? q.reveal.alive : null;
    $('#qMeta').innerHTML = `<span class="chip">Q${q.idx + 1} / ${q.n}</span>${q.survival ? '<span class="chip">🔥 서바이벌</span>' : ''}
      <span>${q.phase === 'q' ? `응답 ${q.answered}명` : '정답 공개'}</span>`;
    if (changed) {
      $('#qText').textContent = q.q;
      const [o, x] = [$('#qSides .o'), $('#qSides .x')];
      o.classList.remove('win', 'lose'); x.classList.remove('win', 'lose');
      if (q.phase === 'q') {
        $('#qO').textContent = ''; $('#qX').textContent = '';
        $('#qFoot').textContent = '폰에서 O 또는 X를 고르세요! 시간 안에는 답을 바꿀 수 있어요';
        snd.play('ding');
      } else if (q.reveal) {
        const r = q.reveal;
        (r.a === 'O' ? o : x).classList.add('win');
        (r.a === 'O' ? x : o).classList.add('lose');
        $('#qO').textContent = `${r.O}명`; $('#qX').textContent = `${r.X}명`;
        const surv = q.survival ? (r.revived ? ' · 모두 틀려서 전원 부활!' : ` · 생존 ${r.alive}명`) : '';
        $('#qFoot').textContent = `정답은 ${r.a}!  ${r.exp ? '💡 ' + r.exp + '  ·  ' : ''}정답자 ${r.correct}명${surv}`;
        snd.play('chime'); setTimeout(() => snd.play('clap', 1.4, 0.25), 300);
      }
    }
  }

  const BAR_ICON = { shout: '📣', tap: '🎊', balloon: '🎈' };
  function tickPlaying() {
    const cur = S.current;
    const qz = cur.event === 'ox' && live && live.quiz;
    // OX는 문제마다 타이머 (정답 공개 중엔 0)
    const left = qz ? (qz.phase === 'q' ? Math.max(0, qz.phaseEnd - now()) : 0) : Math.max(0, cur.endAt - now());
    $('#timer').textContent = qz && qz.phase !== 'q' ? '정답!' : (left / 1000).toFixed(1);
    const sec = Math.ceil(left / 1000);
    if (sec !== tickPlaying.sec) {
      tickPlaying.sec = sec;
      if (sec <= 5 && sec > 0) sfx(sec <= 3 ? 'tickHi' : 'tick');
      snd.setIntensity(sec <= 10 ? 1 : 0);
    }
    $('#timeBar i').style.width = (left / ((qz ? S.current.duration / qz.n - 5 : cur.duration) * 1000)) * 100 + '%';
    if (!live) return;
    if (cur.event === 'run') drawTrack(); else if (cur.event === 'tug') drawTug(); else if (cur.event === 'ox') updateQuiz(); else updateBars();
    if (!tickPlaying.n || performance.now() - tickPlaying.n > 400) { tickPlaying.n = performance.now(); renderLeader(); }
  }

  function drawTrack() {
    const { ctx, w, h } = fitCanvas($('#track'));
    ctx.fillStyle = '#0b1638';
    ctx.fillRect(0, 0, w, h);
    const teams = S.teams;
    const left = 190, right = 60;
    const laneH = h / teams.length;
    const goal = live.goal || 100;
    const byTeam = new Map(teams.map((t) => [t.id, []]));
    for (const [id, v, fin] of live.players) {
      const p = playerOf(id);
      if (p && byTeam.has(p.team)) byTeam.get(p.team).push({ p, v, fin });
    }
    teams.forEach((t, i) => {
      const y0 = i * laneH;
      ctx.fillStyle = i % 2 ? 'rgba(194,65,12,.35)' : 'rgba(194,65,12,.45)';
      ctx.fillRect(left, y0, w - left, laneH);
      ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, y0, left, laneH);
      ctx.fillStyle = t.color; ctx.fillRect(0, y0, 8, laneH);
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, y0 + laneH); ctx.lineTo(w, y0 + laneH); ctx.stroke();
      const ts = live.teams.find((x) => x.id === t.id);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.font = '800 20px Pretendard, sans-serif'; ctx.fillText(t.name, 20, y0 + laneH / 2 - 14);
      ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = '700 17px Pretendard, sans-serif';
      ctx.fillText(`평균 ${ts ? ts.score : 0}m`, 20, y0 + laneH / 2 + 14);
    });
    // 미터 눈금 + 결승선
    const trackW = w - left - right;
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.font = '600 12px Pretendard, sans-serif'; ctx.textAlign = 'center';
    for (let m = 0; m <= goal; m += 25) {
      const x = left + 30 + (m / goal) * (trackW - 30);
      ctx.fillRect(x - 1, 0, 2, h);
      ctx.fillText(`${m}m`, x, 10);
    }
    const fx = left + trackW;
    for (let y = 0; y < h; y += 12) for (let k = 0; k < 2; k++) {
      ctx.fillStyle = ((y / 12) + k) % 2 ? '#fff' : '#111';
      ctx.fillRect(fx + k * 12, y, 12, 12);
    }
    // 선수
    teams.forEach((t, i) => {
      const arr = byTeam.get(t.id);
      const size = Math.min(laneH * 0.42, arr.length > 20 ? 30 : 40);
      arr.sort((a, b) => hash(a.p.id) - hash(b.p.id));
      arr.forEach(({ p, v, fin }, k) => {
        const prev = shown.get(p.id) ?? 0;
        const dv = prev + (v - prev) * 0.2;
        shown.set(p.id, dv);
        const x = left + 30 + (dv / goal) * (trackW - 30);
        const y = i * laneH + size * 1.05 + ((k * 0.618) % 1) * (laneH - size * 1.4);
        drawAvatar(ctx, x, y, size, t.color, p.avatar, fin ? 0 : performance.now() / 70 + hash(p.id), arr.length <= 12 ? p.name : '');
        if (fin && !finished.has(p.id)) { finished.add(p.id); snd.play('chime'); }
        if (fin) { ctx.font = `${size * 0.5}px sans-serif`; ctx.fillText('🏅', x + size * 0.35, y - size); }
      });
    });
  }
  // 줄다리기: 경기(매치)마다 가로 띠 하나
  function drawTug() {
    const { ctx, w, h } = fitCanvas($('#track'));
    ctx.fillStyle = '#0b1638';
    ctx.fillRect(0, 0, w, h);
    const matches = live.matches || [];
    const bandH = h / Math.max(1, matches.length);
    const cx = w / 2, range = w * 0.22; // 표식이 ±range 넘어가면 승리
    const t = performance.now();
    matches.forEach((m, i) => {
      const y0 = i * bandH, cy = y0 + bandH * 0.58;
      const A = teamOf(m.a), B = teamOf(m.b);
      // 바닥과 승리 라인
      ctx.fillStyle = i % 2 ? '#123a2a' : '#14432f';
      ctx.fillRect(0, y0, w, bandH);
      ctx.fillStyle = A.color + '33'; ctx.fillRect(0, y0, cx - range, bandH);
      ctx.fillStyle = B.color + '33'; ctx.fillRect(cx + range, y0, w - cx - range, bandH);
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
      for (const x of [cx - range, cx + range]) { ctx.beginPath(); ctx.moveTo(x, y0 + 10); ctx.lineTo(x, y0 + bandH - 10); ctx.stroke(); }
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.moveTo(cx, y0 + 10); ctx.lineTo(cx, y0 + bandH - 10); ctx.stroke();
      if (i) { ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fillRect(0, y0, w, 2); }

      // 줄 위치 보간
      const key = 'tug' + i;
      const prev = shown.get(key) ?? 0;
      const pos = prev + (m.pos - prev) * 0.15;
      shown.set(key, pos);
      const mx = cx + pos * range;

      // 줄
      ctx.strokeStyle = '#d6b37a'; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(30, cy - 18); ctx.lineTo(w - 30, cy - 18); ctx.stroke();
      ctx.strokeStyle = 'rgba(120,80,30,.6)'; ctx.lineWidth = 2;
      for (let x = 30; x < w - 30; x += 14) { ctx.beginPath(); ctx.moveTo(x, cy - 22); ctx.lineTo(x + 8, cy - 14); ctx.stroke(); }
      // 가운데 리본
      ctx.fillStyle = '#ef4444';
      ctx.beginPath(); ctx.moveTo(mx, cy - 18); ctx.lineTo(mx - 12, cy + 14); ctx.lineTo(mx + 12, cy + 14); ctx.closePath(); ctx.fill();

      // 선수 (팀원 수만큼, 최대 12명 표시)
      const members = (team) => S.players.filter((p) => p.team === team && p.connected);
      const size = Math.min(bandH * 0.42, 46);
      const draw = (list, color, dir, rate) => {
        const shown2 = list.slice(0, 12);
        const gap = Math.min(size * 0.75, (w * 0.5 - range * 0.2) / Math.max(1, shown2.length + 1));
        shown2.forEach((p, k) => {
          const x = mx + dir * (size * 0.9 + k * gap);
          if (x < 10 || x > w - 10) return;
          const ph = rate > 0.3 ? t / (220 / Math.min(4, rate)) + k : 0;
          drawAvatar(ctx, x, cy + size * 0.45, size, color, p.avatar, ph, '');
        });
        if (list.length > 12) {
          ctx.fillStyle = '#fff'; ctx.font = '800 16px Pretendard, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(`+${list.length - 12}명`, mx + dir * (size * 0.9 + 12 * gap), cy + 6);
        }
      };
      draw(members(m.a), A.color, -1, m.rateA);
      draw(members(m.b), B.color, 1, m.rateB);

      // 팀 이름·힘
      ctx.textBaseline = 'top'; ctx.font = '900 26px Pretendard, sans-serif';
      ctx.textAlign = 'left'; ctx.fillStyle = A.color; ctx.fillText(A.name, 24, y0 + 14);
      ctx.textAlign = 'right'; ctx.fillStyle = B.color; ctx.fillText(B.name, w - 24, y0 + 14);
      ctx.font = '700 17px Pretendard, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.textAlign = 'left'; ctx.fillText(`💪 힘 ${m.rateA.toFixed(1)}`, 24, y0 + 46);
      ctx.textAlign = 'right'; ctx.fillText(`힘 ${m.rateB.toFixed(1)} 💪`, w - 24, y0 + 46);
      ctx.textBaseline = 'alphabetic';

      if (m.winner !== null && !tugDone.has(i)) { tugDone.add(i); snd.play('win'); }
      if (m.winner !== null) {
        const W = teamOf(m.winner);
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, y0, w, bandH);
        ctx.font = `900 ${Math.min(64, bandH * 0.3)}px Pretendard, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = W.color; ctx.fillText(`🏆 ${W.name} 승리!`, cx, y0 + bandH / 2);
        ctx.textBaseline = 'alphabetic';
      }
    });
  }

  const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h % 1000) / 100; };

  function updateBars() {
    const ev = live.event;
    const maxScore = Math.max({ shout: 30, tap: 60, balloon: 3 }[ev], ...live.teams.map((t) => t.score)) * 1.1;
    for (const t of live.teams) {
      const col = document.querySelector(`.barCol[data-team="${t.id}"]`);
      if (!col) continue;
      const pct = (t.score / maxScore) * 100;
      col.querySelector('.barVal').textContent = ev === 'tap' ? Math.round(t.score) : t.score.toFixed(1);
      col.querySelector('.barFill').style.height = pct + '%';
      const icon = col.querySelector('.barIcon');
      icon.style.bottom = pct + '%';
      if (ev === 'shout') {
        icon.style.fontSize = 48 + t.level * 50 + 'px';
        col.querySelector('.ring').style.transform = `translate(-50%, 50%) scale(${0.2 + t.level * 1.6})`;
        col.querySelector('.ring').style.bottom = pct + '%';
      } else if (ev === 'balloon') {
        // 팀 평균 풍선: 정수 = 터뜨린 개수, 소수 = 지금 부는 풍선 크기
        const whole = Math.floor(t.score), frac = t.score - whole;
        if (col.dataset.pops !== undefined && whole > Number(col.dataset.pops)) {
          icon.textContent = '💥';
          sfx('pop');
          setTimeout(() => (icon.textContent = '🎈'), 350);
        }
        col.dataset.pops = whole;
        icon.style.fontSize = 36 + frac * 90 + 'px';
      } else {
        icon.style.fontSize = 40 + Math.min(80, t.score * 0.6) + 'px';
      }
    }
  }

  function renderLeader() {
    const ev = live.event;
    const unit = S.events[ev].unit;
    const rows = live.players.map(([id, v, fin]) => ({ p: playerOf(id), v, fin })).filter((r) => r.p)
      .sort((a, b) => b.v - a.v).slice(0, 8);
    $('#leader').innerHTML = `<h3>🔥 개인 TOP 8</h3>` + rows.map((r, i) => `
      <div class="lrow"><span class="n">${i < 3 ? medal(i + 1) : i + 1}</span>
      <span class="dot" style="background:${teamOf(r.p.team).color}"></span>
      <span class="nm">${esc(r.p.name)}</span><span class="v">${ev === 'shout' || ev === 'balloon' ? r.v.toFixed(1) : r.v}${unit}${r.fin ? ' 🏁' : ''}</span></div>`).join('');
  }

  // ---- 결과 / 순위 / 시상 ----
  function renderResult() {
    const r = S.lastResult;
    const el = $('#result');
    if (!r) { el.innerHTML = '<h1>아직 결과가 없어요</h1>'; return; }
    const def = S.events[r.event];
    el.innerHTML = `
      <h1>${def.icon} ${esc(def.name)} 결과</h1>
      <div class="rankList">${r.teams.map((t, i) => {
        const tm = teamOf(t.id);
        return `<div class="rankRow" style="border-color:${tm.color};animation-delay:${(r.teams.length - i) * 0.35}s">
          <span>${medal(t.place)}</span><span>${esc(tm.name)}</span>
          <span class="sc">평균 ${t.score}${def.unit}</span><span class="pts">+${t.points}점</span></div>`;
      }).join('')}</div>
      ${r.matches ? `<div class="mvps">${r.matches.map((m) => {
        const a = teamOf(m.a), b = teamOf(m.b);
        const res = m.winner === null ? '무승부' : `${esc(teamOf(m.winner).name)} 승리!`;
        return `<div class="mvp"><span style="color:${a.color}">${esc(a.name)}</span> vs <span style="color:${b.color}">${esc(b.name)}</span> → ${res}</div>`;
      }).join('')}</div>` : ''}
      <div class="muted" style="font-size:20px;font-weight:700">⭐ 개인 MVP</div>
      <div class="mvps">${r.top.slice(0, 3).map((p, i) => `
        <div class="mvp" style="animation-delay:${2 + i * 0.2}s">${medal(p.place)} <span class="dot" style="background:${teamOf(p.team).color}"></span>${esc(p.name)} <span class="muted">${esc(p.label)}</span></div>`).join('')}</div>`;
    confetti($('main'), 80);
  }

  function renderStandings(animate) {
    const list = [...S.teams].sort((a, b) => b.points - a.points);
    const max = Math.max(1, ...list.map((t) => t.points));
    const el = $('#standings');
    el.innerHTML = `<h1>📊 종합 순위</h1>
      <div class="rankList" style="gap:18px">${list.map((t) => `
        <div class="standBar"><span style="color:${t.color}">${esc(t.name)}</span>
          <span class="t"><i data-w="${(t.points / max) * 100}" style="width:${animate ? 0 : (t.points / max) * 100}%;background:${t.color}"></i></span>
          <span style="text-align:right">${t.points}점</span></div>`).join('')}</div>
      <div class="muted" style="font-size:18px">경기 ${S.history.length}개 완료</div>`;
    if (animate) requestAnimationFrame(() => requestAnimationFrame(() => el.querySelectorAll('i[data-w]').forEach((i) => (i.style.width = i.dataset.w + '%'))));
  }

  function renderPodium() {
    const list = [...S.teams].sort((a, b) => b.points - a.points);
    const order = [list[1], list[0], list[2]].filter(Boolean);
    const heights = { 0: '55%', 1: '80%', 2: '38%' };
    const placeOf = (t) => list.indexOf(t) + 1;
    const mvp = [...S.players].sort((a, b) => b.total - a.total).slice(0, 3);
    $('#podium').innerHTML = `
      <h1>🏆 최종 우승 · ${esc(list[0] ? list[0].name : '')}</h1>
      <div class="podium">${order.map((t) => `
        <div class="pod" style="height:100%;justify-content:flex-end">
          <div class="nm" style="color:${t.color}">${esc(t.name)}</div><div class="pt">${t.points}점</div>
          <div class="blk" style="height:${heights[placeOf(t) === 1 ? 1 : placeOf(t) === 2 ? 0 : 2]};background:${t.color};animation-delay:${(3 - placeOf(t)) * 0.4}s">${placeOf(t)}</div>
        </div>`).join('')}</div>
      <div class="mvps">${mvp.map((p, i) => `<div class="mvp" style="animation-delay:${1.6 + i * 0.2}s">${medal(i + 1)} 개인 MVP <span class="dot" style="background:${teamOf(p.team).color}"></span>${esc(p.name)}</div>`).join('')}</div>`;
    confetti($('main'), 200);
  }

  // ---- 메인 루프 ----
  function loop() {
    if (S) {
      if (S.screen === 'lobby') drawPlaza();
      else if (S.screen === 'countdown') tickCountdown();
      else if (S.screen === 'playing') tickPlaying();
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // 화면 클릭 시 전체화면
  document.addEventListener('dblclick', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}));
})();
