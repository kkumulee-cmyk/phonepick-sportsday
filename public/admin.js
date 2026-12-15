/* 관리자 콘솔 */
(() => {
  const { $, esc, now, syncClock } = PP;
  const socket = io();
  let auth = JSON.parse(localStorage.getItem('pp:admin') || 'null'); // {code, adminToken}
  let S = null, live = null;

  const toast = (msg) => {
    const t = $('#toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 1800);
  };
  const act = (type, data = {}) => socket.emit('admin:action', { type, ...data }, (r) => { if (!r || !r.ok) toast((r && r.error) || '처리하지 못했어요'); });
  const confirmAct = (msg, type, data) => { if (confirm(msg)) act(type, data); };

  // ---- 로그인 ----
  function enter(r) {
    if (!r.ok) { $('#loginErr').textContent = r.error; localStorage.removeItem('pp:admin'); auth = null; return; }
    auth = { code: r.code, adminToken: r.adminToken };
    localStorage.setItem('pp:admin', JSON.stringify(auth));
    $('#login').classList.add('hidden');
    $('#console').classList.remove('hidden');
  }
  $('#createBtn').onclick = () => socket.emit('admin:create', { pin: $('#newPin').value.trim() }, enter);
  $('#joinBtn').onclick = () => socket.emit('admin:join', { code: $('#joinCode').value.trim(), pin: $('#joinPin').value.trim() }, enter);
  socket.on('connect', () => { if (auth) socket.emit('admin:join', auth, enter); });
  $('#logout').onclick = () => { if (confirm('관리자 화면에서 나갈까요? (방은 유지돼요)')) { localStorage.removeItem('pp:admin'); location.reload(); } };

  // ---- 상단 버튼 ----
  const joinBase = () => S.settings.publicUrl || (/^(localhost|127\.)/.test(location.hostname) && S.lanUrl ? S.lanUrl : location.origin);
  $('#openDisplay').onclick = () => window.open(`/display.html?room=${S.code}`, 'pp-display', 'width=1280,height=720');
  $('#copyLink').onclick = async () => {
    const url = `${joinBase()}/play.html?room=${S.code}`;
    try { await navigator.clipboard.writeText(url); toast('복사했어요: ' + url); } catch { prompt('참가 링크', url); }
  };
  $('#printQr').onclick = () => window.open(`/print.html?base=${encodeURIComponent(joinBase())}&code=${S.code}&short=${encodeURIComponent(S.settings.shortLink || '')}`, '_blank');
  $('#bigQrBtn').onclick = () => act('bigQr', { on: !S.settings.bigQr });
  $('#featureBtn').onclick = () => act('feature');
  $('#exportCsv').onclick = () => (location.href = `/api/rooms/${S.code}/export.csv?token=${encodeURIComponent(auth.adminToken)}`);

  // ---- 진행 ----
  $('#stopBtn').onclick = () => confirmAct('지금 경기를 끝내고 현재 기록으로 채점할까요?', 'stop');
  $('#cancelBtn').onclick = () => confirmAct('경기를 취소할까요? (점수가 반영되지 않아요)', 'cancel');
  $('#screens').querySelectorAll('button').forEach((b) => (b.onclick = () => act('screen', { screen: b.dataset.s })));
  $('#annSend').onclick = () => act('announce', { text: $('#annText').value });
  $('#annText').onkeydown = (e) => e.key === 'Enter' && $('#annSend').click();
  $('#annClear').onclick = () => { $('#annText').value = ''; act('announce', { text: '' }); };

  // ---- 사운드 ----
  const sendSound = () => act('settings', { sound: {
    bgm: $('#sBgm').checked, sfx: $('#sSfx').checked, bgmVol: Number($('#sBgmVol').value), sfxVol: Number($('#sSfxVol').value),
  } });
  ['#sBgm', '#sSfx', '#sBgmVol', '#sSfxVol'].forEach((id) => ($(id).onchange = sendSound));
  document.querySelectorAll('[data-sfx]').forEach((b) => (b.onclick = () => act('sfx', { name: b.dataset.sfx })));

  // ---- 설정 ----
  $('#maxSave').onclick = () => act('settings', { maxPlayers: Number($('#maxPlayers').value) });
  $('#teamCount').onchange = (e) => act('settings', { teamCount: Number(e.target.value) });
  $('#locked').onchange = (e) => act('settings', { locked: e.target.checked });
  $('#urlSave').onclick = () => act('settings', { publicUrl: $('#publicUrl').value });
  $('#shortSave').onclick = () => act('settings', { shortLink: $('#shortLink').value });
  $('#balanceBtn').onclick = () => confirmAct('모든 참가자를 팀에 골고루 다시 나눌까요?', 'balance');
  $('#bot10').onclick = () => act('addBots', { n: 10 });
  $('#bot40').onclick = () => act('addBots', { n: 40 });
  $('#botDel').onclick = () => act('removeBots');
  $('#offDel').onclick = () => confirmAct('연결이 끊긴 참가자를 목록에서 지울까요?', 'removeOffline');
  $('#resetBtn').onclick = () => confirmAct('모든 팀/개인 점수와 경기 기록을 지울까요?', 'resetScores');
  $('#pSearch').oninput = () => renderPlayers();

  // ---- 상태 수신 ----
  socket.on('state', (s) => {
    syncClock(s.serverNow);
    S = s;
    if (s.screen !== 'playing') live = null;
    render();
  });
  socket.on('live', (l) => { syncClock(l.serverNow); live = l; renderLive(); });

  const SCREEN_NAMES = { lobby: '대기실', countdown: '카운트다운', playing: '경기 중', result: '결과', standings: '종합 순위', podium: '시상식' };
  function render() {
    const busy = !!S.current;
    $('#hCode').textContent = S.code;
    const hs = $('#hScreen');
    hs.textContent = SCREEN_NAMES[S.screen] + (busy ? ` · ${S.events[S.current.event].name}` : '');
    hs.classList.toggle('live', busy);
    const online = S.players.filter((p) => p.connected).length;
    $('#hCount').textContent = `접속 ${online} / 등록 ${S.players.length} / 최대 ${S.settings.maxPlayers}`;

    // 종목
    const doneCount = {};
    S.history.forEach((h) => (doneCount[h.event] = (doneCount[h.event] || 0) + 1));
    const evs = $('#evs');
    if (!evs.dataset.built) {
      evs.dataset.built = 1;
      evs.innerHTML = Object.entries(S.events).map(([k, e]) => `
        <div class="ev"><div><b>${e.icon} ${esc(e.name)}</b><div class="done" data-done="${k}"></div></div>
          <input type="number" min="5" max="180" value="${e.duration}" data-dur="${k}" title="경기 시간(초)">
          <button class="primary" data-start="${k}">▶ 시작</button>
          ${k === 'tug' ? `<div class="tugOpt" style="grid-column:1/-1">
            <label class="switch small" id="allPairsWrap"><input type="checkbox" id="allPairs" checked> 모든 팀 짝지어 동시 진행 <span class="muted" id="pairsTxt"></span></label>
            <div class="row" id="vsRow"><select id="teamA"></select><b>VS</b><select id="teamB"></select></div></div>` : ''}
          ${k === 'ox' ? `<div class="tugOpt" style="grid-column:1/-1">
            <div class="row small"><span class="muted">위 숫자 = 문제당 초</span><span class="grow"></span>
              출제 <input type="number" id="oxCount" min="1" style="width:64px;padding:6px"> / <span id="oxTotal">0</span>문제</div>
            <div class="row small">
              <label class="switch"><input type="checkbox" id="oxSurvival"> 🔥 서바이벌 (틀리면 탈락)</label>
              <label class="switch"><input type="checkbox" id="oxRandom" checked> 🔀 무작위 출제 (중복 없이)</label>
              <span class="grow"></span><button id="oxEdit" class="small">✏️ 문제 편집</button>
            </div>
            <div class="row small"><span class="muted" id="oxUnused"></span><span class="grow"></span><button id="oxReset" class="small">↺ 출제 기록 초기화</button></div>
            <div id="oxEditor" class="hidden" style="display:flex;flex-direction:column;gap:6px">
              <textarea id="oxText" rows="10" spellcheck="false" style="width:100%;resize:vertical;font-size:13px;line-height:1.5;background:rgba(0,0,0,.3);border:1px solid var(--line);border-radius:10px;padding:10px;color:inherit;font-family:inherit"></textarea>
              <div class="muted small">한 줄에 한 문제: <b>O 문제내용</b> 또는 <b>X 문제내용</b>, 해설은 <b>// 해설</b> (선택)</div>
              <div class="row"><button class="primary small" id="oxSave">저장</button><button class="small" id="oxCancel">닫기</button><span class="small" id="oxSaveMsg"></span></div>
            </div></div>` : ''}</div>`).join('');
      evs.querySelectorAll('[data-start]').forEach((b) => (b.onclick = () => {
        const k = b.dataset.start;
        const extra = k === 'tug' ? tugOpts() : k === 'ox' ? oxOpts() : {};
        if (extra === null) return;
        act('start', { event: k, duration: Number(evs.querySelector(`[data-dur="${k}"]`).value), ...extra });
      }));
    }
    evs.querySelectorAll('[data-start]').forEach((b) => (b.disabled = busy));
    renderTugOpts();
    renderOxOpts();
    evs.querySelectorAll('[data-done]').forEach((d) => (d.textContent = doneCount[d.dataset.done] ? `✔ ${doneCount[d.dataset.done]}회 진행` : '초당 입력 제한 · 팀 평균으로 채점'));
    $('#stopBtn').disabled = !busy;
    $('#cancelBtn').disabled = !busy;
    $('#screens').querySelectorAll('button').forEach((b) => { b.disabled = busy; b.classList.toggle('on', b.dataset.s === S.screen); });
    $('#bigQrBtn').classList.toggle('on', !!S.settings.bigQr);
    $('#bigQrBtn').textContent = S.settings.bigQr ? '📱 QR 크게 보기 끄기' : '📱 QR 크게 보기 (입장 안내)';
    $('#goState').innerHTML = S.featured
      ? '✅ 인쇄용 고정 QR(<b>/go</b>)이 <b>이 방</b>으로 연결돼 있어요'
      : `⚠️ 인쇄용 고정 QR이 ${S.featuredCode ? `다른 방(${S.featuredCode})에` : '어느 방에도 안'} 연결돼 있어요`;
    $('#featureBtn').classList.toggle('hidden', !!S.featured);
    if (document.activeElement !== $('#annText') && !$('#annText').value) $('#annText').value = S.announcement;

    // 팀
    const teamsEl = $('#teams');
    const focused = document.activeElement && document.activeElement.dataset.rename;
    if (!focused) {
      teamsEl.innerHTML = S.teams.map((t) => `
        <div class="team"><span class="dot" style="background:${t.color}"></span>
          <input value="${esc(t.name)}" data-rename="${t.id}" maxlength="12">
          <span class="muted small">${t.count}명</span>
          <span class="pts">${t.points}점</span>
          <span class="row" style="gap:4px"><button data-b="${t.id}" data-d="-10">−10</button><button data-b="${t.id}" data-d="10">+10</button></span></div>`).join('');
      teamsEl.querySelectorAll('[data-rename]').forEach((i) => {
        i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); };
        i.onchange = () => act('renameTeam', { team: Number(i.dataset.rename), name: i.value });
      });
      teamsEl.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => act('bonus', { team: Number(b.dataset.b), delta: Number(b.dataset.d) })));
    }
    $('#balanceBtn').disabled = busy;

    // 설정
    if (document.activeElement !== $('#maxPlayers')) $('#maxPlayers').value = S.settings.maxPlayers;
    $('#teamCount').value = String(S.settings.teamCount);
    $('#teamCount').disabled = busy;
    $('#locked').checked = S.settings.locked;
    const snd = S.settings.sound || {};
    $('#sBgm').checked = !!snd.bgm; $('#sSfx').checked = !!snd.sfx;
    if (document.activeElement !== $('#sBgmVol')) $('#sBgmVol').value = snd.bgmVol;
    if (document.activeElement !== $('#sSfxVol')) $('#sSfxVol').value = snd.sfxVol;
    if (document.activeElement !== $('#publicUrl')) $('#publicUrl').value = S.settings.publicUrl || '';
    if (document.activeElement !== $('#shortLink')) $('#shortLink').value = S.settings.shortLink || '';
    $('#urlHint').innerHTML = `QR에 들어가는 주소: <b>${esc(joinBase())}/play.html?room=${S.code}</b><br>
      ⚠️ 폰의 동작 센서·마이크는 <b>https</b> 주소에서만 동작해요. 배포 주소나 터널(https) 주소를 입력하세요.`;

    renderPlayers();
    if (!busy) $('#liveTimer').textContent = '';
  }

  // OX 퀴즈 설정
  let oxCountTouched = false;
  function renderOxOpts() {
    const total = (S.quiz && S.quiz.count) || 0;
    $('#oxTotal').textContent = total;
    const c = $('#oxCount');
    c.max = total;
    if (!oxCountTouched || Number(c.value) > total || !c.value) c.value = Math.min(10, total);
    const unused = S.quiz.unused ?? total;
    $('#oxUnused').textContent = $('#oxRandom').checked
      ? `아직 안 나온 문제 ${unused}개${unused < Number(c.value) ? ' · 다음 판에 한 바퀴 돌고 기록이 초기화돼요' : ''}`
      : '순서대로 출제 (무작위 끔)';
    if ($('#oxEditor').classList.contains('hidden')) $('#oxText').value = (S.quiz && S.quiz.text) || '';
  }
  function oxOpts() {
    if (!S.quiz || !S.quiz.count) { toast('OX 문제를 먼저 입력해 주세요'); return null; }
    return { count: Number($('#oxCount').value), survival: $('#oxSurvival').checked, random: $('#oxRandom').checked };
  }
  document.addEventListener('input', (e) => { if (e.target.id === 'oxCount') oxCountTouched = true; });
  document.addEventListener('change', (e) => { if (e.target.id === 'oxRandom' && S) renderOxOpts(); });
  document.addEventListener('click', (e) => {
    const id = e.target.id;
    if (id === 'oxReset') { if (confirm('이 방의 출제 기록을 지울까요? 이미 낸 문제도 다시 나올 수 있어요.')) act('quizReset'); }
    if (id === 'oxEdit') { $('#oxEditor').classList.toggle('hidden'); $('#oxSaveMsg').textContent = ''; }
    if (id === 'oxCancel') { $('#oxEditor').classList.add('hidden'); renderOxOpts(); }
    if (id === 'oxSave') {
      socket.emit('admin:action', { type: 'quizSet', text: $('#oxText').value }, (r) => {
        $('#oxSaveMsg').textContent = r && r.ok ? `✅ ${r.count}문제 저장됨` : `⚠️ ${(r && r.error) || '저장 실패'}`;
        $('#oxSaveMsg').style.color = r && r.ok ? 'var(--accent)' : 'var(--danger)';
        if (r && r.ok) { oxCountTouched = false; setTimeout(() => $('#oxEditor').classList.add('hidden'), 900); }
      });
    }
  });

  // 줄다리기 대진
  function renderTugOpts() {
    const even = S.settings.teamCount % 2 === 0;
    const pairs = [];
    for (let i = 0; i + 1 < S.teams.length; i += 2) pairs.push(`${S.teams[i].name} vs ${S.teams[i + 1].name}`);
    $('#allPairsWrap').classList.toggle('hidden', !even || S.teams.length < 4);
    $('#pairsTxt').textContent = pairs.length ? `(${pairs.join(', ')})` : '';
    const useAll = even && S.teams.length >= 4 && $('#allPairs').checked;
    $('#vsRow').classList.toggle('hidden', useAll);
    for (const [id, def] of [['#teamA', 0], ['#teamB', 1]]) {
      const sel = $(id);
      if (document.activeElement === sel) continue;
      const cur = sel.value === '' ? def : Number(sel.value);
      sel.innerHTML = S.teams.map((t) => `<option value="${t.id}" ${t.id === cur ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
    }
  }
  function tugOpts() {
    const even = S.settings.teamCount % 2 === 0 && S.teams.length >= 4;
    if (even && $('#allPairs').checked) return { allPairs: true };
    const a = Number($('#teamA').value), b = Number($('#teamB').value);
    if (a === b) { toast('서로 다른 두 팀을 골라 주세요'); return null; }
    return { teamA: a, teamB: b };
  }
  document.addEventListener('change', (e) => { if (e.target.id === 'allPairs' && S) renderTugOpts(); });

  function renderPlayers() {
    if (!S) return;
    const q = $('#pSearch').value.trim();
    const list = S.players.filter((p) => !q || p.name.includes(q)).sort((a, b) => a.team - b.team || a.name.localeCompare(b.name, 'ko'));
    const bots = S.players.filter((p) => p.bot).length;
    $('#pSummary').textContent = `${S.players.length}명${bots ? ` (봇 ${bots})` : ''}`;
    const opts = (sel) => S.teams.map((t) => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
    // 선택 상자를 조작 중이면 다시 그리지 않음
    if (document.activeElement && document.activeElement.dataset.move) return;
    $('#pBody').innerHTML = list.map((p) => `
      <tr><td title="${p.connected ? '접속 중' : '연결 끊김'}">${p.bot ? '🤖' : p.connected ? '🟢' : '🔴'}</td>
        <td>${esc(p.name)}${p.rejoins ? ` <span class="muted small" title="다시 접속한 횟수 (새로고침·끊김)">🔄${p.rejoins}</span>` : ''}</td>
        <td><select data-move="${p.id}">${opts(p.team)}</select></td>
        <td style="text-align:right">${p.total}</td>
        <td style="text-align:right"><button class="danger" data-kick="${p.id}">강퇴</button></td></tr>`).join('') ||
      `<tr><td colspan="5" class="muted" style="padding:20px;text-align:center">아직 참가자가 없어요. 메인 스크린의 QR로 입장하거나 봇을 추가해 보세요.</td></tr>`;
    $('#pBody').querySelectorAll('[data-move]').forEach((s) => (s.onchange = () => { act('move', { playerId: s.dataset.move, team: Number(s.value) }); s.blur(); }));
    $('#pBody').querySelectorAll('[data-kick]').forEach((b) => (b.onclick = () => {
      const p = S.players.find((x) => x.id === b.dataset.kick);
      confirmAct(`${p ? p.name : ''} 님을 강퇴할까요?`, 'kick', { playerId: b.dataset.kick });
    }));
  }

  function renderLive() {
    if (!S || !live) return;
    const unit = S.events[live.event].unit;
    const max = Math.max(1, ...live.teams.map((t) => t.score));
    $('#liveBox').innerHTML = [...live.teams].sort((a, b) => b.score - a.score).map((t) => {
      const tm = S.teams.find((x) => x.id === t.id) || { color: '#888', name: '-' };
      return `<div class="lt"><span>${esc(tm.name)} <span class="muted small">${t.n}명</span></span>
        <span class="t"><i style="width:${(t.score / max) * 100}%;background:${tm.color}"></i></span>
        <span style="text-align:right">${t.score}${unit}</span></div>`;
    }).join('');
    $('#liveTimer').textContent = `남은 시간 ${Math.max(0, (live.endAt - now()) / 1000).toFixed(1)}초`;
  }
})();
