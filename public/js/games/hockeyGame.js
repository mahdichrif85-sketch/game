// ============================================================================
// لعبة Meriem 👑💖 — Game 7: Star Air Hockey (هوكي النجوم السريع)
// Dual-perspective 60fps Canvas Arcade PvP + Magic Power-Up Orbs + 4G Sync
// ============================================================================

import { sfx, launchConfetti, spawnFloatingEmoji, showToast } from '../sound.js';

const W = 400;
const H = 600;
const PAD = 12;
const GOAL_W = 156;
const GOAL_LEFT = (W - GOAL_W) / 2;
const GOAL_RIGHT = (W + GOAL_W) / 2;
const POST_R = 7;
const CORNER_R = 44;

const PUCK_R = 19;
const MALLET_R = 32;
const BIG_MALLET_R = 45;
const SMALL_MALLET_R = 23;

const SPEED_PRESETS = {
  chill: {
    label: '🌸 مريح',
    maxPuck: 650,
    hitBoost: 1.04,
    friction: 0.992,
    serveSpeed: 280,
    aiSpeed: 310,
    aiMistake: 0.24,
  },
  normal: {
    label: '⚡ حماسي',
    maxPuck: 840,
    hitBoost: 1.16,
    friction: 0.9948,
    serveSpeed: 350,
    aiSpeed: 420,
    aiMistake: 0.14,
  },
  turbo: {
    label: '🔥 صاروخي',
    maxPuck: 1060,
    hitBoost: 1.26,
    friction: 0.9968,
    serveSpeed: 430,
    aiSpeed: 530,
    aiMistake: 0.08,
  },
};

const ORB_DEFS = [
  { kind: 'big', icon: '🛡️', label: 'مضرب عملاق!', color: '#6fd3b8', glow: 'rgba(111, 211, 184, 0.5)' },
  { kind: 'fire', icon: '🔥', label: 'كرة نارية!', color: '#ff7aa2', glow: 'rgba(255, 122, 162, 0.55)' },
  { kind: 'double', icon: '⭐', label: 'هدف مضاعف ×2!', color: '#ffcf66', glow: 'rgba(255, 207, 102, 0.6)' },
  { kind: 'shrink', icon: '❄️', label: 'تصغير خصمك!', color: '#7ec8e3', glow: 'rgba(126, 200, 227, 0.55)' },
  { kind: 'turbo', icon: '⚡', label: 'دفعة صاروخية!', color: '#b49ef8', glow: 'rgba(180, 158, 248, 0.55)' },
];

const SNAP_INTERVAL_MS = 38; // ~26Hz lightweight 4G snapshots
const PAD_INTERVAL_MS = 32;  // ~31Hz guest paddle updates

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

export function createHockeyGame(ctx) {
  // DOM Refs
  const canvas = document.getElementById('hk-canvas');
  const ctx2d = canvas.getContext('2d');
  const arenaWrap = document.getElementById('hk-arena-wrap');
  const overlay = document.getElementById('hk-overlay');
  const overlayEmoji = document.getElementById('hk-overlay-emoji');
  const overlayTitle = document.getElementById('hk-overlay-title');
  const overlayDesc = document.getElementById('hk-overlay-desc');
  const btnStart = document.getElementById('btn-hk-start');
  const btnBackHub = document.getElementById('btn-hk-back-hub');
  const btnRestart = document.getElementById('btn-hk-restart');
  const settingsBar = document.getElementById('hk-settings-bar');

  const elTargetPill = document.getElementById('hk-target-pill');
  const elModePill = document.getElementById('hk-mode-pill');
  const elStatusPill = document.getElementById('hk-status-pill');
  const elRallyPill = document.getElementById('hk-rally-pill');
  const elMeAvatar = document.getElementById('hk-me-avatar');
  const elMeName = document.getElementById('hk-me-name');
  const elMeScore = document.getElementById('hk-me-score');
  const elMeBuff = document.getElementById('hk-me-buff');
  const elOpAvatar = document.getElementById('hk-op-avatar');
  const elOpName = document.getElementById('hk-op-name');
  const elOpScore = document.getElementById('hk-op-score');
  const elOpBuff = document.getElementById('hk-op-buff');
  const elSrLive = document.getElementById('hk-sr-live');

  // Match Settings & Lifecycle
  let isOpen = false;
  let rafId = null;
  let lastFrameMs = 0;
  let lastSnapSentMs = 0;
  let lastPadSentMs = 0;
  let lastSentPadX = -1;
  let lastSentPadY = -1;

  let mode = 'chaos';     // 'chaos' | 'classic'
  let speedKey = 'normal'; // 'chill' | 'normal' | 'turbo'
  let goalTarget = 7;      // 5 | 7 | 10

  // 'idle' | 'countdown' | 'playing' | 'goal_pause' | 'finished'
  let phase = 'idle';
  let phaseTimer = 0;
  let phaseEndMs = 0;
  let matchTime = 0;
  let rallyCount = 0;
  let serveTo = 0; // 0 = center random, 1 = p1 side, 2 = p2 side

  // Authoritative Logical Entities (Host = P1 bottom, Guest/AI = P2 top)
  const p1 = { x: W / 2, y: H - 96, tx: W / 2, ty: H - 96, vx: 0, vy: 0, r: MALLET_R };
  const p2 = { x: W / 2, y: 96, tx: W / 2, ty: 96, vx: 0, vy: 0, r: MALLET_R };
  const puck = { x: W / 2, y: H / 2, vx: 0, vy: 0, lastBy: 1 };

  // Guest interpolation target
  const netTarget = { px: W / 2, py: H / 2, vx: 0, vy: 0, hx: W / 2, hy: H - 96, hasSnap: false };

  let score1 = 0; // P1 (Host)
  let score2 = 0; // P2 (Guest / Bot)

  // Magic Orb & Active Buffs (Host authoritative, mirrored via snapshots)
  let orb = null; // { kind, x, y, r, pulse }
  let nextOrbCooldown = 6.0;
  const fx = {
    p1Big: 0,
    p2Big: 0,
    p1Small: 0,
    p2Small: 0,
    fire: 0,
    doubleGoal: 0,
  };

  // Visual Juice (Local per client!)
  let puckTrail = [];
  let particles = [];
  let rings = [];
  let floatTexts = [];
  let hitFlash = 0;

  // Input state
  let activePointerId = null;
  const keysDown = new Set();
  let dpr = 1;
  let palette = {};

  // ==================== Helpers ====================
  function isHostAuth() {
    return ctx.isDemo() || !ctx.isPartnerPresent() || ctx.getMyRole() === 'host';
  }

  function isGuestView() {
    return !ctx.isDemo() && ctx.isPartnerPresent() && ctx.getMyRole() === 'guest';
  }

  function isBotActive() {
    return ctx.isDemo() || !ctx.isPartnerPresent();
  }

  function announce(msg) {
    if (!elSrLive) return;
    elSrLive.textContent = msg;
    setTimeout(() => {
      if (elSrLive.textContent === msg) elSrLive.textContent = '';
    }, 1200);
  }

  function readThemePalette() {
    const cs = getComputedStyle(document.documentElement);
    const isDark = document.documentElement.getAttribute('data-theme') === 'twilight';
    const g = (v, fallback) => cs.getPropertyValue(v).trim() || fallback;
    palette = {
      isDark,
      rinkBg1: isDark ? '#27223e' : '#ffffff',
      rinkBg2: isDark ? '#1e1933' : '#fff5fa',
      lineColor: isDark ? 'rgba(194, 175, 255, 0.25)' : 'rgba(180, 158, 248, 0.34)',
      borderColor: g('--border-strong', '#ebbfd0'),
      p1: g('--p1-color', '#ff7aa2'),
      p1Shadow: g('--p1-shadow', '#e0527d'),
      p2: g('--p2-color', '#63cfba'),
      p2Shadow: g('--p2-shadow', '#38a692'),
      pink: g('--pink', '#ff8fab'),
      lavender: g('--lavender', '#b49ef8'),
      mint: g('--mint', '#6fd3b8'),
      butter: g('--butter', '#ffcf66'),
      ink: g('--ink', '#3c2e4a'),
    };
  }

  function syncCanvasResolution() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function logicalToDisplay(lx, ly) {
    if (isGuestView()) return { x: W - lx, y: H - ly };
    return { x: lx, y: ly };
  }

  function clientToLogical(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const dx = ((clientX - rect.left) / Math.max(1, rect.width)) * W;
    const dy = ((clientY - rect.top) / Math.max(1, rect.height)) * H;
    if (isGuestView()) return { x: W - dx, y: H - dy };
    return { x: dx, y: dy };
  }

  function malletRadiusFor(playerNum) {
    if (playerNum === 1) {
      if (fx.p1Big > 0) return BIG_MALLET_R;
      if (fx.p1Small > 0) return SMALL_MALLET_R;
      return MALLET_R;
    }
    if (fx.p2Big > 0) return BIG_MALLET_R;
    if (fx.p2Small > 0) return SMALL_MALLET_R;
    return MALLET_R;
  }

  function clampMalletPos(playerNum, x, y) {
    const r = malletRadiusFor(playerNum);
    const cx = clamp(x, PAD + r, W - PAD - r);
    const cy = playerNum === 1
      ? clamp(y, H / 2 + r + 2, H - PAD - r)
      : clamp(y, PAD + r, H / 2 - r - 2);
    return { x: cx, y: cy };
  }

  // ==================== VFX Helpers ====================
  function spawnParticles(lx, ly, color, count = 12, speed = 220) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      particles.push({
        x: lx,
        y: ly,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3 + Math.random() * 4.5,
        color,
        life: 1,
      });
    }
  }

  function spawnRing(lx, ly, color, maxR = 54) {
    rings.push({ x: lx, y: ly, r: 10, maxR, color, life: 1 });
  }

  function spawnCallout(lx, ly, text, color = '#ff7aa2') {
    floatTexts.push({ x: lx, y: ly, text, color, life: 1 });
  }

  function triggerArenaShake() {
    arenaWrap.classList.remove('is-goal-shake');
    void arenaWrap.offsetWidth;
    arenaWrap.classList.add('is-goal-shake');
  }

  // ==================== HUD & Settings Rendering ====================
  function syncSettingsChips() {
    document.querySelectorAll('[data-hk-mode]').forEach((b) => {
      b.classList.toggle('is-selected', b.dataset.hkMode === mode);
    });
    document.querySelectorAll('[data-hk-speed]').forEach((b) => {
      b.classList.toggle('is-selected', b.dataset.hkSpeed === speedKey);
    });
    document.querySelectorAll('[data-hk-goal]').forEach((b) => {
      b.classList.toggle('is-selected', Number(b.dataset.hkGoal) === goalTarget);
    });
    elTargetPill.textContent = `🏆 إلى ${goalTarget} أهداف`;
    elModePill.textContent = mode === 'chaos' ? '✨ قوى سحرية' : '🏒 كلاسيكي';
  }

  function updateScoreboardDOM() {
    const me = ctx.getMe();
    const partner = ctx.getPartner();
    const guest = isGuestView();

    elMeAvatar.textContent = me.avatar;
    elMeName.textContent = me.name || 'أنت';
    elMeScore.textContent = String(guest ? score2 : score1);

    if (isBotActive() && !ctx.isDemo()) {
      elOpAvatar.textContent = '🤖';
      elOpName.textContent = 'روبوت التدريب';
    } else {
      elOpAvatar.textContent = partner.avatar;
      elOpName.textContent = partner.name;
    }
    elOpScore.textContent = String(guest ? score1 : score2);

    // Buff tags
    const myBig = guest ? fx.p2Big : fx.p1Big;
    const mySmall = guest ? fx.p2Small : fx.p1Small;
    const opBig = guest ? fx.p1Big : fx.p2Big;
    const opSmall = guest ? fx.p1Small : fx.p2Small;

    const myBuffTxt = myBig > 0 ? `🛡️ عملاق ${Math.ceil(myBig)}ث`
      : mySmall > 0 ? `❄️ صغير ${Math.ceil(mySmall)}ث`
      : fx.doubleGoal > 0 ? `⭐ ×2`
      : fx.fire > 0 ? `🔥 نارية`
      : '';
    const opBuffTxt = opBig > 0 ? `🛡️ عملاق ${Math.ceil(opBig)}ث`
      : opSmall > 0 ? `❄️ صغير ${Math.ceil(opSmall)}ث`
      : '';

    elMeBuff.textContent = myBuffTxt;
    elMeBuff.classList.toggle('hidden', !myBuffTxt);
    elOpBuff.textContent = opBuffTxt;
    elOpBuff.classList.toggle('hidden', !opBuffTxt);

    // Center status
    if (phase === 'idle') elStatusPill.textContent = 'جاهز ⚡';
    else if (phase === 'countdown') elStatusPill.textContent = `استعد ${Math.max(1, Math.ceil(phaseTimer))}...`;
    else if (phase === 'goal_pause') elStatusPill.textContent = '⚽ هدف!!';
    else if (phase === 'finished') elStatusPill.textContent = '🏆 انتهت!';
    else elStatusPill.textContent = isBotActive() && !ctx.isDemo() ? '🤖 تدريب' : '⚡ مباشر!';

    if (rallyCount >= 4 && phase === 'playing') {
      elRallyPill.textContent = `🔥 رالي ${rallyCount}`;
      elRallyPill.classList.remove('hidden');
    } else {
      elRallyPill.classList.add('hidden');
    }
  }

  function showOverlay(emoji, title, desc, btnLabel, showHubBtn = false) {
    overlayEmoji.textContent = emoji;
    overlayTitle.textContent = title;
    overlayDesc.textContent = desc;
    btnStart.querySelector('span').textContent = btnLabel;
    btnBackHub.classList.toggle('hidden', !showHubBtn);
    overlay.classList.remove('hidden');
    settingsBar.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  // ==================== Reset & Match Lifecycle ====================
  function resetPositions(serveDirection = 0) {
    p1.x = W / 2; p1.y = H - 96; p1.tx = p1.x; p1.ty = p1.y; p1.vx = 0; p1.vy = 0; p1.r = MALLET_R;
    p2.x = W / 2; p2.y = 96; p2.tx = p2.x; p2.ty = p2.y; p2.vx = 0; p2.vy = 0; p2.r = MALLET_R;
    puck.x = W / 2;
    puck.y = serveDirection === 1 ? H / 2 + 54 : serveDirection === 2 ? H / 2 - 54 : H / 2;
    puck.vx = 0;
    puck.vy = 0;
    puckTrail = [];
    netTarget.px = puck.x;
    netTarget.py = puck.y;
    netTarget.vx = 0;
    netTarget.vy = 0;
    netTarget.hx = p1.x;
    netTarget.hy = p1.y;
  }

  function clearAllBuffs() {
    fx.p1Big = 0;
    fx.p2Big = 0;
    fx.p1Small = 0;
    fx.p2Small = 0;
    fx.fire = 0;
    fx.doubleGoal = 0;
    orb = null;
    nextOrbCooldown = 5.5;
  }

  function startMatchLocal(fromRemote = false) {
    score1 = 0;
    score2 = 0;
    rallyCount = 0;
    matchTime = 0;
    serveTo = 0;
    clearAllBuffs();
    resetPositions(0);
    particles = [];
    rings = [];
    floatTexts = [];
    phase = 'countdown';
    phaseTimer = 2.4;
    phaseEndMs = performance.now() + 2400;
    hideOverlay();
    syncSettingsChips();
    updateScoreboardDOM();
    sfx.pop();
    announce('بدأت مباراة هوكي النجوم! استعد.');

    if (!fromRemote && isHostAuth() && !isBotActive()) {
      ctx.send({ type: 'hk_start', mode, speed: speedKey, goalTarget });
    }
  }

  function launchServe() {
    const preset = SPEED_PRESETS[speedKey] || SPEED_PRESETS.normal;
    if (serveTo === 0) {
      const ang = (Math.random() < 0.5 ? 1 : -1) * (Math.PI / 2) + (Math.random() - 0.5) * 0.7;
      puck.vx = Math.cos(ang) * preset.serveSpeed * 0.75;
      puck.vy = Math.sin(ang) * preset.serveSpeed * 0.75;
    } else {
      // Gentle drop in the conceded player's half so they get first strike
      puck.vx = (Math.random() - 0.5) * 85;
      puck.vy = serveTo === 1 ? 60 : -60;
    }
    sfx.slam();
    spawnRing(puck.x, puck.y, palette.lavender || '#b49ef8', 58);
  }

  function resetToIdle(broadcast = false) {
    phase = 'idle';
    score1 = 0;
    score2 = 0;
    rallyCount = 0;
    clearAllBuffs();
    resetPositions(0);
    updateScoreboardDOM();
    const waitNote = !ctx.isDemo() && !ctx.isPartnerPresent()
      ? 'يمكنك اللعب الآن ضد روبوت التدريب 🤖 حتى ينضم شريكك، ثم تتحول المباراة تلقائياً لمواجهة مباشرة!'
      : 'مضربك دائماً في الأسفل 👇 اسحبه بإصبعك أو الماوس وسجّل الأهداف في مرمى الشريك بالأعلى!';
    showOverlay('🏒✨', 'هوكي النجوم السريع!', waitNote, '🚀 ابدأ المباراة!', false);
    if (broadcast && !isBotActive()) {
      ctx.send({ type: 'hk_reset' });
    }
  }

  // ==================== Discrete Event Handler (Both Host & Guest) ====================
  function applyVisualEvent(ev) {
    if (!ev) return;
    if (ev.kind === 'hit') {
      sfx.puckHit(ev.intensity || 0.7);
      const col = ev.by === 1 ? palette.p1 : palette.p2;
      spawnParticles(ev.x, ev.y, col, 10, 210);
      spawnRing(ev.x, ev.y, col, 42);
      if ((ev.intensity || 0) > 1.05) hitFlash = 0.22;
    } else if (ev.kind === 'wall') {
      sfx.wallBounce();
      spawnParticles(ev.x, ev.y, palette.lavender, 6, 140);
    } else if (ev.kind === 'post') {
      sfx.postDing();
      spawnParticles(ev.x, ev.y, palette.butter, 14, 240);
      spawnRing(ev.x, ev.y, palette.butter, 48);
      spawnCallout(ev.x, ev.y, 'DING! 🎯', '#e6a825');
    } else if (ev.kind === 'orb') {
      sfx.powerup();
      const def = ORB_DEFS.find((d) => d.kind === ev.power) || ORB_DEFS[0];
      spawnParticles(ev.x, ev.y, def.color, 20, 280);
      spawnRing(ev.x, ev.y, def.color, 72);
      spawnCallout(ev.x, ev.y, `${def.icon} ${def.label}`, def.color);
      announce(def.label);
    } else if (ev.kind === 'goal') {
      if (typeof ev.s1 === 'number') score1 = ev.s1;
      if (typeof ev.s2 === 'number') score2 = ev.s2;
      sfx.goal();
      triggerArenaShake();
      const guest = isGuestView();
      const iScored = (guest && ev.by === 2) || (!guest && ev.by === 1);
      const pts = ev.pts || 1;
      const goalY = ev.by === 1 ? PAD + 30 : H - PAD - 30;
      spawnParticles(W / 2, goalY, ev.by === 1 ? palette.p1 : palette.p2, 28, 340);
      spawnRing(W / 2, goalY, palette.butter, 90);
      const label = pts > 1 ? '⭐ هدف مضاعف ×2!!' : iScored ? '⚽ هدف رائع!!' : '😱 هدف عليك!';
      spawnCallout(W / 2, H / 2, label, iScored ? palette.p1 : palette.p2);
      spawnFloatingEmoji(iScored ? '⚽' : '😱', 3);
      if (iScored) launchConfetti(28);
      announce(iScored ? 'سجلت هدفاً!' : 'سجل الشريك هدفاً!');
      updateScoreboardDOM();
    } else if (ev.kind === 'win') {
      if (typeof ev.s1 === 'number') score1 = ev.s1;
      if (typeof ev.s2 === 'number') score2 = ev.s2;
      phase = 'finished';
      const guest = isGuestView();
      const iWon = (guest && ev.by === 2) || (!guest && ev.by === 1);
      const winnerName = iWon
        ? ctx.getMe().name
        : isBotActive() && !ctx.isDemo()
          ? 'روبوت التدريب 🤖'
          : ctx.getPartner().name;

      sfx.win();
      launchConfetti(iWon ? 75 : 35);
      spawnFloatingEmoji(iWon ? '🏆' : '👏', 5);
      if (!isBotActive() || ctx.isDemo()) {
        ctx.addScores(iWon ? 3 : 1, iWon ? 1 : 3);
      }

      const myScore = guest ? score2 : score1;
      const opScore = guest ? score1 : score2;
      showOverlay(
        iWon ? '🏆👑' : '🎉🏒',
        iWon ? `فوز أسطوري لك يا ${ctx.getMe().name}!` : `فاز ${winnerName}!`,
        `النتيجة النهائية: ${myScore} - ${opScore} • مباراة سريعة وحماسية!`,
        '🔄 العب مجدداً!',
        true
      );
      updateScoreboardDOM();
      announce(`انتهت المباراة، الفائز هو ${winnerName}`);
    }
  }

  function emitEvent(ev) {
    applyVisualEvent(ev);
    if (!isBotActive()) {
      ctx.send({ type: 'hk_evt', ...ev });
    }
  }

  // ==================== Host Authoritative Physics ====================
  function updateAI(dt) {
    const preset = SPEED_PRESETS[speedKey] || SPEED_PRESETS.normal;
    const r = malletRadiusFor(2);
    const homeY = PAD + r + 34;

    let desiredX = W / 2;
    let desiredY = homeY;

    if (puck.y < H / 2 + 30) {
      // Puck in or approaching bot half
      const predictX = clamp(puck.x + puck.vx * 0.12, PAD + r + 4, W - PAD - r - 4);
      const wobble = Math.sin(matchTime * 3.1) * (28 * preset.aiMistake);

      if (puck.y < p2.y - 6) {
        // Puck got behind bot — recover back toward goal line cleanly without own-goaling
        desiredX = clamp(puck.x + (puck.x < W / 2 ? 42 : -42), PAD + r, W - PAD - r);
        desiredY = PAD + r + 10;
      } else {
        // Strike forward toward player goal!
        desiredX = predictX + wobble;
        desiredY = clamp(puck.y - 10, PAD + r + 8, H / 2 - r - 4);
      }
    } else {
      // Defend center mouth while tracking puck X softly
      desiredX = clamp(W / 2 + (puck.x - W / 2) * 0.48, GOAL_LEFT + 14, GOAL_RIGHT - 14);
      desiredY = homeY + Math.sin(matchTime * 2.2) * 14;
    }

    const dx = desiredX - p2.x;
    const dy = desiredY - p2.y;
    const dist = Math.hypot(dx, dy);
    const maxStep = preset.aiSpeed * dt;
    if (dist > 0.5) {
      const step = Math.min(dist, maxStep);
      const clamped = clampMalletPos(2, p2.x + (dx / dist) * step, p2.y + (dy / dist) * step);
      p2.tx = clamped.x;
      p2.ty = clamped.y;
    }
  }

  function applyOrbPower(power, collectorNum) {
    const opponentNum = collectorNum === 1 ? 2 : 1;
    if (power === 'big') {
      if (collectorNum === 1) fx.p1Big = 7.5;
      else fx.p2Big = 7.5;
    } else if (power === 'shrink') {
      if (opponentNum === 1) fx.p1Small = 6.5;
      else fx.p2Small = 6.5;
    } else if (power === 'fire') {
      fx.fire = 6.5;
      const dirY = collectorNum === 1 ? -1 : 1;
      const spd = Math.max(540, Math.hypot(puck.vx, puck.vy) * 1.28);
      const ang = Math.atan2(dirY * Math.abs(puck.vy || 280), puck.vx || (Math.random() - 0.5) * 180);
      puck.vx = Math.cos(ang) * spd;
      puck.vy = Math.sin(ang) * spd;
    } else if (power === 'double') {
      fx.doubleGoal = 11.0;
    } else if (power === 'turbo') {
      const targetY = collectorNum === 1 ? PAD : H - PAD;
      const dx = W / 2 + (Math.random() - 0.5) * 90 - puck.x;
      const dy = targetY - puck.y;
      const d = Math.hypot(dx, dy) || 1;
      const preset = SPEED_PRESETS[speedKey] || SPEED_PRESETS.normal;
      const spd = preset.maxPuck * 0.95;
      puck.vx = (dx / d) * spd;
      puck.vy = (dy / d) * spd;
    }
    updateScoreboardDOM();
  }

  function collidePuckWithMallet(m, playerNum, preset) {
    const dx = puck.x - m.x;
    const dy = puck.y - m.y;
    const dist = Math.hypot(dx, dy);
    const minDist = PUCK_R + m.r;
    if (dist >= minDist) return;

    const nx = dist > 0.001 ? dx / dist : 0;
    const ny = dist > 0.001 ? dy / dist : (playerNum === 1 ? -1 : 1);

    // Separate overlap
    const overlap = minDist - dist + 0.6;
    puck.x += nx * overlap;
    puck.y += ny * overlap;

    const rvx = puck.vx - m.vx;
    const rvy = puck.vy - m.vy;
    const relAlongNormal = rvx * nx + rvy * ny;

    if (relAlongNormal < 0) {
      const restitution = 0.88;
      puck.vx -= (1 + restitution) * relAlongNormal * nx;
      puck.vy -= (1 + restitution) * relAlongNormal * ny;
    }

    // Impart lively mallet punch
    puck.vx += m.vx * 0.45;
    puck.vy += m.vy * 0.45;

    // Enforce punchy minimum exit speed when struck
    let spd = Math.hypot(puck.vx, puck.vy);
    const malletSpd = Math.hypot(m.vx, m.vy);
    const minSpd = Math.max(250, malletSpd * preset.hitBoost);
    if (spd < minSpd) {
      const scale = spd > 1 ? minSpd / spd : 1;
      if (spd <= 1) {
        puck.vx = nx * minSpd;
        puck.vy = ny * minSpd;
      } else {
        puck.vx *= scale;
        puck.vy *= scale;
      }
      spd = minSpd;
    }

    const cap = preset.maxPuck * (fx.fire > 0 ? 1.28 : 1.0);
    if (spd > cap) {
      puck.vx = (puck.vx / spd) * cap;
      puck.vy = (puck.vy / spd) * cap;
      spd = cap;
    }

    puck.lastBy = playerNum;
    rallyCount += 1;
    emitEvent({
      kind: 'hit',
      x: round1(puck.x - nx * PUCK_R),
      y: round1(puck.y - ny * PUCK_R),
      by: playerNum,
      intensity: round1(spd / 520),
    });
  }

  function collidePuckWithPosts() {
    const posts = [
      { x: GOAL_LEFT, y: PAD },
      { x: GOAL_RIGHT, y: PAD },
      { x: GOAL_LEFT, y: H - PAD },
      { x: GOAL_RIGHT, y: H - PAD },
    ];
    for (const post of posts) {
      const dx = puck.x - post.x;
      const dy = puck.y - post.y;
      const dist = Math.hypot(dx, dy);
      const minDist = PUCK_R + POST_R;
      if (dist < minDist && dist > 0.001) {
        const nx = dx / dist;
        const ny = dy / dist;
        puck.x = post.x + nx * (minDist + 0.5);
        puck.y = post.y + ny * (minDist + 0.5);
        const dot = puck.vx * nx + puck.vy * ny;
        if (dot < 0) {
          puck.vx -= 1.92 * dot * nx;
          puck.vy -= 1.92 * dot * ny;
          emitEvent({ kind: 'post', x: round1(post.x), y: round1(post.y) });
        }
      }
    }
  }

  function collidePuckWithCorners() {
    const corners = [
      { cx: PAD + CORNER_R, cy: PAD + CORNER_R, sx: -1, sy: -1 },
      { cx: W - PAD - CORNER_R, cy: PAD + CORNER_R, sx: 1, sy: -1 },
      { cx: PAD + CORNER_R, cy: H - PAD - CORNER_R, sx: -1, sy: 1 },
      { cx: W - PAD - CORNER_R, cy: H - PAD - CORNER_R, sx: 1, sy: 1 },
    ];
    const maxDist = CORNER_R - PUCK_R;
    for (const c of corners) {
      const inCornerX = c.sx < 0 ? puck.x < c.cx : puck.x > c.cx;
      const inCornerY = c.sy < 0 ? puck.y < c.cy : puck.y > c.cy;
      if (!inCornerX || !inCornerY) continue;
      const dx = puck.x - c.cx;
      const dy = puck.y - c.cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxDist && dist > 0.001) {
        const nx = dx / dist;
        const ny = dy / dist;
        puck.x = c.cx + nx * maxDist;
        puck.y = c.cy + ny * maxDist;
        const dot = puck.vx * nx + puck.vy * ny;
        if (dot > 0) {
          puck.vx -= 1.9 * dot * nx;
          puck.vy -= 1.9 * dot * ny;
          emitEvent({ kind: 'wall', x: round1(puck.x), y: round1(puck.y) });
        }
      }
    }
  }

  function handleGoalScored(scorerNum) {
    const pts = fx.doubleGoal > 0 ? 2 : 1;
    fx.doubleGoal = 0;
    if (scorerNum === 1) score1 += pts;
    else score2 += pts;

    rallyCount = 0;
    serveTo = scorerNum === 1 ? 2 : 1;
    emitEvent({ kind: 'goal', by: scorerNum, pts, s1: score1, s2: score2 });

    if (score1 >= goalTarget || score2 >= goalTarget) {
      phase = 'finished';
      puck.vx = 0;
      puck.vy = 0;
      emitEvent({ kind: 'win', by: scorerNum, s1: score1, s2: score2 });
      sendSnapshot(true);
      return;
    }

    phase = 'goal_pause';
    phaseTimer = 1.25;
    phaseEndMs = performance.now() + 1250;
    puck.vx = 0;
    puck.vy = 0;
    sendSnapshot(true);
  }

  function stepHostPhysics(dt) {
    const preset = SPEED_PRESETS[speedKey] || SPEED_PRESETS.normal;
    matchTime += dt;

    // Tick active buff timers
    let buffsChanged = false;
    for (const key of Object.keys(fx)) {
      if (fx[key] > 0) {
        const prevCeil = Math.ceil(fx[key]);
        fx[key] = Math.max(0, fx[key] - dt);
        if (Math.ceil(fx[key]) !== prevCeil) buffsChanged = true;
      }
    }
    p1.r = malletRadiusFor(1);
    p2.r = malletRadiusFor(2);
    if (buffsChanged) updateScoreboardDOM();

    // Update phase timers using real wall-clock time so slow/backgrounded devices never stretch countdowns
    if (phase === 'countdown') {
      const prevSec = Math.ceil(phaseTimer);
      phaseTimer = Math.max(0, (phaseEndMs - performance.now()) / 1000);
      if (Math.ceil(phaseTimer) !== prevSec && phaseTimer > 0) {
        sfx.tick();
        updateScoreboardDOM();
      }
      if (phaseTimer <= 0) {
        phase = 'playing';
        launchServe();
        updateScoreboardDOM();
      }
      stepMalletsOnly(dt);
      return;
    }

    if (phase === 'goal_pause') {
      phaseTimer = Math.max(0, (phaseEndMs - performance.now()) / 1000);
      if (phaseTimer <= 0) {
        resetPositions(serveTo);
        phase = 'playing';
        launchServe();
        updateScoreboardDOM();
      }
      return;
    }

    if (phase !== 'playing') return;

    if (isBotActive()) {
      updateAI(dt);
    }

    // Spawn Magic Orbs in Chaos Mode
    if (mode === 'chaos') {
      if (!orb) {
        nextOrbCooldown -= dt;
        if (nextOrbCooldown <= 0) {
          const def = ORB_DEFS[Math.floor(Math.random() * ORB_DEFS.length)];
          orb = {
            kind: def.kind,
            x: 88 + Math.random() * (W - 176),
            y: H / 2 + (Math.random() - 0.5) * 140,
            r: 22,
            pulse: 0,
          };
          spawnRing(orb.x, orb.y, def.color, 44);
          nextOrbCooldown = 7.5 + Math.random() * 2.5;
        }
      } else {
        orb.pulse += dt * 4.5;
      }
    }

    // 4 sub-steps for crisp tunnel-free collision!
    const SUBSTEPS = 4;
    const sdt = dt / SUBSTEPS;
    const subFriction = Math.pow(preset.friction, 1 / SUBSTEPS);

    for (let s = 0; s < SUBSTEPS; s++) {
      // Smooth mallet motion & velocity tracking
      const m1Target = clampMalletPos(1, p1.tx, p1.ty);
      const m1OldX = p1.x;
      const m1OldY = p1.y;
      const follow = 0.52;
      p1.x += (m1Target.x - p1.x) * follow;
      p1.y += (m1Target.y - p1.y) * follow;
      p1.vx = clamp((p1.x - m1OldX) / sdt, -980, 980);
      p1.vy = clamp((p1.y - m1OldY) / sdt, -980, 980);

      const m2Target = clampMalletPos(2, p2.tx, p2.ty);
      const m2OldX = p2.x;
      const m2OldY = p2.y;
      p2.x += (m2Target.x - p2.x) * follow;
      p2.y += (m2Target.y - p2.y) * follow;
      p2.vx = clamp((p2.x - m2OldX) / sdt, -980, 980);
      p2.vy = clamp((p2.y - m2OldY) / sdt, -980, 980);

      // Integrate puck
      puck.x += puck.vx * sdt;
      puck.y += puck.vy * sdt;
      puck.vx *= subFriction;
      puck.vy *= subFriction;

      // Collisions
      collidePuckWithMallet(p1, 1, preset);
      collidePuckWithMallet(p2, 2, preset);
      collidePuckWithPosts();
      collidePuckWithCorners();

      // Left / Right Walls
      if (puck.x < PAD + PUCK_R) {
        puck.x = PAD + PUCK_R;
        puck.vx = Math.abs(puck.vx) * 0.92;
        emitEvent({ kind: 'wall', x: PAD, y: round1(puck.y) });
      } else if (puck.x > W - PAD - PUCK_R) {
        puck.x = W - PAD - PUCK_R;
        puck.vx = -Math.abs(puck.vx) * 0.92;
        emitEvent({ kind: 'wall', x: W - PAD, y: round1(puck.y) });
      }

      // Top / Bottom Walls vs Goal Mouth
      const inGoalMouth = puck.x > GOAL_LEFT + PUCK_R * 0.35 && puck.x < GOAL_RIGHT - PUCK_R * 0.35;

      if (puck.y < PAD + PUCK_R) {
        if (inGoalMouth) {
          if (puck.y < PAD - PUCK_R * 0.55) {
            handleGoalScored(1); // P1 scored into top goal!
            return;
          }
        } else {
          puck.y = PAD + PUCK_R;
          puck.vy = Math.abs(puck.vy) * 0.92;
          emitEvent({ kind: 'wall', x: round1(puck.x), y: PAD });
        }
      } else if (puck.y > H - PAD - PUCK_R) {
        if (inGoalMouth) {
          if (puck.y > H - PAD + PUCK_R * 0.55) {
            handleGoalScored(2); // P2 scored into bottom goal!
            return;
          }
        } else {
          puck.y = H - PAD - PUCK_R;
          puck.vy = -Math.abs(puck.vy) * 0.92;
          emitEvent({ kind: 'wall', x: round1(puck.x), y: H - PAD });
        }
      }

      // Magic Orb pickup (by puck or by mallet!)
      if (orb) {
        const dPuck = Math.hypot(puck.x - orb.x, puck.y - orb.y);
        const dP1 = Math.hypot(p1.x - orb.x, p1.y - orb.y);
        const dP2 = Math.hypot(p2.x - orb.x, p2.y - orb.y);
        let picker = 0;
        if (dPuck < PUCK_R + orb.r) picker = puck.lastBy || (puck.vy < 0 ? 1 : 2);
        else if (dP1 < p1.r + orb.r) picker = 1;
        else if (dP2 < p2.r + orb.r) picker = 2;

        if (picker) {
          const pickedOrb = orb;
          orb = null;
          applyOrbPower(pickedOrb.kind, picker);
          emitEvent({ kind: 'orb', x: round1(pickedOrb.x), y: round1(pickedOrb.y), by: picker, power: pickedOrb.kind });
        }
      }
    }

    // Gentle anti-stall nudge if puck completely stops near wall/corner
    if (Math.hypot(puck.vx, puck.vy) < 18 && (puck.x < 46 || puck.x > W - 46 || puck.y < 46 || puck.y > H - 46)) {
      puck.vx += (W / 2 - puck.x) * 0.9;
      puck.vy += (H / 2 - puck.y) * 0.9;
    }
  }

  function stepMalletsOnly(dt) {
    const m1Target = clampMalletPos(1, p1.tx, p1.ty);
    p1.x += (m1Target.x - p1.x) * Math.min(1, dt * 18);
    p1.y += (m1Target.y - p1.y) * Math.min(1, dt * 18);

    const m2Target = clampMalletPos(2, p2.tx, p2.ty);
    p2.x += (m2Target.x - p2.x) * Math.min(1, dt * 18);
    p2.y += (m2Target.y - p2.y) * Math.min(1, dt * 18);
  }

  // ==================== Guest Client Interpolation ====================
  function stepGuestSimulation(dt) {
    matchTime += dt;
    p1.r = malletRadiusFor(1);
    p2.r = malletRadiusFor(2);

    // Local Guest mallet moves at instant 60fps (zero input lag!)
    const myTarget = clampMalletPos(2, p2.tx, p2.ty);
    const oldX = p2.x;
    const oldY = p2.y;
    p2.x += (myTarget.x - p2.x) * Math.min(1, dt * 26);
    p2.y += (myTarget.y - p2.y) * Math.min(1, dt * 26);
    p2.vx = (p2.x - oldX) / Math.max(0.008, dt);
    p2.vy = (p2.y - oldY) / Math.max(0.008, dt);

    // Smooth remote Host mallet
    p1.x += (netTarget.hx - p1.x) * Math.min(1, dt * 20);
    p1.y += (netTarget.hy - p1.y) * Math.min(1, dt * 20);

    // Smooth extrapolated puck between 26Hz snapshots
    if (phase === 'playing') {
      puck.x += puck.vx * dt;
      puck.y += puck.vy * dt;
      if (netTarget.hasSnap) {
        const distErr = Math.hypot(netTarget.px - puck.x, netTarget.py - puck.y);
        const blend = distErr > 85 ? 0.85 : Math.min(1, dt * 18);
        puck.x += (netTarget.px - puck.x) * blend;
        puck.y += (netTarget.py - puck.y) * blend;
        puck.vx += (netTarget.vx - puck.vx) * 0.45;
        puck.vy += (netTarget.vy - puck.vy) * 0.45;
      }
      // Keep inside walls visually between snaps
      puck.x = clamp(puck.x, PAD + PUCK_R, W - PAD - PUCK_R);
    } else if (netTarget.hasSnap) {
      puck.x += (netTarget.px - puck.x) * Math.min(1, dt * 22);
      puck.y += (netTarget.py - puck.y) * Math.min(1, dt * 22);
    }

    if (orb) orb.pulse += dt * 4.5;
  }

  // ==================== Network Sync ====================
  function sendSnapshot(force = false) {
    if (!isHostAuth() || isBotActive()) return;
    const now = performance.now();
    if (!force && now - lastSnapSentMs < SNAP_INTERVAL_MS) return;
    lastSnapSentMs = now;

    ctx.send({
      type: 'hk_snap',
      px: round1(puck.x),
      py: round1(puck.y),
      vx: round1(puck.vx),
      vy: round1(puck.vy),
      hx: round1(p1.x),
      hy: round1(p1.y),
      s1: score1,
      s2: score2,
      st: phase,
      cd: round1(phaseTimer),
      rl: rallyCount,
      orb: orb ? { kind: orb.kind, x: round1(orb.x), y: round1(orb.y) } : null,
      fx: {
        p1Big: round1(fx.p1Big),
        p2Big: round1(fx.p2Big),
        p1Small: round1(fx.p1Small),
        p2Small: round1(fx.p2Small),
        fire: round1(fx.fire),
        doubleGoal: round1(fx.doubleGoal),
      },
    });
  }

  function sendGuestPaddle(force = false) {
    if (!isGuestView()) return;
    const now = performance.now();
    if (!force && now - lastPadSentMs < PAD_INTERVAL_MS) return;
    if (!force && Math.hypot(p2.tx - lastSentPadX, p2.ty - lastSentPadY) < 1.2) return;
    lastPadSentMs = now;
    lastSentPadX = p2.tx;
    lastSentPadY = p2.ty;
    ctx.send({
      type: 'hk_pad',
      x: round1(p2.tx),
      y: round1(p2.ty),
    });
  }

  // ==================== Keyboard Motion ====================
  function applyKeyboardStep(dt) {
    if (phase !== 'playing' && phase !== 'countdown') return;
    let dx = 0;
    let dy = 0;
    if (keysDown.has('ArrowLeft') || keysDown.has('KeyA')) dx -= 1;
    if (keysDown.has('ArrowRight') || keysDown.has('KeyD')) dx += 1;
    if (keysDown.has('ArrowUp') || keysDown.has('KeyW')) dy -= 1;
    if (keysDown.has('ArrowDown') || keysDown.has('KeyS')) dy += 1;
    if (dx === 0 && dy === 0) return;

    const len = Math.hypot(dx, dy);
    const moveSpd = 540 * dt;
    // Flip direction in logical space if guest view (since guest screen is rotated 180°)
    const sign = isGuestView() ? -1 : 1;
    const myMallet = isGuestView() ? p2 : p1;
    const playerNum = isGuestView() ? 2 : 1;
    const next = clampMalletPos(
      playerNum,
      myMallet.tx + (dx / len) * moveSpd * sign,
      myMallet.ty + (dy / len) * moveSpd * sign
    );
    myMallet.tx = next.x;
    myMallet.ty = next.y;
    sendGuestPaddle();
  }

  // ==================== Canvas Rendering (60fps Juicy Pastel Rink) ====================
  function updateVisualEffects(dt) {
    if (phase === 'playing') {
      puckTrail.push({ x: puck.x, y: puck.y });
      if (puckTrail.length > (fx.fire > 0 ? 18 : 12)) puckTrail.shift();
    } else if (puckTrail.length > 0) {
      puckTrail.shift();
    }

    if (hitFlash > 0) hitFlash = Math.max(0, hitFlash - dt * 1.4);

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dt * 2.4;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.r += (r.maxR - r.r) * Math.min(1, dt * 10);
      r.life -= dt * 2.5;
      if (r.life <= 0) rings.splice(i, 1);
    }

    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const ft = floatTexts[i];
      ft.life -= dt * 0.95;
      if (ft.life <= 0) floatTexts.splice(i, 1);
    }
  }

  function drawRoundedRinkPath(x, y, w, h, r) {
    ctx2d.beginPath();
    if (typeof ctx2d.roundRect === 'function') {
      ctx2d.roundRect(x, y, w, h, r);
    } else {
      ctx2d.moveTo(x + r, y);
      ctx2d.lineTo(x + w - r, y);
      ctx2d.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx2d.lineTo(x + w, y + h - r);
      ctx2d.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx2d.lineTo(x + r, y + h);
      ctx2d.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx2d.lineTo(x, y + r);
      ctx2d.quadraticCurveTo(x, y, x + r, y);
      ctx2d.closePath();
    }
  }

  function drawMallet(logicalMallet, fill, rimColor, isMine) {
    const pos = logicalToDisplay(logicalMallet.x, logicalMallet.y);
    const r = logicalMallet.r;

    ctx2d.save();
    // Soft shadow under mallet
    ctx2d.beginPath();
    ctx2d.arc(pos.x, pos.y + 4, r, 0, Math.PI * 2);
    ctx2d.fillStyle = 'rgba(60, 46, 74, 0.16)';
    ctx2d.fill();

    // Outer glow aura
    const glow = ctx2d.createRadialGradient(pos.x, pos.y, r * 0.4, pos.x, pos.y, r * 1.35);
    glow.addColorStop(0, `${fill}55`);
    glow.addColorStop(1, `${fill}00`);
    ctx2d.fillStyle = glow;
    ctx2d.beginPath();
    ctx2d.arc(pos.x, pos.y, r * 1.35, 0, Math.PI * 2);
    ctx2d.fill();

    // Main disc body
    const bodyGrad = ctx2d.createRadialGradient(pos.x - r * 0.28, pos.y - r * 0.3, r * 0.12, pos.x, pos.y, r);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.28, fill);
    bodyGrad.addColorStop(1, rimColor);

    ctx2d.beginPath();
    ctx2d.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx2d.fillStyle = bodyGrad;
    ctx2d.fill();
    ctx2d.lineWidth = 3.5;
    ctx2d.strokeStyle = '#ffffff';
    ctx2d.stroke();

    // Inner recessed handle ring
    ctx2d.beginPath();
    ctx2d.arc(pos.x, pos.y, r * 0.56, 0, Math.PI * 2);
    ctx2d.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx2d.fill();
    ctx2d.lineWidth = 2;
    ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx2d.stroke();

    // Center knob
    ctx2d.beginPath();
    ctx2d.arc(pos.x, pos.y, r * 0.24, 0, Math.PI * 2);
    ctx2d.fillStyle = '#ffffff';
    ctx2d.fill();

    // Subtle "You" chevron indicator when idle/countdown
    if (isMine && (phase === 'idle' || phase === 'countdown')) {
      ctx2d.font = '700 12px Tajawal, sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.fillStyle = palette.ink;
      ctx2d.fillText('▲ مضربك', pos.x, pos.y - r - 10);
    }
    ctx2d.restore();
  }

  function render() {
    readThemePalette();
    const guest = isGuestView();

    // 1. Ice Background
    const bgGrad = ctx2d.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, palette.rinkBg2);
    bgGrad.addColorStop(0.5, palette.rinkBg1);
    bgGrad.addColorStop(1, palette.rinkBg2);
    ctx2d.fillStyle = bgGrad;
    ctx2d.fillRect(0, 0, W, H);

    // Subtle pastel goal-zone radial tints (Top = opponent, Bottom = you!)
    const topGlow = ctx2d.createRadialGradient(W / 2, PAD, 12, W / 2, PAD, 120);
    topGlow.addColorStop(0, `${palette.p2}36`);
    topGlow.addColorStop(1, `${palette.p2}00`);
    ctx2d.fillStyle = topGlow;
    ctx2d.fillRect(0, 0, W, 160);

    const botGlow = ctx2d.createRadialGradient(W / 2, H - PAD, 12, W / 2, H - PAD, 120);
    botGlow.addColorStop(0, `${palette.p1}36`);
    botGlow.addColorStop(1, `${palette.p1}00`);
    ctx2d.fillStyle = botGlow;
    ctx2d.fillRect(0, H - 160, W, 160);

    // 2. Center Line, Center Circle & Watermark
    ctx2d.save();
    ctx2d.strokeStyle = palette.lineColor;
    ctx2d.lineWidth = 3;
    ctx2d.setLineDash([10, 8]);
    ctx2d.beginPath();
    ctx2d.moveTo(PAD + 4, H / 2);
    ctx2d.lineTo(W - PAD - 4, H / 2);
    ctx2d.stroke();
    ctx2d.setLineDash([]);

    ctx2d.beginPath();
    ctx2d.arc(W / 2, H / 2, 58, 0, Math.PI * 2);
    ctx2d.stroke();

    ctx2d.beginPath();
    ctx2d.arc(W / 2, H / 2, 10, 0, Math.PI * 2);
    ctx2d.fillStyle = palette.lineColor;
    ctx2d.fill();

    // Subtle Meriem crown watermark
    ctx2d.globalAlpha = palette.isDark ? 0.14 : 0.18;
    ctx2d.font = '32px sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.textBaseline = 'middle';
    ctx2d.fillText('👑', W / 2, H / 2 - 28);
    ctx2d.restore();

    // Goal Creases (Semi-circles)
    ctx2d.save();
    ctx2d.strokeStyle = `${palette.p2}66`;
    ctx2d.lineWidth = 3;
    ctx2d.beginPath();
    ctx2d.arc(W / 2, PAD, GOAL_W * 0.48, 0, Math.PI);
    ctx2d.stroke();

    ctx2d.strokeStyle = `${palette.p1}66`;
    ctx2d.beginPath();
    ctx2d.arc(W / 2, H - PAD, GOAL_W * 0.48, Math.PI, Math.PI * 2);
    ctx2d.stroke();
    ctx2d.restore();

    // 3. Rink Inner Wall Frame (with glowing open goals!)
    ctx2d.save();
    ctx2d.lineWidth = 5;
    ctx2d.strokeStyle = palette.borderColor;
    drawRoundedRinkPath(PAD, PAD, W - PAD * 2, H - PAD * 2, CORNER_R);
    ctx2d.stroke();

    // Clear visual openings at top & bottom goals
    ctx2d.fillStyle = palette.p2;
    ctx2d.fillRect(GOAL_LEFT, 0, GOAL_W, PAD + 3);
    ctx2d.fillStyle = palette.p1;
    ctx2d.fillRect(GOAL_LEFT, H - PAD - 3, GOAL_W, PAD + 3);

    // Glowing goal posts
    const postPositions = [
      [GOAL_LEFT, PAD, palette.p2],
      [GOAL_RIGHT, PAD, palette.p2],
      [GOAL_LEFT, H - PAD, palette.p1],
      [GOAL_RIGHT, H - PAD, palette.p1],
    ];
    for (const [px, py, col] of postPositions) {
      ctx2d.beginPath();
      ctx2d.arc(px, py, POST_R, 0, Math.PI * 2);
      ctx2d.fillStyle = '#ffffff';
      ctx2d.fill();
      ctx2d.lineWidth = 3;
      ctx2d.strokeStyle = col;
      ctx2d.stroke();
    }
    ctx2d.restore();

    // 4. Magic Power-Up Orb
    if (orb) {
      const def = ORB_DEFS.find((d) => d.kind === orb.kind) || ORB_DEFS[0];
      const op = logicalToDisplay(orb.x, orb.y);
      const bob = Math.sin(orb.pulse) * 3.5;
      const scaleR = orb.r + Math.sin(orb.pulse * 1.4) * 2.5;

      ctx2d.save();
      const g = ctx2d.createRadialGradient(op.x, op.y + bob, 4, op.x, op.y + bob, scaleR * 1.7);
      g.addColorStop(0, def.glow);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx2d.fillStyle = g;
      ctx2d.beginPath();
      ctx2d.arc(op.x, op.y + bob, scaleR * 1.7, 0, Math.PI * 2);
      ctx2d.fill();

      ctx2d.beginPath();
      ctx2d.arc(op.x, op.y + bob, scaleR, 0, Math.PI * 2);
      ctx2d.fillStyle = '#ffffff';
      ctx2d.fill();
      ctx2d.lineWidth = 3.5;
      ctx2d.strokeStyle = def.color;
      ctx2d.stroke();

      ctx2d.font = '20px sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText(def.icon, op.x, op.y + bob + 1);
      ctx2d.restore();
    }

    // 5. Shockwave Rings
    for (const r of rings) {
      const pos = logicalToDisplay(r.x, r.y);
      ctx2d.save();
      ctx2d.globalAlpha = Math.max(0, r.life * 0.7);
      ctx2d.strokeStyle = r.color;
      ctx2d.lineWidth = 3.5 * r.life;
      ctx2d.beginPath();
      ctx2d.arc(pos.x, pos.y, r.r, 0, Math.PI * 2);
      ctx2d.stroke();
      ctx2d.restore();
    }

    // 6. Puck Comet Trail
    const puckColor = fx.doubleGoal > 0 ? '#ffcf66' : fx.fire > 0 ? '#ff6b6b' : palette.lavender;
    for (let i = 0; i < puckTrail.length; i++) {
      const t = (i + 1) / puckTrail.length;
      const tp = logicalToDisplay(puckTrail[i].x, puckTrail[i].y);
      ctx2d.save();
      ctx2d.globalAlpha = t * (fx.fire > 0 ? 0.45 : 0.28);
      ctx2d.fillStyle = puckColor;
      ctx2d.beginPath();
      ctx2d.arc(tp.x, tp.y, PUCK_R * (0.35 + t * 0.58), 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.restore();
    }

    // 7. Puck (Glowing Star Disc)
    if (phase !== 'goal_pause' || Math.floor(matchTime * 10) % 2 === 0) {
      const pp = logicalToDisplay(puck.x, puck.y);
      ctx2d.save();
      const puckAura = ctx2d.createRadialGradient(pp.x, pp.y, 4, pp.x, pp.y, PUCK_R * 1.9);
      puckAura.addColorStop(0, `${puckColor}66`);
      puckAura.addColorStop(1, `${puckColor}00`);
      ctx2d.fillStyle = puckAura;
      ctx2d.beginPath();
      ctx2d.arc(pp.x, pp.y, PUCK_R * 1.9, 0, Math.PI * 2);
      ctx2d.fill();

      const pg = ctx2d.createRadialGradient(pp.x - 5, pp.y - 5, 2, pp.x, pp.y, PUCK_R);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.45, fx.doubleGoal > 0 ? '#ffe082' : fx.fire > 0 ? '#ff8e72' : '#c6b4ff');
      pg.addColorStop(1, fx.doubleGoal > 0 ? '#e6a825' : fx.fire > 0 ? '#e6496f' : '#8f72eb');

      ctx2d.beginPath();
      ctx2d.arc(pp.x, pp.y, PUCK_R, 0, Math.PI * 2);
      ctx2d.fillStyle = pg;
      ctx2d.fill();
      ctx2d.lineWidth = 3;
      ctx2d.strokeStyle = '#ffffff';
      ctx2d.stroke();

      ctx2d.font = '13px sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText(fx.doubleGoal > 0 ? '×2' : fx.fire > 0 ? '🔥' : '✨', pp.x, pp.y + 0.5);
      ctx2d.restore();
    }

    // 8. Both Mallets (Always render YOUR mallet in --p1-color at bottom, opponent in --p2-color at top!)
    if (guest) {
      drawMallet(p1, palette.p2, palette.p2Shadow, false);
      drawMallet(p2, palette.p1, palette.p1Shadow, true);
    } else {
      drawMallet(p2, palette.p2, palette.p2Shadow, false);
      drawMallet(p1, palette.p1, palette.p1Shadow, true);
    }

    // 9. Spark Particles
    for (const p of particles) {
      const pos = logicalToDisplay(p.x, p.y);
      ctx2d.save();
      ctx2d.globalAlpha = Math.max(0, p.life);
      ctx2d.fillStyle = p.color;
      ctx2d.beginPath();
      ctx2d.arc(pos.x, pos.y, p.size * p.life, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.restore();
    }

    // 10. Floating On-Rink Callouts
    for (const ft of floatTexts) {
      const pos = logicalToDisplay(ft.x, ft.y);
      const lift = (1 - ft.life) * 44;
      ctx2d.save();
      ctx2d.globalAlpha = Math.min(1, ft.life * 1.4);
      ctx2d.font = '800 22px "Baloo Bhaijaan 2", Tajawal, sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.lineWidth = 5;
      ctx2d.strokeStyle = '#ffffff';
      ctx2d.strokeText(ft.text, clamp(pos.x, 85, W - 85), clamp(pos.y - lift, 45, H - 45));
      ctx2d.fillStyle = ft.color;
      ctx2d.fillText(ft.text, clamp(pos.x, 85, W - 85), clamp(pos.y - lift, 45, H - 45));
      ctx2d.restore();
    }

    // 11. Countdown Big Number
    if (phase === 'countdown') {
      const num = Math.max(1, Math.ceil(phaseTimer));
      ctx2d.save();
      ctx2d.font = '800 72px "Baloo Bhaijaan 2", sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.lineWidth = 10;
      ctx2d.strokeStyle = '#ffffff';
      ctx2d.strokeText(String(num), W / 2, H / 2);
      ctx2d.fillStyle = palette.p1;
      ctx2d.fillText(String(num), W / 2, H / 2);
      ctx2d.restore();
    }

    // 12. Subtle Smash Hit Flash
    if (hitFlash > 0) {
      ctx2d.save();
      ctx2d.fillStyle = `rgba(255, 255, 255, ${hitFlash * 0.45})`;
      ctx2d.fillRect(0, 0, W, H);
      ctx2d.restore();
    }
  }

  // ==================== Main 60fps Loop ====================
  function loop(nowMs) {
    if (!isOpen) return;
    if (!lastFrameMs) lastFrameMs = nowMs;
    const dt = Math.min(0.034, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    applyKeyboardStep(dt);

    if (isHostAuth()) {
      stepHostPhysics(dt);
      if (phase === 'playing' || phase === 'countdown' || phase === 'goal_pause') {
        sendSnapshot(false);
      }
    } else {
      stepGuestSimulation(dt);
      if (phase === 'playing' || phase === 'countdown') {
        sendGuestPaddle(false);
      }
    }

    updateVisualEffects(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  // ==================== Input Listeners ====================
  function updateMyMalletFromPointer(e) {
    const pos = clientToLogical(e.clientX, e.clientY);
    const guest = isGuestView();
    const playerNum = guest ? 2 : 1;
    const clamped = clampMalletPos(playerNum, pos.x, pos.y);
    if (guest) {
      p2.tx = clamped.x;
      p2.ty = clamped.y;
      sendGuestPaddle();
    } else {
      p1.tx = clamped.x;
      p1.ty = clamped.y;
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (phase === 'idle' || phase === 'finished') return;
    activePointerId = e.pointerId;
    canvas.classList.add('is-dragging');
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    updateMyMalletFromPointer(e);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (phase !== 'playing' && phase !== 'countdown') return;
    if (e.pointerType === 'mouse') {
      // Smooth effortless desktop control on hover OR drag!
      updateMyMalletFromPointer(e);
      return;
    }
    if (activePointerId === e.pointerId || canvas.hasPointerCapture(e.pointerId)) {
      updateMyMalletFromPointer(e);
    }
  });

  function endDrag() {
    activePointerId = null;
    canvas.classList.remove('is-dragging');
  }

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);

  function onKeyDown(e) {
    if (!isOpen) return;
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
      keysDown.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    }
  }

  function onKeyUp(e) {
    keysDown.delete(e.code);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // Settings Chips (Synced!)
  function broadcastSettings() {
    syncSettingsChips();
    if (!isBotActive()) {
      ctx.send({ type: 'hk_settings', mode, speed: speedKey, goalTarget });
    }
  }

  document.querySelectorAll('[data-hk-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      mode = btn.dataset.hkMode;
      if (mode === 'classic') clearAllBuffs();
      broadcastSettings();
    });
  });

  document.querySelectorAll('[data-hk-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      speedKey = btn.dataset.hkSpeed;
      broadcastSettings();
    });
  });

  document.querySelectorAll('[data-hk-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      goalTarget = Number(btn.dataset.hkGoal) || 7;
      broadcastSettings();
    });
  });

  btnStart.addEventListener('click', () => {
    if (isHostAuth()) {
      startMatchLocal(false);
    } else {
      // Guest asks Host to start authoritative countdown immediately
      sfx.pop();
      ctx.send({ type: 'hk_req_start', mode, speed: speedKey, goalTarget });
      elStatusPill.textContent = 'جاري البدء...';
    }
  });

  btnRestart.addEventListener('click', () => {
    sfx.pop();
    if (isHostAuth()) {
      startMatchLocal(false);
    } else {
      ctx.send({ type: 'hk_req_start', mode, speed: speedKey, goalTarget });
      elStatusPill.textContent = 'جاري إعادة البدء...';
    }
  });

  // ==================== Public Controller API ====================
  return {
    open() {
      isOpen = true;
      lastFrameMs = 0;
      syncCanvasResolution();
      readThemePalette();
      syncSettingsChips();
      if (phase === 'idle' || phase === 'finished') {
        resetToIdle(false);
      } else {
        updateScoreboardDOM();
      }
      if (!rafId) rafId = requestAnimationFrame(loop);
    },

    close() {
      isOpen = false;
      keysDown.clear();
      endDrag();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      phase = 'idle';
      clearAllBuffs();
    },

    onMessage(msg) {
      if (!msg || !msg.type) return;

      if (msg.type === 'hk_settings') {
        if (msg.mode) mode = msg.mode;
        if (msg.speed && SPEED_PRESETS[msg.speed]) speedKey = msg.speed;
        if (msg.goalTarget) goalTarget = Number(msg.goalTarget);
        if (mode === 'classic') clearAllBuffs();
        syncSettingsChips();
        updateScoreboardDOM();
        showToast(`🏒 تم تحديث الإعدادات: ${mode === 'chaos' ? 'قوى سحرية ✨' : 'كلاسيكي'} • ${SPEED_PRESETS[speedKey].label}`);
        return;
      }

      if (msg.type === 'hk_req_start') {
        if (msg.mode) mode = msg.mode;
        if (msg.speed && SPEED_PRESETS[msg.speed]) speedKey = msg.speed;
        if (msg.goalTarget) goalTarget = Number(msg.goalTarget);
        if (isHostAuth()) {
          startMatchLocal(false);
        }
        return;
      }

      if (msg.type === 'hk_start') {
        if (msg.mode) mode = msg.mode;
        if (msg.speed && SPEED_PRESETS[msg.speed]) speedKey = msg.speed;
        if (msg.goalTarget) goalTarget = Number(msg.goalTarget);
        startMatchLocal(true);
        return;
      }

      if (msg.type === 'hk_reset') {
        resetToIdle(false);
        return;
      }

      if (msg.type === 'hk_pad') {
        // Host receives Guest's mallet target
        if (isHostAuth()) {
          const clamped = clampMalletPos(2, Number(msg.x) || W / 2, Number(msg.y) || 96);
          p2.tx = clamped.x;
          p2.ty = clamped.y;
        }
        return;
      }

      if (msg.type === 'hk_snap') {
        if (isHostAuth()) return;
        netTarget.px = Number(msg.px);
        netTarget.py = Number(msg.py);
        netTarget.vx = Number(msg.vx);
        netTarget.vy = Number(msg.vy);
        netTarget.hx = Number(msg.hx);
        netTarget.hy = Number(msg.hy);
        netTarget.hasSnap = true;

        const scoreChanged = score1 !== msg.s1 || score2 !== msg.s2;
        const phaseChanged = phase !== msg.st;
        score1 = msg.s1;
        score2 = msg.s2;
        phase = msg.st;
        phaseTimer = msg.cd || 0;
        rallyCount = msg.rl || 0;

        if (msg.orb) {
          if (!orb || orb.kind !== msg.orb.kind) {
            orb = { kind: msg.orb.kind, x: msg.orb.x, y: msg.orb.y, r: 22, pulse: 0 };
          } else {
            orb.x = msg.orb.x;
            orb.y = msg.orb.y;
          }
        } else {
          orb = null;
        }

        let buffChanged = false;
        if (msg.fx) {
          for (const k of Object.keys(fx)) {
            const nextVal = Number(msg.fx[k]) || 0;
            if (Math.ceil(fx[k]) !== Math.ceil(nextVal)) buffChanged = true;
            fx[k] = nextVal;
          }
        }

        if (phase === 'playing' || phase === 'countdown' || phase === 'goal_pause') {
          hideOverlay();
        }
        if (scoreChanged || phaseChanged || buffChanged || rallyCount >= 4 || phase === 'countdown') {
          updateScoreboardDOM();
        }
        return;
      }

      if (msg.type === 'hk_evt') {
        applyVisualEvent(msg);
      }
    },
  };
}
