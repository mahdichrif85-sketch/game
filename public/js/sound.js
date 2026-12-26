// ============================================================================
// لعبة مريم 👑💖 — Synthesized Cute & Dramatic Sound Effects + Confetti
// ============================================================================

let audioCtx = null;
let muted = false;

function getCtx() {
  if (muted) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration = 0.12, type = 'sine', gainPeak = 0.12, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const sfx = {
  isMuted() {
    return muted;
  },
  toggleMute() {
    muted = !muted;
    if (!muted) this.pop();
    return muted;
  },
  pop() {
    playTone(540, 0.09, 'sine', 0.1);
    playTone(720, 0.08, 'triangle', 0.07, 0.03);
  },
  tick() {
    playTone(880, 0.035, 'triangle', 0.07);
  },
  slam() {
    playTone(220, 0.16, 'triangle', 0.14);
    playTone(440, 0.18, 'sine', 0.11, 0.03);
    playTone(659.25, 0.22, 'sine', 0.1, 0.07);
  },
  reverse() {
    [440, 587.33, 783.99, 1046.5, 783.99, 1174.66].forEach((f, idx) => {
      playTone(f, 0.12, 'triangle', 0.11, idx * 0.045);
    });
  },
  alarm() {
    playTone(310, 0.14, 'sawtooth', 0.07);
    playTone(250, 0.14, 'sawtooth', 0.07, 0.15);
    playTone(310, 0.16, 'sawtooth', 0.07, 0.3);
  },
  levelUp() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
      playTone(f, 0.24, 'triangle', 0.11, idx * 0.065);
    });
  },
  react() {
    playTone(660, 0.1, 'sine', 0.09);
    playTone(880, 0.12, 'sine', 0.08, 0.05);
  },
  chat() {
    playTone(587, 0.09, 'triangle', 0.08);
    playTone(784, 0.11, 'sine', 0.07, 0.05);
  },
  flip() {
    playTone(420, 0.08, 'sine', 0.08);
    playTone(620, 0.1, 'triangle', 0.07, 0.04);
  },
  drop() {
    playTone(340, 0.07, 'sine', 0.12);
    playTone(260, 0.11, 'triangle', 0.1, 0.05);
  },
  nudge() {
    playTone(523, 0.1, 'sine', 0.12);
    playTone(659, 0.1, 'sine', 0.12, 0.11);
    playTone(784, 0.16, 'sine', 0.12, 0.22);
  },
  match() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      playTone(f, 0.22, 'triangle', 0.11, idx * 0.07);
    });
  },
  win() {
    [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((f, idx) => {
      playTone(f, 0.26, 'sine', 0.12, idx * 0.08);
    });
  },
  soft() {
    playTone(392, 0.14, 'sine', 0.08);
    playTone(349, 0.16, 'sine', 0.07, 0.08);
  },
  puckHit(intensity = 0.7) {
    const clamped = Math.max(0.25, Math.min(1.4, intensity));
    const baseFreq = 260 + clamped * 240;
    playTone(baseFreq, 0.055, 'triangle', Math.min(0.16, 0.08 + clamped * 0.05));
    playTone(baseFreq * 1.9, 0.032, 'sine', Math.min(0.1, 0.04 + clamped * 0.03), 0.008);
  },
  wallBounce() {
    playTone(460, 0.04, 'sine', 0.065);
    playTone(690, 0.03, 'triangle', 0.04, 0.01);
  },
  postDing() {
    playTone(1180, 0.14, 'sine', 0.11);
    playTone(1760, 0.11, 'triangle', 0.07, 0.02);
  },
  goal() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
      playTone(f, 0.2, 'triangle', 0.13, idx * 0.055);
    });
  },
  powerup() {
    [659.25, 880, 1174.66, 1567.98].forEach((f, idx) => {
      playTone(f, 0.14, 'sine', 0.1, idx * 0.045);
    });
  },
  bladeSwipe() {
    const ctx = getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.07);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.05, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  },
  fruitSplat(comboLevel = 1) {
    const step = Math.min(8, Math.max(1, comboLevel));
    const base = 420 * Math.pow(1.09, step - 1);
    playTone(base, 0.085, 'triangle', 0.12);
    playTone(base * 1.5, 0.075, 'sine', 0.09, 0.02);
  },
  comboFanfare(count = 3) {
    const notes = count >= 5
      ? [587.33, 783.99, 987.77, 1174.66, 1567.98]
      : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      playTone(f, 0.15, 'triangle', 0.11, idx * 0.04);
    });
  },
  bombPoof() {
    playTone(170, 0.22, 'sawtooth', 0.13);
    playTone(115, 0.28, 'triangle', 0.12, 0.05);
    playTone(80, 0.3, 'sine', 0.1, 0.11);
  },
  frenzyStart() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, idx) => {
      playTone(f, 0.2, 'sine', 0.11, idx * 0.05);
    });
  },
};

// ==================== Floating Emoji Reactions ====================
export function spawnFloatingEmoji(emoji, count = 3) {
  const layer = document.getElementById('floating-reactions');
  if (!layer) return;

  for (let i = 0; i < count; i++) {
    const el = document.createElement('span');
    el.className = 'float-emoji';
    el.textContent = emoji;
    const leftPct = 15 + Math.random() * 70;
    const drift = (Math.random() - 0.5) * 90;
    el.style.left = `${leftPct}%`;
    el.style.setProperty('--drift-x', `${drift.toFixed(0)}px`);
    el.style.animationDelay = `${i * 0.11}s`;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 2700);
  }
}

// ==================== Pastel Confetti Burst ====================
let confettiParticles = [];
let confettiRunning = false;

export function launchConfetti(burstCount = 55) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.getElementById('confetti-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const colors = ['#FF8FAB', '#B49EF8', '#6FD3B8', '#FFCF66', '#FFAD87', '#7EC8E3'];
  for (let i = 0; i < burstCount; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.4;
    const speed = 5 + Math.random() * 8;
    confettiParticles.push({
      x: canvas.width * (0.25 + Math.random() * 0.5),
      y: canvas.height * 0.58,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      size: 6 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      color: colors[i % colors.length],
      life: 1,
    });
  }

  if (confettiRunning) return;
  confettiRunning = true;

  function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    confettiParticles = confettiParticles.filter((p) => p.life > 0.02);
    for (const p of confettiParticles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.22;
      p.vx *= 0.99;
      p.rot += p.vrot;
      p.life -= 0.014;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      ctx.restore();
    }
    if (confettiParticles.length > 0) {
      requestAnimationFrame(tick);
    } else {
      confettiRunning = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
  requestAnimationFrame(tick);
}

// ==================== Toast Helper ====================
export function showToast(message) {
  const box = document.getElementById('toast-container');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-8px)';
    el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3100);
}
