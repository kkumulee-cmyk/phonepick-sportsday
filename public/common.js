/* 공통 유틸 — 세 화면이 함께 씀 */
window.PP = (() => {
  const SKINS = ['#ffd9b8', '#f3c39b', '#d9a274', '#a86f48'];
  const HAIRS = ['#2b2118', '#5a3a22', '#111', '#8a5a2b', '#c9a227'];

  let offset = 0; // serverNow - Date.now()
  const syncClock = (serverNow) => {
    if (!serverNow) return;
    const o = serverNow - Date.now();
    offset = offset === 0 ? o : offset * 0.7 + o * 0.3;
  };
  const now = () => Date.now() + offset;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);

  /** 캔버스에 작은 캐릭터 그리기. (x, y)는 발 위치 */
  function drawAvatar(ctx, x, y, s, color, avatar = {}, phase = 0, label = '', dim = false) {
    const skin = SKINS[avatar.skin || 0];
    const hair = HAIRS[avatar.hair || 0];
    const bob = Math.sin(phase) * s * 0.06;
    const leg = Math.sin(phase) * s * 0.12;
    ctx.save();
    if (dim) ctx.globalAlpha = 0.35;
    // 그림자
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.32, s * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    // 다리
    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = s * 0.1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - s * 0.1, y - s * 0.32 + bob); ctx.lineTo(x - s * 0.1 + leg, y - s * 0.04);
    ctx.moveTo(x + s * 0.1, y - s * 0.32 + bob); ctx.lineTo(x + s * 0.1 - leg, y - s * 0.04);
    ctx.stroke();
    // 몸 (팀 유니폼)
    ctx.fillStyle = color;
    roundRect(ctx, x - s * 0.22, y - s * 0.68 + bob, s * 0.44, s * 0.4, s * 0.12);
    ctx.fill();
    // 머리
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(x, y - s * 0.86 + bob, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
    // 머리카락
    ctx.fillStyle = hair;
    ctx.beginPath();
    ctx.arc(x, y - s * 0.9 + bob, s * 0.22, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();
    // 눈
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(x - s * 0.07, y - s * 0.85 + bob, s * 0.025, 0, Math.PI * 2);
    ctx.arc(x + s * 0.07, y - s * 0.85 + bob, s * 0.025, 0, Math.PI * 2);
    ctx.fill();
    // 이름표
    if (label) {
      ctx.font = `700 ${Math.max(10, s * 0.2)}px Pretendard, system-ui, sans-serif`;
      const w = ctx.measureText(label).width + 10;
      ctx.fillStyle = 'rgba(8,15,40,.78)';
      roundRect(ctx, x - w / 2, y + s * 0.04, w, s * 0.26, s * 0.08);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y + s * 0.17);
    }
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** 아바타 한 명을 작은 캔버스 이미지로 (DOM용) */
  function avatarImg(color, avatar, size = 64) {
    const c = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    c.width = size * dpr; c.height = size * dpr;
    c.style.width = size + 'px'; c.style.height = size + 'px';
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    drawAvatar(ctx, size / 2, size * 0.95, size * 0.9, color, avatar, 0);
    return c;
  }

  function fitCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: r.width, h: r.height };
  }

  function confetti(container, n = 120) {
    const colors = ['#5eead4', '#fde047', '#f472b6', '#60a5fa', '#a78bfa', '#fb923c'];
    for (let i = 0; i < n; i++) {
      const d = document.createElement('i');
      d.className = 'confetti';
      d.style.left = Math.random() * 100 + '%';
      d.style.background = colors[i % colors.length];
      d.style.animationDelay = Math.random() * 2 + 's';
      d.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
      d.style.transform = `rotate(${Math.random() * 360}deg)`;
      container.appendChild(d);
      setTimeout(() => d.remove(), 7000);
    }
  }

  const medal = (place) => ['🥇', '🥈', '🥉'][place - 1] || `${place}위`;

  return { syncClock, now, esc, $, drawAvatar, avatarImg, fitCanvas, roundRect, confetti, medal };
})();
