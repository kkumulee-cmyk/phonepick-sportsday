/* 플레이어 폰 컨트롤러 */
(() => {
  const { $, esc, now, syncClock, avatarImg, medal } = PP;
  const params = new URLSearchParams(location.search);
  let code = params.get('room') || '';
  const socket = io({ transports: ['websocket', 'polling'] });

  let token = code ? localStorage.getItem('pp:' + code) : null;
  let joined = false;
  let base = null; // 방 공통 상태
  let me = null;   // 내 상태
  let selTeam = null;

  // 센서 상태
  let prepped = false;
  let motionOk = null, motionSeen = false, micOk = null;
  let audioCtx = null, analyser = null, micBuf = null, freqBuf = null;
  let wakeLock = null;

  // 폰 효과음 (기본 켜짐, 마이크 종목 중엔 재생하지 않음)
  let muted = localStorage.getItem('pp:mute') === '1';
  const micEvent = () => base && base.current && ['shout', 'balloon'].includes(base.current.event);
  const sfx = (name) => { if (!muted && !micEvent()) PPSound.play(name); };
  const renderMute = () => ($('#muteBtn').textContent = muted ? '🔇' : '🔊');
  $('#muteBtn').onclick = () => {
    muted = !muted; localStorage.setItem('pp:mute', muted ? '1' : '0');
    PPSound.setOptions({ sfx: !muted }); renderMute(); if (!muted) PPSound.play('ding');
  };
  renderMute();

  // 입력 버퍼
  let pendSteps = 0, pendTaps = 0, pendPulls = 0, localVal = 0, curLevel = 0;

  const show = (id) => ['join', 'wait', 'ctrl', 'msg'].forEach((s) => $('#' + s).classList.toggle('hidden', s !== id));
  const teamOf = (id) => (base && base.teams.find((t) => t.id === id)) || { name: '-', color: '#64748b' };
  const playingEv = () => (base && base.screen === 'playing' && base.current ? base.current.event : null);

  // ---------------- 입장 화면 ----------------
  function initJoin() {
    show('join');
    $('#codeBox').classList.toggle('hidden', !!code);
    $('#jRoom').textContent = code ? `방 ${code}` : '';
    $('#name').value = localStorage.getItem('pp:name') || '';
    if (!code && params.get('from') === 'go') $('#jErr').textContent = '지금 열린 방을 못 찾았어요. 큰 화면의 방 코드 4자리를 입력해 주세요.';
    if (code) peek();
  }
  function peek() {
    socket.emit('player:peek', { code }, (r) => {
      if (!r.ok) { $('#jErr').textContent = r.error; $('#codeBox').classList.remove('hidden'); return; }
      $('#jErr').textContent = r.locked ? '지금은 입장이 잠겨 있어요.' : r.full ? '정원이 가득 찼어요.' : '';
      $('#teams').innerHTML = `<button data-t="auto" class="${selTeam === null ? 'sel' : ''}"><span>🎲 자동 배정</span><small>인원 적은 팀으로</small></button>` +
        r.teams.map((t) => `<button data-t="${t.id}" class="${selTeam === t.id ? 'sel' : ''}" style="border-left:6px solid ${t.color}">
          <span>${esc(t.name)}</span><small>${t.count}명</small></button>`).join('');
      $('#teams').querySelectorAll('button').forEach((b) => (b.onclick = () => {
        selTeam = b.dataset.t === 'auto' ? null : Number(b.dataset.t);
        $('#teams').querySelectorAll('button').forEach((x) => x.classList.toggle('sel', x === b));
      }));
    });
  }
  function onCodeInput(e) {
    const v = e.target.value.replace(/\D/g, '');
    e.target.value = v;
    if (v.length === 4) { code = v; token = localStorage.getItem('pp:' + code); peek(); }
  }
  $('#code').addEventListener('input', onCodeInput);

  $('#joinBtn').onclick = async () => {
    const name = $('#name').value.trim();
    if (!code) return ($('#jErr').textContent = '방 코드를 입력해 주세요.');
    if (!name) return ($('#jErr').textContent = '이름을 입력해 주세요.');
    $('#joinBtn').disabled = true;
    await prep(); // 사용자 탭 안에서 권한 요청 (iOS 필수)
    localStorage.setItem('pp:name', name);
    socket.emit('player:join', { code, name, team: selTeam }, (r) => {
      $('#joinBtn').disabled = false;
      if (!r.ok) return ($('#jErr').textContent = r.error);
      onJoined(r);
    });
  };

  // ---------------- 튕김 방지 ----------------
  // ① 아이폰 '흔들어서 실행 취소' 팝업: 입장 후 입력칸을 새 칸으로 바꿔 입력 기록을 없앰
  function clearUndo() {
    ['#name', '#code'].forEach((sel) => {
      const el = $(sel); if (!el) return;
      el.blur();
      const c = el.cloneNode(false); c.value = el.value; el.replaceWith(c);
      if (sel === '#code') c.addEventListener('input', onCodeInput);
    });
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  // ② 뒤로 가기(가장자리 쓸기·뒤로 버튼)로 게임에서 나가지 않게
  let backGuard = false;
  function guardBack() {
    if (backGuard) return;
    backGuard = true;
    history.pushState({ pp: 1 }, '', location.href);
  }
  window.addEventListener('popstate', () => {
    if (!joined) return;
    history.pushState({ pp: 1 }, '', location.href);
    toast('게임 중이에요! 나가려면 브라우저 창을 닫아 주세요');
  });
  // ③ 경기 중 새로고침·창 닫기 전에 한 번 묻기
  const inGameNow = () => joined && base && (base.screen === 'countdown' || base.screen === 'playing');
  window.addEventListener('beforeunload', (e) => { if (inGameNow()) { e.preventDefault(); e.returnValue = ''; } });
  // ④ 화면을 세로로 고정(지원하는 폰만)
  function lockPortrait() { try { screen.orientation && screen.orientation.lock && screen.orientation.lock('portrait').catch(() => {}); } catch (e) { /* noop */ } }
  // 왜 다시 접속했는지 기록(진행자 콘솔·서버 로그에서 확인)
  const navType = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0] || {}).type;
  let rejoinWhy = navType === 'reload' ? 'reload' : navType === 'back_forward' ? 'back' : 'open';
  let toastTimer = null;
  function toast(t) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.textContent = t; el.classList.add('on');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2500);
  }

  function onJoined(r) {
    joined = true;
    token = r.token;
    localStorage.setItem('pp:' + code, token);
    history.replaceState(null, '', `?room=${code}`);
    clearUndo();
    guardBack();
    syncClock(r.state.serverNow);
    base = r.state;
    me = r.me;
    route();
  }

  // ---------------- 권한/센서 ----------------
  async function prep() {
    // 1) 오디오 컨텍스트는 탭 이벤트 안에서 동기적으로 생성
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      audioCtx.resume();
    } catch (e) { /* noop */ }
    try { PPSound.init(audioCtx); PPSound.setOptions({ bgm: false, sfx: !muted, sfxVol: 0.5 }); } catch (e) { /* noop */ }
    // 2) 동작 센서 (iOS 13+)
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        motionOk = (await DeviceMotionEvent.requestPermission()) === 'granted';
      } else {
        motionOk = typeof DeviceMotionEvent !== 'undefined';
      }
    } catch (e) { motionOk = false; }
    // 3) 마이크
    try {
      if (!analyser) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        const src = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        micBuf = new Float32Array(analyser.fftSize);
        freqBuf = new Float32Array(analyser.frequencyBinCount);
        src.connect(analyser);
      }
      micOk = true;
    } catch (e) { micOk = false; }
    // 4) 화면 꺼짐 방지 + 세로 고정 + 뒤로 가기 막기
    requestWake();
    lockPortrait();
    if (joined) guardBack();
    prepped = true;
    $('#overlay').classList.add('hidden');
    renderSensors();
  }
  async function requestWake() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.onrelease = () => (wakeLock = null); } } catch (e) { /* noop */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && prepped) requestWake(); });

  function renderSensors() {
    const c = (ok, label) => `<span class="chip">${ok ? '✅' : ok === false ? '⚠️' : '⏳'} ${label}</span>`;
    $('#sensors').innerHTML = c(motionOk && (motionSeen || motionOk), '동작 센서') + c(micOk, '마이크') + c(socket.connected, '연결');
  }

  // 걸음(흔들기) 감지
  let armed = true, lastStep = 0;
  window.addEventListener('devicemotion', (e) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    if (!motionSeen) { motionSeen = true; renderSensors(); $('#runTap').classList.add('hidden'); $('#tugTap').classList.add('hidden'); }
    const dev = Math.abs(Math.hypot(a.x, a.y, a.z) - 9.81);
    const t = performance.now();
    if (armed && dev > 5.5 && t - lastStep > 130) {
      armed = false;
      lastStep = t;
      if (playingEv() === 'run') step();
      else if (playingEv() === 'tug') pull();
    } else if (dev < 2.5) armed = true;
  });
  function step() {
    pendSteps++;
    localVal = Math.min(100, localVal + 1);
    const r = $('#runner');
    r.style.transform = `translateY(-14px) scaleX(${Math.random() < 0.5 ? 1 : -1})`;
    setTimeout(() => (r.style.transform = ''), 80);
    updateCtrlValue();
  }
  function pull() {
    pendPulls++;
    localVal++;
    const a = $('#tugArm');
    a.style.transform = 'translateX(-18px) rotate(-12deg) scale(1.1)';
    setTimeout(() => (a.style.transform = ''), 90);
    if (navigator.vibrate) navigator.vibrate(10);
    updateCtrlValue();
  }
  $('#tugTap').addEventListener('pointerdown', (e) => { e.preventDefault(); if (playingEv() === 'tug') pull(); });
  $('#runTap').addEventListener('pointerdown', (e) => { e.preventDefault(); if (playingEv() === 'run') step(); });

  // 연타
  const tapBtn = $('#tapBtn');
  tapBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (playingEv() !== 'tap') return;
    pendTaps++; localVal++;
    tapBtn.classList.add('down');
    if (navigator.vibrate) navigator.vibrate(8);
    updateCtrlValue();
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => tapBtn.addEventListener(ev, () => tapBtn.classList.remove('down')));

  // 마이크 레벨
  function micLevel() {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(micBuf);
    let s = 0;
    for (let i = 0; i < micBuf.length; i++) s += micBuf[i] * micBuf[i];
    const db = 20 * Math.log10(Math.sqrt(s / micBuf.length) + 1e-8);
    return Math.max(0, Math.min(1, (db + 50) / 45));
  }
  /** 바람 세기: 음량 × '바람 소리다움'(스펙트럼 평탄도). 목소리처럼 음정이 있는 소리는 절반만 인정 */
  function blowLevel() {
    const lv = micLevel();
    if (!lv || !freqBuf) return lv;
    analyser.getFloatFrequencyData(freqBuf);
    const binHz = audioCtx.sampleRate / analyser.fftSize;
    const maxBin = Math.min(freqBuf.length, Math.floor(4000 / binHz));
    let logSum = 0, linSum = 0, n = 0;
    for (let i = 2; i < maxBin; i++) {
      const pw = Math.pow(10, freqBuf[i] / 10);
      logSum += Math.log(pw + 1e-12); linSum += pw; n++;
    }
    const flat = n ? Math.exp(logSum / n) / (linSum / n + 1e-12) : 0;
    const w = Math.max(0.5, Math.min(1, (flat - 0.05) / 0.25 + 0.5));
    return lv * w;
  }
  document.querySelectorAll('.micFix').forEach((b) => (b.onclick = () => prep()));

  // OX 퀴즈
  let oxLocal = { idx: -1, a: null }, oxShownKey = '';
  document.querySelectorAll('#oxBtns button').forEach((b) => b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const q = me && me.live && me.live.quiz;
    if (!q || q.phase !== 'q' || q.out) return;
    oxLocal = { idx: q.idx, a: b.dataset.a };
    socket.emit('input', { t: 'ox', a: b.dataset.a, i: q.idx });
    if (navigator.vibrate) navigator.vibrate(15);
    renderOx();
  }));
  function renderOx() {
    const q = me && me.live && me.live.quiz;
    if (!q) return;
    const my = oxLocal.idx === q.idx ? oxLocal.a : q.my;
    $('#oxMeta').textContent = `Q${q.idx + 1} / ${q.n}${q.survival ? ' · 🔥 서바이벌' : ''}`;
    $('#oxQ').textContent = q.q;
    const btns = $('#oxBtns');
    btns.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.a === my));
    btns.classList.toggle('locked', !!my || q.phase !== 'q' || q.out);
    btns.classList.toggle('done', q.phase !== 'q' || q.out);
    let msg;
    if (q.phase === 'q') {
      msg = q.out ? '😢 탈락했어요. 큰 화면을 보며 응원해 주세요!' : my ? `"${my}" 선택! 시간 안에는 바꿀 수 있어요` : '정답이라고 생각하는 쪽을 누르세요!';
    } else if (q.ans) {
      msg = q.right ? `🎉 정답! (${q.ans})` : `${my ? '❌ 땡!' : '⏰ 시간 초과!'} 정답은 ${q.ans}`;
      if (q.exp) msg += `<br><span class="muted" style="font-size:15px">💡 ${esc(q.exp)}</span>`;
      if (q.survival && !q.right && q.out) msg += '<br><span class="muted" style="font-size:15px">탈락! 다음 판에 다시 도전해요</span>';
      const key = `${q.idx}|r`;
      if (oxShownKey !== key) { oxShownKey = key; sfx(q.right ? 'chime' : 'beep'); if (navigator.vibrate) navigator.vibrate(q.right ? [30, 40, 30] : 200); }
    } else msg = '채점 중…';
    $('#oxMsg').innerHTML = msg;
  }

  // 서버 전송 (초당 10회)
  setInterval(() => {
    const ev = playingEv();
    if (!ev || !joined) return;
    if (ev === 'run' && pendSteps) { socket.emit('input', { t: 'run', n: pendSteps }); pendSteps = 0; }
    if (ev === 'tap' && pendTaps) { socket.emit('input', { t: 'tap', n: pendTaps }); pendTaps = 0; }
    if (ev === 'tug' && pendPulls) { socket.emit('input', { t: 'tug', n: pendPulls }); pendPulls = 0; }
    if (ev === 'balloon') {
      curLevel = blowLevel();
      socket.emit('input', { t: 'balloon', l: Math.round(curLevel * 100) / 100 });
      localVal += curLevel * 0.03; // 0.1초 × 30%/초 → 풍선 단위
    }
    if (ev === 'shout') {
      curLevel = micLevel();
      socket.emit('input', { t: 'shout', l: Math.round(curLevel * 100) / 100 });
      localVal += curLevel; // 0.1초 * 레벨 * 10 = 점수
    }
  }, 100);

  // ---------------- 서버 이벤트 ----------------
  socket.on('connect', () => {
    renderSensors();
    if (code && token) {
      socket.emit('player:join', { code, token, rejoinOnly: true, why: rejoinWhy }, (r) => {
        rejoinWhy = 'net'; // 이후 재접속은 네트워크 끊김
        if (r.ok) {
          onJoined(r);
          if (!prepped) $('#overlay').classList.remove('hidden');
        } else {
          localStorage.removeItem('pp:' + code);
          token = null;
          initJoin();
        }
      });
    } else if (!joined) initJoin();
  });
  socket.on('disconnect', renderSensors);

  socket.on('pstate', (s) => {
    syncClock(s.serverNow);
    const prevScreen = base && base.screen;
    base = s;
    if (prevScreen !== s.screen && (s.screen === 'countdown')) { localVal = 0; pendSteps = 0; pendTaps = 0; pendPulls = 0; $('#balloon').dataset.pops = 0; $('#runHint').dataset.fin = '0'; }
    if (prevScreen === 'playing' && s.screen === 'result' && s.lastResult && me) {
      const tr = s.lastResult.teams.find((x) => x.id === me.team);
      if (tr && tr.place === 1) sfx('fanfare'); else sfx('ding');
    }
    if (joined) route();
  });
  socket.on('me', (m) => {
    syncClock(m.serverNow);
    me = m;
    const ev = playingEv();
    if (m.live && ev) localVal = m.live.value + (ev === 'run' ? pendSteps : ev === 'tap' ? pendTaps : ev === 'tug' ? pendPulls : 0); // 서버 값이 기준
    if (joined) route();
  });
  socket.on('kicked', () => {
    localStorage.removeItem('pp:' + code);
    token = null; joined = false;
    message('🙇', '진행자가 퇴장 처리했어요', '다시 참가하려면 아래 버튼을 눌러 주세요.');
  });
  socket.on('replaced', () => {
    joined = false;
    message('📱', '다른 창에서 접속했어요', '이 화면은 더 이상 사용되지 않아요.');
  });

  function message(icon, title, body) {
    $('#msgIcon').textContent = icon;
    $('#msgTitle').textContent = title;
    $('#msgBody').textContent = body;
    document.body.classList.remove('shake');
    show('msg');
  }
  $('#msgBtn').onclick = () => location.reload();

  // ---------------- 화면 라우팅 ----------------
  let lastRoute = '';
  function route() {
    if (!base || !me) return;
    const scr = base.screen;
    const inGame = (scr === 'countdown' || scr === 'playing') && base.current;
    const key = inGame ? `${scr}:${base.current.event}:${me.spectating ? 's' : ''}` : 'wait';
    if (inGame) {
      show('ctrl');
      if (key !== lastRoute) setupCtrl();
      updateCtrlValue();
    } else {
      document.body.classList.remove('shake');
      show('wait');
      renderWait();
    }
    lastRoute = key;
  }

  function renderWait() {
    const t = teamOf(me.team);
    const av = $('#wAvatar');
    const sig = `${me.team}|${t.color}`;
    if (av.dataset.sig !== sig) { av.dataset.sig = sig; av.innerHTML = ''; av.appendChild(avatarImg(t.color, me.avatar, 110)); }
    $('#wName').textContent = me.name;
    $('#wTeam').textContent = `${t.name} · ${t.points}점`;
    $('#wTeam').style.background = t.color;
    $('#wTotal').textContent = `개인 ${me.total}점`;
    const last = $('#wLast');
    if (me.lastEvent && base.lastResult && (base.screen === 'result')) {
      const ev = base.events[me.lastEvent.event];
      const tr = base.lastResult.teams.find((x) => x.id === me.team);
      last.innerHTML = `<div class="muted" style="font-weight:700">${ev.icon} ${esc(ev.name)} 내 기록</div>
        <div style="font-size:30px;font-weight:900;margin:6px 0">${me.lastEvent.place <= 3 ? medal(me.lastEvent.place) + ' ' : ''}${me.lastEvent.place}위 <span class="muted" style="font-size:18px">/ ${me.lastEvent.of}명</span></div>
        <div style="font-weight:800">${esc(me.lastEvent.label)}</div>
        ${tr ? `<div class="muted" style="margin-top:6px">우리 팀 ${tr.place}위 · +${tr.points}점</div>` : ''}`;
      last.classList.remove('hidden');
    } else last.classList.add('hidden');
    $('#wAnn').textContent = base.announcement ? `📢 ${base.announcement}` : '';
    $('#wAnn').classList.toggle('hidden', !base.announcement);
    renderSensors();
  }

  function setupCtrl() {
    const ev = base.current.event;
    document.body.classList.toggle('shake', ev === 'run' || ev === 'tug'); // 흔드는 종목: 화면 스크롤·당기기 막기
    const def = base.events[ev];
    $('#cTitle').textContent = `${def.icon} ${def.name}`;
    $('#cDesc').textContent = def.desc;
    const counting = base.screen === 'countdown';
    $('#cCount').classList.toggle('hidden', !counting);
    $('#cRun').classList.toggle('hidden', counting || ev !== 'run');
    $('#cShout').classList.toggle('hidden', counting || ev !== 'shout');
    $('#cTap').classList.toggle('hidden', counting || ev !== 'tap' || me.spectating);
    $('#cTug').classList.toggle('hidden', counting || ev !== 'tug' || me.spectating);
    $('#cBalloon').classList.toggle('hidden', counting || ev !== 'balloon');
    $('#cOx').classList.toggle('hidden', counting || ev !== 'ox');
    $('#cSpect').classList.toggle('hidden', !me.spectating);
    if (me.spectating) $('#cCount').classList.add('hidden');
    if (!counting) {
      if (navigator.vibrate) navigator.vibrate([80, 40, 80]);
      $('#runTap').classList.toggle('hidden', motionSeen);
      $('#tugTap').classList.toggle('hidden', motionSeen);
      document.querySelectorAll('.micFix').forEach((b) => b.classList.toggle('hidden', !(micOk === false || (audioCtx && audioCtx.state !== 'running'))));
      if (audioCtx && audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
    }
    document.body.style.background = '';
    const t = teamOf(me.team);
    $('#runProg').style.background = t.color;
  }

  function updateCtrlValue() {
    if (!base || !base.current) return;
    const ev = base.current.event;
    if (ev === 'run') {
      $('#runVal').textContent = Math.floor(localVal);
      $('#runProg').style.width = localVal + '%';
      if (me && me.live && me.live.finished) {
        if ($('#runHint').dataset.fin !== '1') { $('#runHint').dataset.fin = '1'; sfx('chime'); }
        $('#runHint').textContent = '🏁 완주! 팀원을 응원하세요!';
      }
      else $('#runHint').textContent = '팔을 앞뒤로 흔들며 제자리 달리기!';
    } else if (ev === 'tug') {
      $('#tugVal').textContent = Math.floor(localVal);
      const tg = me && me.live && me.live.tug;
      if (tg) {
        // 내 팀이 왼쪽: pos +1 = 우리 승리 → 표식이 왼쪽으로
        $('#tugMark').style.left = 50 - tg.pos * 38 + '%';
        $('#tugMe').textContent = `◀ ${teamOf(me.team).name}`;
        $('#tugOpp').textContent = `${teamOf(tg.opp).name} ▶`;
        if (tg.won !== null && $('#tugMsg').dataset.done !== '1') { $('#tugMsg').dataset.done = '1'; sfx(tg.won ? 'fanfare' : 'ding'); }
        if (tg.won === null) $('#tugMsg').dataset.done = '0';
        $('#tugMsg').textContent = tg.won === true ? '🏆 승리! 버텨냈어요!' : tg.won === false ? '😭 아쉽게 졌어요' :
          tg.pos > 0.15 ? '좋아요! 계속 당겨!' : tg.pos < -0.15 ? '밀리고 있어요! 더 세게!' : '팽팽해요! 당겨!';
      }
    } else if (ev === 'ox') {
      renderOx();
    } else if (ev === 'balloon') {
      const pops = Math.floor(localVal), frac = localVal - pops;
      const el = $('#balloon');
      if (Number(el.dataset.pops || 0) < pops) { el.textContent = '💥'; el.classList.add('pop'); if (navigator.vibrate) navigator.vibrate(60); setTimeout(() => { el.textContent = '🎈'; el.classList.remove('pop'); }, 350); }
      el.dataset.pops = pops;
      el.style.fontSize = 60 + frac * 160 + 'px';
      $('#popVal').textContent = pops;
      $('#balloonProg').style.width = frac * 100 + '%';
    } else if (ev === 'tap') $('#tapVal').textContent = Math.floor(localVal);
    else if (ev === 'shout') $('#shoutVal').textContent = localVal.toFixed(1);
  }

  // 카운트다운·타이머·마이크 미터 애니메이션
  function loop() {
    if (base && base.current && (base.screen === 'countdown' || base.screen === 'playing')) {
      const n = now();
      if (base.screen === 'countdown') {
        const left = base.current.startAt - n;
        const txt = String(left > 3000 ? '준비' : left > 0 ? Math.ceil(left / 1000) : 'GO!');
        if ($('#cNum').textContent !== txt) { if (txt === 'GO!') sfx('go'); else if (txt !== '준비') sfx('beep'); }
        $('#cNum').textContent = txt;
        $('#ctrlTimer').textContent = '';
      } else {
        const q = base.current.event === 'ox' && me && me.live && me.live.quiz;
        $('#ctrlTimer').textContent = q ? (q.phase === 'q' ? `⏱ ${Math.max(0, (q.phaseEnd - n) / 1000).toFixed(1)}초` : '정답 공개 중')
          : `⏱ ${Math.max(0, (base.current.endAt - n) / 1000).toFixed(1)}초`;
        if (base.current.event === 'balloon') updateCtrlValue();
        if (base.current.event === 'shout') {
          const lv = analyser ? micLevel() : 0;
          $('#meter').style.transform = `scale(${0.8 + lv * 0.9})`;
          $('#shoutLvl').style.width = lv * 100 + '%';
          updateCtrlValue();
        }
      }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  $('#reprep').onclick = () => prep();

})();
