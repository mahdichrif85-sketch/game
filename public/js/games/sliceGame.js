// ============================================================================
// لعبة Meriem 👑💖 — Game 8: Fruit & Star Slash Duel (سيف الفواكه الثنائي)
// Shared-Sky 60fps PvP Fruit Slicing • Dual Blade Ribbons • Combos • Frenzy
// ============================================================================

import { sfx, launchConfetti, spawnFloatingEmoji, showToast } from '../sound.js';

const W = 480;
const H = 540;
const GRAVITY = 560; // Smooth arc physics

const FRUIT_TYPES = [
  { key: 'strawberry', icon: '🍓', pts: 1, r: 28, color: '#ff5c8a', juice: '#ff8fab' },
  { key: 'watermelon', icon: '🍉', pts: 1, r: 32, color: '#ff6b81', juice: '#6fd3b8' },
  { key: 'peach', icon: '🍑', pts: 1, r: 28, color: '#ffad87', juice: '#ffc9ad' },
  { key: 'lemon', icon: '🍋', pts: 1, r: 27, color: '#ffcf66', juice: '#ffe89e' },
  { key: 'grapes', icon: '🍇', pts: 1, r: 29, color: '#b49ef8', juice: '#d2c2ff' },
  { key: 'cherry', icon: '🍒', pts: 1, r: 26, color: '#f06595', juice: '#ff9ebb' },
  { key: 'orange', icon: '🍊', pts: 1, r: 28, color: '#ff9f43', juice: '#ffbe76' },
  { key: 'kiwi', icon: '🥝', pts: 1, r: 27, color: '#55c7a2', juice: '#98ebd0' },
];

const SPECIAL_TYPES = {
  star: { key: 'star', icon: '🌟', pts: 3, r: 29, color: '#ffcf66', juice: '#fff0a6', special: 'star' },
  rainbow: { key: 'rainbow', icon: '🌈', pts: 2, r: 31, color: '#b49ef8', juice: '#ff9ebb', special: 'frenzy' },
  freeze: { key: 'freeze', icon: '❄️', pts: 2, r: 29, color: '#7ec8e3', juice: '#c2eeff', special: 'freeze' },
  crown: { key: 'crown', icon: '👑', pts: 10, r: 42, color: '#ffcf66', juice: '#ffe082', special: 'crown', hp: 5 },
  bomb: { key: 'bomb', icon: '💣', pts: -4, r: 28, color: '#4c3c63', juice: '#8a7ca3', special: 'bomb' },
};

const ALL_BY_KEY = Object.fromEntries([
  ...FRUIT_TYPES.map((f) => [f.key, f]),
  ...Object.values(SPECIAL_TYPES).map((s) => [s.key, s]),
]);

const BLADE_SEND_MS = 40; // ~25Hz lightweight partner blade stream
const SYNC_INTERVAL_MS = 1200;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function distPointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function createSliceGame(ctx) {
  // DOM refs
  const canvas = document.getElementById('sl-canvas');
  const ctx2d = canvas.getContext('2d');
  const arenaWrap = document.getElementById('sl-arena-wrap');
  const overlay = document.getElementById('sl-overlay');
  const overlayEmoji = document.getElementById('sl-overlay-emoji');
  const overlayTitle = document.getElementById('sl-overlay-title');
  const overlayDesc = document.getElementById('sl-overlay-desc');
  const summaryStats = document.getElementById('sl-summary-stats');
  const btnStart = document.getElementById('btn-sl-start');
  const btnBackHub = document.getElementById('btn-sl-back-hub');
  const btnRestart = document.getElementById('btn-sl-restart');
  const settingsBar = document.getElementById('sl-settings-bar');

  const elTimerPill = document.getElementById('sl-timer-pill');
  const elEventPill = document.getElementById('sl-event-pill');
  const elStatusPill = document.getElementById('sl-status-pill');
  const elSpecialPill = document.getElementById('sl-special-pill');
  const elMeAvatar = document.getElementById('sl-me-avatar');
  const elMeName = document.getElementById('sl-me-name');
  const elMeScore = document.getElementById('sl-me-score');
  const elMeCombo = document.getElementById('sl-me-combo');
  const elOpAvatar = document.getElementById('sl-op-avatar');
  const elOpName = document.getElementById('sl-op-name');
  const elOpScore = document.getElementById('sl-op-score');
  const elOpCombo = document.getElementById('sl-op-combo');
  const elSrLive = document.getElementById('sl-sr-live');

  // Lifecycle & Settings
  let isOpen = false;
  let rafId = null;
  let lastFrameMs = 0;
  let lastSyncSentMs = 0;
  let lastBladeSentMs = 0;
  let lastSwipeSfxMs = 0;

  let mode = 'chaos';     // 'chaos' | 'chill'
  let durationSec = 60;   // 45 | 60 | 90

  // 'idle' | 'countdown' | 'playing' | 'finished'
  let phase = 'idle';
  let phaseEndMs = 0;
  let matchEndMs = 0;
  let timeLeftSec = 60;
  let nextItemId = 1;
  let spawnTimer = 0.7;
  let frenzyLeft = 0;
  let freezeLeft = 0;
  let crownCooldown = 14;
  let matchElapsed = 0;

  // Scores & Stats (Player 1 = Host, Player 2 = Guest/Bot)
  let score1 = 0;
  let score2 = 0;
  const stats = {
    p1Fruits: 0,
    p2Fruits: 0,
    p1BestCombo: 0,
    p2BestCombo: 0,
    p1Bombs: 0,
    p2Bombs: 0,
  };

  // Entities
  let targets = [];     // Active flying fruits/specials
  let halves = [];      // Sliced flying halves
  let splashes = [];    // Fading pastel juice splashes on backdrop
  let particles = [];   // Juice droplets & sparks
  let slashFlashes = []; // Crisp glowing cut lines
  let floatTexts = [];  // Floating score/combo callouts

  // Dual glowing blade ribbons
  let myTrail = [];     // { x, y, life }
  let opTrail = [];     // { x, y, life }
  let pendingBladePts = [];

  // Local multi-fruit combo accumulator
  let swipeComboCount = 0;
  let swipeComboX = W / 2;
  let swipeComboY = H / 2;
  let swipeComboTimer = null;

  // Input state
  let isSlashing = false;
  let activePointerId = null;
  let prevPtr = null;

  // Bot (Mishmish / Training) AI state
  let botSwipeCooldown = 0.8;
  let botSlashAnim = null; // { x1, y1, x2, y2, t }

  // Visual theme & clouds
  let dpr = 1;
  let palette = {};
  const clouds = [
    { x: 75, y: 82, s: 1.0, spd: 8 },
    { x: 320, y: 126, s: 0.82, spd: 6 },
    { x: 195, y: 210, s: 0.68, spd: 5 },
    { x: 405, y: 65, s: 0.75, spd: 7 },
  ];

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

  function myPlayerNum() {
    return isGuestView() ? 2 : 1;
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
    const g = (v, fb) => cs.getPropertyValue(v).trim() || fb;
    palette = {
      isDark,
      skyTop: isDark ? '#211b3b' : '#fff2f8',
      skyMid: isDark ? '#2a224a' : '#f7f3ff',
      skyBot: isDark ? '#32264f' : '#fff8ed',
      cloud: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.75)',
      p1: g('--p1-color', '#ff7aa2'),
      p2: g('--p2-color', '#63cfba'),
      pink: g('--pink', '#ff8fab'),
      lavender: g('--lavender', '#b49ef8'),
      mint: g('--mint', '#6fd3b8'),
      butter: g('--butter', '#ffcf66'),
      ink: g('--ink', '#3c2e4a'),
    };
  }

  function syncCanvasResolution() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const tw = Math.round(W * dpr);
    const th = Math.round(H * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function clientToCanvas(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp(((clientX - rect.left) / Math.max(1, rect.width)) * W, 0, W),
      y: clamp(((clientY - rect.top) / Math.max(1, rect.height)) * H, 0, H),
    };
  }

  function triggerBombShake() {
    if (prefersReducedMotion()) return;
    arenaWrap.classList.remove('is-bomb-shake');
    void arenaWrap.offsetWidth;
    arenaWrap.classList.add('is-bomb-shake');
  }

  // ==================== UI & Scoreboard ====================
  function syncSettingsChips() {
    document.querySelectorAll('[data-sl-mode]').forEach((b) => {
      b.classList.toggle('is-selected', b.dataset.slMode === mode);
    });
    document.querySelectorAll('[data-sl-time]').forEach((b) => {
      b.classList.toggle('is-selected', Number(b.dataset.slTime) === durationSec);
    });
    if (phase === 'idle') {
      elTimerPill.textContent = `⏱️ ${durationSec}ث`;
      elEventPill.textContent = mode === 'chaos' ? '🌈 فوضى وقنابل' : '🍓 فواكه فقط';
    }
  }

  function flashComboBadge(isMe, label) {
    const el = isMe ? elMeCombo : elOpCombo;
    if (!el) return;
    el.textContent = label;
    el.classList.remove('hidden');
    clearTimeout(el._hideT);
    el._hideT = setTimeout(() => {
      el.classList.add('hidden');
    }, 1800);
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

    const secs = Math.max(0, Math.ceil(timeLeftSec));
    elTimerPill.textContent = `⏱️ ${secs}ث`;

    const isGolden = phase === 'playing' && timeLeftSec <= 10 && timeLeftSec > 0;
    arenaWrap.classList.toggle('is-frenzy', frenzyLeft > 0 || isGolden);
    arenaWrap.classList.toggle('is-freeze', freezeLeft > 0 && frenzyLeft <= 0);

    if (phase === 'idle') {
      elStatusPill.textContent = 'جاهز ⚔️';
      elEventPill.textContent = mode === 'chaos' ? '🌈 فوضى وقنابل' : '🍓 فواكه فقط';
      elSpecialPill.classList.add('hidden');
    } else if (phase === 'countdown') {
      const n = Math.max(1, Math.ceil((phaseEndMs - performance.now()) / 1000));
      elStatusPill.textContent = `استعد ${n}...`;
      elEventPill.textContent = '⚔️ اسحب سيفك!';
      elSpecialPill.classList.add('hidden');
    } else if (phase === 'finished') {
      elStatusPill.textContent = '🏆 انتهت!';
      elEventPill.textContent = '🎉 جولة رائعة';
      elSpecialPill.classList.add('hidden');
    } else {
      elStatusPill.textContent = `⏱️ ${secs}ث`;
      if (frenzyLeft > 0) {
        elEventPill.textContent = '🌈 مطر الفواكه!';
        elSpecialPill.textContent = `🌈 مطر ${Math.ceil(frenzyLeft)}ث`;
        elSpecialPill.classList.remove('hidden');
      } else if (freezeLeft > 0) {
        elEventPill.textContent = '❄️ تبطيء الزمن!';
        elSpecialPill.textContent = `❄️ بطيء ${Math.ceil(freezeLeft)}ث`;
        elSpecialPill.classList.remove('hidden');
      } else if (isGolden) {
        elEventPill.textContent = '🔥 وقت ذهبي ×2!';
        elSpecialPill.textContent = '🔥 النقاط ×2!';
        elSpecialPill.classList.remove('hidden');
      } else {
        elEventPill.textContent = isBotActive() && !ctx.isDemo() ? '🤖 تدريب' : '⚔️ مباشر!';
        elSpecialPill.classList.add('hidden');
      }
    }
  }

  function showOverlay(emoji, title, desc, btnLabel, showHub = false, statsHtml = '') {
    overlayEmoji.textContent = emoji;
    overlayTitle.textContent = title;
    overlayDesc.textContent = desc;
    btnStart.querySelector('span').textContent = btnLabel;
    btnBackHub.classList.toggle('hidden', !showHub);
    if (statsHtml) {
      summaryStats.innerHTML = statsHtml;
      summaryStats.classList.remove('hidden');
    } else {
      summaryStats.innerHTML = '';
      summaryStats.classList.add('hidden');
    }
    overlay.classList.remove('hidden');
    settingsBar.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  // ==================== VFX Spawners ====================
  function spawnJuiceParticles(x, y, color, count = 14, speed = 240) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.3 + Math.random() * 0.9);
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 3.5 + Math.random() * 5,
        color,
        life: 1,
      });
    }
  }

  function spawnSplash(x, y, color, r = 34) {
    const blobs = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
      const d = r * (0.45 + Math.random() * 0.55);
      blobs.push({ ox: Math.cos(a) * d, oy: Math.sin(a) * d, br: 6 + Math.random() * 10 });
    }
    splashes.push({ x, y, r: r * 0.65, color, blobs, life: 1 });
    if (splashes.length > 18) splashes.shift();
  }

  function spawnSlashFlash(x, y, ang, color) {
    slashFlashes.push({ x, y, ang, color, life: 1 });
  }

  function spawnCallout(x, y, text, color = '#ff5c8a', big = false) {
    floatTexts.push({ x: clamp(x, 78, W - 78), y: clamp(y, 50, H - 50), text, color, big, life: 1 });
  }

  function spawnSlicedHalves(item, cutAngle) {
    const perpX = -Math.sin(cutAngle);
    const perpY = Math.cos(cutAngle);
    const sepSpeed = 115;
    [-1, 1].forEach((side) => {
      halves.push({
        icon: item.def.icon,
        r: item.r,
        x: item.x + perpX * side * 8,
        y: item.y + perpY * side * 8,
        vx: item.vx * 0.55 + perpX * side * sepSpeed,
        vy: Math.min(item.vy * 0.55, -80) + perpY * side * sepSpeed,
        rot: item.rot,
        vrot: side * (3.5 + Math.random() * 3.5),
        cutAngle,
        side,
        life: 1,
      });
    });
  }

  // ==================== Match Lifecycle ====================
  function clearArenaEntities() {
    targets = [];
    halves = [];
    splashes = [];
    particles = [];
    slashFlashes = [];
    floatTexts = [];
    myTrail = [];
    opTrail = [];
    pendingBladePts = [];
    botSlashAnim = null;
    if (swipeComboTimer) {
      clearTimeout(swipeComboTimer);
      swipeComboTimer = null;
    }
    swipeComboCount = 0;
  }

  function resetToIdle() {
    phase = 'idle';
    score1 = 0;
    score2 = 0;
    timeLeftSec = durationSec;
    frenzyLeft = 0;
    freezeLeft = 0;
    clearArenaEntities();
    syncSettingsChips();
    updateScoreboardDOM();
    const waitNote = !ctx.isDemo() && !ctx.isPartnerPresent()
      ? 'يمكنك اللعب الآن ضد روبوت التدريب 🤖 حتى ينضم شريكك، وتتحول الساحة تلقائياً لمواجهة ثنائية!'
      : 'اسحب بإصبعك (أو الماوس) لتقطيع الفواكه والنجوم قبل شريكك! اقطع 3+ بضربة واحدة لكومبو 🔥، فجّر 🌈 مطر الفواكه، واحذر 💣!';
    showOverlay('🍓⚔️✨', 'سيف الفواكه الثنائي!', waitNote, '⚔️ ابدأ التقطيع!', false);
  }

  function startMatchLocal(fromRemote = false) {
    score1 = 0;
    score2 = 0;
    stats.p1Fruits = 0; stats.p2Fruits = 0;
    stats.p1BestCombo = 0; stats.p2BestCombo = 0;
    stats.p1Bombs = 0; stats.p2Bombs = 0;

    timeLeftSec = durationSec;
    frenzyLeft = 0;
    freezeLeft = 0;
    crownCooldown = Math.min(18, durationSec * 0.34);
    spawnTimer = 0.35;
    matchElapsed = 0;
    nextItemId = 1;
    clearArenaEntities();

    phase = 'countdown';
    phaseEndMs = performance.now() + 2400;
    matchEndMs = phaseEndMs + durationSec * 1000;
    hideOverlay();
    syncSettingsChips();
    updateScoreboardDOM();
    sfx.pop();
    announce('بدأت جولة سيف الفواكه الثنائي! استعد.');

    if (!fromRemote && isHostAuth() && !isBotActive()) {
      ctx.send({ type: 'sl_start', mode, durationSec });
    }
  }

  function finishMatch(s1Final = score1, s2Final = score2, remoteStats = null) {
    if (phase === 'finished') return;
    phase = 'finished';
    score1 = s1Final;
    score2 = s2Final;
    timeLeftSec = 0;
    frenzyLeft = 0;
    freezeLeft = 0;
    if (remoteStats) Object.assign(stats, remoteStats);

    const guest = isGuestView();
    const mySc = guest ? score2 : score1;
    const opSc = guest ? score1 : score2;
    const myFr = guest ? stats.p2Fruits : stats.p1Fruits;
    const myCb = guest ? stats.p2BestCombo : stats.p1BestCombo;
    const opName = isBotActive() && !ctx.isDemo() ? 'روبوت التدريب 🤖' : ctx.getPartner().name;

    const isTie = mySc === opSc;
    const iWon = mySc > opSc;

    sfx.win();
    launchConfetti(iWon || isTie ? 80 : 35);
    spawnFloatingEmoji(iWon ? '👑' : isTie ? '💖' : '🍓', 5);

    if (!isBotActive() || ctx.isDemo()) {
      if (isTie) ctx.addScores(2, 2);
      else ctx.addScores(iWon ? 3 : 1, iWon ? 1 : 3);
    }

    const title = isTie
      ? 'تعادل أسطوري! 🤝✨'
      : iWon
        ? `أنت نينجا الفواكه يا ${ctx.getMe().name}! 👑`
        : `فاز ${opName} في هذه الجولة! 🍓`;

    const statsMarkup = `
      <div class="sl-stat-pill"><strong>${mySc} ⭐</strong><span>نقاطك</span></div>
      <div class="sl-stat-pill"><strong>${opSc} ⭐</strong><span>نقاط ${opName}</span></div>
      <div class="sl-stat-pill"><strong>${myFr} 🍓</strong><span>فواكهك المقطّعة</span></div>
      <div class="sl-stat-pill"><strong>×${Math.max(1, myCb)} 🔥</strong><span>أعلى كومبو لك</span></div>
    `;

    showOverlay(
      isTie ? '🤝🍓' : iWon ? '🏆👑' : '🎉🍓',
      title,
      'جولة حماسية سريعة! هل تستعدّان لجولة ثانية؟',
      '🔄 جولة جديدة!',
      true,
      statsMarkup
    );
    updateScoreboardDOM();
    announce(title);
  }

  // ==================== Host Wave Spawner ====================
  function createLaunchItem(key, forcedX = null, sideFrenzy = false) {
    const def = ALL_BY_KEY[key] || FRUIT_TYPES[0];
    const id = nextItemId++;
    let x;
    let y;
    let vx;
    let vy;

    if (sideFrenzy) {
      const fromLeft = Math.random() < 0.5;
      x = fromLeft ? -16 : W + 16;
      y = H * (0.48 + Math.random() * 0.32);
      vx = (fromLeft ? 1 : -1) * (200 + Math.random() * 145);
      vy = -(370 + Math.random() * 150);
    } else {
      x = forcedX !== null ? forcedX : 62 + Math.random() * (W - 124);
      y = H + def.r + 12;
      const aimX = W * (0.24 + Math.random() * 0.52);
      const flightT = 1.32 + Math.random() * 0.34;
      vx = clamp((aimX - x) / flightT, -195, 195);
      vy = -(595 + Math.random() * 125);
    }

    return {
      id,
      k: def.key,
      x: round1(x),
      y: round1(y),
      vx: round1(vx),
      vy: round1(vy),
      r: def.r,
      hp: def.hp || 1,
    };
  }

  function addTargetFromSpec(spec) {
    const def = ALL_BY_KEY[spec.k] || FRUIT_TYPES[0];
    targets.push({
      id: spec.id,
      def,
      x: spec.x,
      y: spec.y,
      vx: spec.vx,
      vy: spec.vy,
      r: spec.r || def.r,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 4.2,
      hp: spec.hp || def.hp || 1,
      maxHp: spec.hp || def.hp || 1,
      alive: true,
      slicedByMe: false,
      lastCrownHitMs: 0,
    });
  }

  function spawnWaveHost() {
    const batch = [];
    const isGolden = timeLeftSec <= 10;

    if (frenzyLeft > 0) {
      // Rapid rainbow frenzy fountain!
      const cnt = 2 + (Math.random() < 0.45 ? 1 : 0);
      for (let i = 0; i < cnt; i++) {
        const key = Math.random() < 0.14
          ? 'star'
          : FRUIT_TYPES[Math.floor(Math.random() * FRUIT_TYPES.length)].key;
        batch.push(createLaunchItem(key, null, true));
      }
      spawnTimer = 0.42;
    } else {
      // Regular escalating waves (2 to 5 items per wave!)
      const progress = clamp(matchElapsed / durationSec, 0, 1);
      const baseCount = isGolden ? 4 : (2 + Math.floor(Math.random() * (progress > 0.45 ? 3 : 2)));
      let bombAdded = false;

      for (let i = 0; i < baseCount; i++) {
        const roll = Math.random();
        let key;
        if (mode === 'chaos' && !bombAdded && roll < (isGolden ? 0.12 : 0.17) && matchElapsed > 3) {
          key = 'bomb';
          bombAdded = true;
        } else if (roll > 0.94 && mode === 'chaos' && matchElapsed > 6) {
          key = Math.random() < 0.58 ? 'rainbow' : 'freeze';
        } else if (roll > 0.85) {
          key = 'star';
        } else {
          key = FRUIT_TYPES[Math.floor(Math.random() * FRUIT_TYPES.length)].key;
        }
        batch.push(createLaunchItem(key));
      }

      // Giant Golden Crown Boss once every ~20s!
      if (crownCooldown <= 0 && timeLeftSec > 7) {
        const crownSpec = createLaunchItem('crown', W / 2 + (Math.random() - 0.5) * 80, false);
        crownSpec.vy = -660;
        crownSpec.vx = round1((W / 2 - crownSpec.x) * 0.5);
        batch.push(crownSpec);
        crownCooldown = 22;
      }

      spawnTimer = isGolden ? 0.88 : (1.28 - progress * 0.28) + Math.random() * 0.35;
    }

    batch.forEach(addTargetFromSpec);
    if (!isBotActive()) {
      ctx.send({ type: 'sl_spawn', items: batch });
    }
  }

  // ==================== Scoring & Slice Resolution ====================
  function addScoreFor(playerNum, delta) {
    if (playerNum === 1) score1 = Math.max(0, score1 + delta);
    else score2 = Math.max(0, score2 + delta);
    updateScoreboardDOM();
  }

  function flushSwipeCombo() {
    if (swipeComboTimer) {
      clearTimeout(swipeComboTimer);
      swipeComboTimer = null;
    }
    const n = swipeComboCount;
    swipeComboCount = 0;
    if (n < 3) return;

    const bonus = n >= 5 ? 8 : n === 4 ? 5 : 3;
    const myNum = myPlayerNum();
    addScoreFor(myNum, bonus);
    if (myNum === 1) stats.p1BestCombo = Math.max(stats.p1BestCombo, n);
    else stats.p2BestCombo = Math.max(stats.p2BestCombo, n);

    const label = n >= 5 ? `👑 أسطوري ×${n}! (+${bonus})` : n === 4 ? `⚡ خارق ×${n}! (+${bonus})` : `🔥 كومبو ×${n}! (+${bonus})`;
    sfx.comboFanfare(n);
    spawnCallout(swipeComboX, swipeComboY - 26, label, '#f06595', true);
    spawnJuiceParticles(swipeComboX, swipeComboY, '#ffcf66', 20, 300);
    flashComboBadge(true, `🔥 كومبو ×${n}`);
    announce(`كومبو ${n} فواكه`);

    if (!isBotActive()) {
      ctx.send({ type: 'sl_combo', by: myNum, count: n, bonus, x: round1(swipeComboX), y: round1(swipeComboY) });
    }
  }

  function applySliceOutcome(item, byPlayer, cutAngle, isLocalTrigger) {
    const isMe = byPlayer === myPlayerNum();
    const isGolden = timeLeftSec <= 10;
    const def = item.def;

    // 1. Giant Boss Crown (5 HP multi-slash battle!)
    if (def.special === 'crown') {
      item.hp -= 1;
      item.vy = Math.min(item.vy, -240); // Bounce crown up playfully on every slash!
      item.vrot = (Math.random() - 0.5) * 8;
      spawnJuiceParticles(item.x, item.y, '#ffcf66', 10, 220);
      spawnSlashFlash(item.x, item.y, cutAngle, isMe ? palette.p1 : palette.p2);

      if (item.hp > 0) {
        addScoreFor(byPlayer, 1);
        sfx.fruitSplat(6 - item.hp);
        spawnCallout(item.x, item.y - 24, `👑 +1 (${item.hp})`, '#e6a825');
      } else {
        item.alive = false;
        const pts = isGolden ? 15 : 10;
        addScoreFor(byPlayer, pts);
        if (byPlayer === 1) stats.p1Fruits += 1; else stats.p2Fruits += 1;
        sfx.frenzyStart();
        spawnSlicedHalves(item, cutAngle);
        spawnSplash(item.x, item.y, '#ffcf66', 54);
        spawnJuiceParticles(item.x, item.y, '#ffcf66', 32, 340);
        spawnCallout(item.x, item.y, `👑 جاكبوت +${pts}!!`, '#e6a825', true);
        if (isMe) launchConfetti(35);
        spawnFloatingEmoji('👑', 4);
      }
      return;
    }

    // 2. Cute Grumpy Bomb!
    item.alive = false;
    if (def.special === 'bomb') {
      addScoreFor(byPlayer, def.pts); // -4
      if (byPlayer === 1) stats.p1Bombs += 1; else stats.p2Bombs += 1;
      sfx.bombPoof();
      spawnSplash(item.x, item.y, '#5a4d70', 46);
      spawnJuiceParticles(item.x, item.y, '#7b6c94', 22, 280);
      spawnJuiceParticles(item.x, item.y, '#ff9f43', 14, 240);
      spawnCallout(item.x, item.y, isMe ? '💣 بوووم! -4' : '😂 الشريك قطع قنبلة!', '#6d598a', true);
      if (isMe) {
        triggerBombShake();
        swipeComboCount = 0;
        announce('قطعت قنبلة! ناقص أربع نقاط');
      }
      return;
    }

    // 3. Regular Fruit, Golden Star, Rainbow Frenzy, Freeze Crystal
    const mult = isGolden ? 2 : 1;
    const pts = def.pts * mult;
    addScoreFor(byPlayer, pts);
    if (byPlayer === 1) stats.p1Fruits += 1; else stats.p2Fruits += 1;

    spawnSlicedHalves(item, cutAngle);
    spawnSplash(item.x, item.y, def.juice, item.r * 1.1);
    spawnJuiceParticles(item.x, item.y, def.color, 14, 240);
    spawnSlashFlash(item.x, item.y, cutAngle, isMe ? palette.p1 : palette.p2);

    if (def.special === 'frenzy') {
      frenzyLeft = 6.0;
      sfx.frenzyStart();
      spawnCallout(item.x, item.y, '🌈 مطر الفواكه!! 🔥', '#f06595', true);
      spawnFloatingEmoji('🌈', 4);
      flashComboBadge(isMe, '🌈 مطر الفواكه!');
      announce('انطلق مطر الفواكه!');
      updateScoreboardDOM();
    } else if (def.special === 'freeze') {
      freezeLeft = 4.6;
      sfx.powerup();
      spawnCallout(item.x, item.y, '❄️ تبطيء الزمن! ✨', '#4ba4c7', true);
      flashComboBadge(isMe, '❄️ بطيء!');
      announce('تبطيء الزمن!');
      updateScoreboardDOM();
    } else if (def.special === 'star') {
      sfx.powerup();
      spawnJuiceParticles(item.x, item.y, '#ffcf66', 20, 290);
      spawnCallout(item.x, item.y, `🌟 +${pts}!`, '#e6a825', true);
    } else {
      if (isLocalTrigger) {
        swipeComboCount += 1;
        swipeComboX = item.x;
        swipeComboY = item.y;
        sfx.fruitSplat(swipeComboCount);
        if (swipeComboTimer) clearTimeout(swipeComboTimer);
        swipeComboTimer = setTimeout(flushSwipeCombo, 210);
      } else {
        sfx.fruitSplat(1);
      }
      if (isMe || mult > 1) {
        spawnCallout(item.x, item.y, `+${pts}`, isMe ? palette.p1 : palette.p2, false);
      }
    }
  }

  function handleLocalBladeSegment(x1, y1, x2, y2) {
    if (phase !== 'playing') return;
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const now = performance.now();
    if (dist > 28 && now - lastSwipeSfxMs > 170) {
      lastSwipeSfxMs = now;
      sfx.bladeSwipe();
    }

    const cutAngle = dist > 1 ? Math.atan2(y2 - y1, x2 - x1) : -0.5;
    const myNum = myPlayerNum();

    for (const item of targets) {
      if (!item.alive) continue;
      const d = distPointToSegment(item.x, item.y, x1, y1, x2, y2);
      if (d > item.r + 12) continue;

      if (item.def.special === 'crown') {
        if (now - item.lastCrownHitMs < 130) continue; // Prevents 1 drag frame counting 5 hits instantly
        item.lastCrownHitMs = now;
      } else if (item.slicedByMe) {
        continue;
      }

      item.slicedByMe = true;
      applySliceOutcome(item, myNum, cutAngle, true);

      if (!isBotActive()) {
        ctx.send({
          type: 'sl_hit',
          id: item.id,
          by: myNum,
          ang: round1(cutAngle),
        });
      }
    }
  }

  // ==================== Mishmish / Training Bot AI ====================
  function stepBotAI(dt) {
    if (!isBotActive() || phase !== 'playing') return;
    if (botSlashAnim) {
      botSlashAnim.t += dt * 4.5;
      const p = clamp(botSlashAnim.t, 0, 1);
      const bx = botSlashAnim.x1 + (botSlashAnim.x2 - botSlashAnim.x1) * p;
      const by = botSlashAnim.y1 + (botSlashAnim.y2 - botSlashAnim.y1) * p;
      opTrail.push({ x: bx, y: by, life: 1 });
      if (opTrail.length > 16) opTrail.shift();
      if (p >= 1) botSlashAnim = null;
      return;
    }

    botSwipeCooldown -= dt;
    if (botSwipeCooldown > 0) return;

    // Pick a nice mid-air non-bomb fruit (occasionally playfully slices a bomb 5% of the time!)
    const candidates = targets.filter((t) => t.alive && t.y < H - 70 && t.y > 60 && (t.def.special !== 'bomb' || Math.random() < 0.04));
    if (candidates.length === 0) {
      botSwipeCooldown = 0.25;
      return;
    }

    // Prefer crown or star if present
    candidates.sort((a, b) => (b.def.pts || 1) - (a.def.pts || 1));
    const pick = candidates[0];
    const ang = -0.6 + Math.random() * 1.2;
    const len = 68;
    botSlashAnim = {
      x1: pick.x - Math.cos(ang) * len,
      y1: pick.y - Math.sin(ang) * len,
      x2: pick.x + Math.cos(ang) * len,
      y2: pick.y + Math.sin(ang) * len,
      t: 0,
    };

    applySliceOutcome(pick, 2, ang, false);
    if (pick.def.special !== 'bomb' && pick.def.special !== 'crown' && Math.random() < 0.16) {
      stats.p2BestCombo = Math.max(stats.p2BestCombo, 3);
    }
    botSwipeCooldown = frenzyLeft > 0 ? 0.45 : (0.95 + Math.random() * 0.75);
  }

  // ==================== Physics & Simulation Step ====================
  function stepSimulation(dt) {
    const now = performance.now();

    // Soft clouds drift
    for (const c of clouds) {
      c.x += c.spd * dt;
      if (c.x > W + 70) c.x = -70;
    }

    // Countdown (exact wall clock!)
    if (phase === 'countdown') {
      const prevSec = Math.ceil(timeLeftSec);
      const rem = Math.max(0, (phaseEndMs - now) / 1000);
      timeLeftSec = rem;
      if (Math.ceil(rem) !== prevSec && rem > 0) {
        sfx.tick();
        updateScoreboardDOM();
      }
      if (rem <= 0) {
        phase = 'playing';
        timeLeftSec = durationSec;
        matchEndMs = now + durationSec * 1000;
        sfx.slam();
        spawnCallout(W / 2, H / 2, '⚔️ انطلق!!', '#f06595', true);
        updateScoreboardDOM();
      }
      return;
    }

    if (phase === 'playing') {
      const prevSec = Math.ceil(timeLeftSec);
      timeLeftSec = Math.max(0, (matchEndMs - now) / 1000);
      matchElapsed += dt;

      if (frenzyLeft > 0) frenzyLeft = Math.max(0, frenzyLeft - dt);
      if (freezeLeft > 0) freezeLeft = Math.max(0, freezeLeft - dt);
      if (crownCooldown > 0) crownCooldown -= dt;

      if (Math.ceil(timeLeftSec) !== prevSec) {
        if (Math.ceil(timeLeftSec) === 10) {
          sfx.levelUp();
          spawnCallout(W / 2, H / 2, '🔥 آخر 10 ثوانٍ • النقاط ×2!', '#e6a825', true);
        } else if (Math.ceil(timeLeftSec) <= 3 && timeLeftSec > 0) {
          sfx.tick();
        }
        updateScoreboardDOM();
      }

      // Host spawns waves & syncs clock/scores
      if (isHostAuth()) {
        spawnTimer -= dt;
        if (spawnTimer <= 0 && timeLeftSec > 1.2) {
          spawnWaveHost();
        }

        if (!isBotActive() && now - lastSyncSentMs >= SYNC_INTERVAL_MS) {
          lastSyncSentMs = now;
          ctx.send({
            type: 'sl_sync',
            s1: score1,
            s2: score2,
            rem: round1(timeLeftSec),
            frz: round1(freezeLeft),
            frn: round1(frenzyLeft),
          });
        }

        if (timeLeftSec <= 0) {
          if (!isBotActive()) {
            ctx.send({ type: 'sl_end', s1: score1, s2: score2, stats });
          }
          finishMatch(score1, score2, stats);
          return;
        }
      }

      stepBotAI(dt);
    }

    // Move flying targets (slowed down gracefully during Freeze!)
    const timeScale = freezeLeft > 0 ? 0.48 : 1.0;
    const sdt = dt * timeScale;
    for (let i = targets.length - 1; i >= 0; i--) {
      const t = targets[i];
      if (!t.alive) {
        targets.splice(i, 1);
        continue;
      }
      t.x += t.vx * sdt;
      t.y += t.vy * sdt;
      t.vy += GRAVITY * sdt;
      t.rot += t.vrot * sdt;

      // Keep gracefully inside left/right edges with subtle bounce
      if (t.x < t.r + 6 && t.vx < 0) { t.x = t.r + 6; t.vx = Math.abs(t.vx) * 0.7; }
      if (t.x > W - t.r - 6 && t.vx > 0) { t.x = W - t.r - 6; t.vx = -Math.abs(t.vx) * 0.7; }

      // Despawn when fallen below screen
      if (t.y > H + 90 && t.vy > 0) {
        targets.splice(i, 1);
      }
    }

    // Update flying sliced halves
    for (let i = halves.length - 1; i >= 0; i--) {
      const h = halves[i];
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.vy += GRAVITY * 1.08 * dt;
      h.rot += h.vrot * dt;
      h.life -= dt * 1.15;
      if (h.life <= 0 || h.y > H + 90) halves.splice(i, 1);
    }

    // Update splashes, particles, flashes, callouts
    for (let i = splashes.length - 1; i >= 0; i--) {
      splashes[i].life -= dt * 0.38;
      if (splashes[i].life <= 0) splashes.splice(i, 1);
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      p.life -= dt * 1.9;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = slashFlashes.length - 1; i >= 0; i--) {
      slashFlashes[i].life -= dt * 4.5;
      if (slashFlashes[i].life <= 0) slashFlashes.splice(i, 1);
    }
    for (let i = floatTexts.length - 1; i >= 0; i--) {
      floatTexts[i].life -= dt * 1.05;
      if (floatTexts[i].life <= 0) floatTexts.splice(i, 1);
    }

    // Fade blade trails smoothly
    for (let i = myTrail.length - 1; i >= 0; i--) {
      myTrail[i].life -= dt * 5.8;
      if (myTrail[i].life <= 0) myTrail.splice(i, 1);
    }
    for (let i = opTrail.length - 1; i >= 0; i--) {
      opTrail[i].life -= dt * 5.2;
      if (opTrail[i].life <= 0) opTrail.splice(i, 1);
    }

    // Flush remote blade stream
    if (!isBotActive() && pendingBladePts.length > 0 && now - lastBladeSentMs >= BLADE_SEND_MS) {
      lastBladeSentMs = now;
      ctx.send({ type: 'sl_blade', pts: pendingBladePts.splice(0, 6) });
    }
  }

  // ==================== Canvas Rendering (60fps Juicy Pastel Sky) ====================
  function drawBladeRibbon(trail, color) {
    if (trail.length < 2) return;
    ctx2d.save();
    ctx2d.lineCap = 'round';
    ctx2d.lineJoin = 'round';

    // Outer neon ribbon glow
    for (let i = 1; i < trail.length; i++) {
      const prev = trail[i - 1];
      const curr = trail[i];
      const ratio = i / trail.length;
      const alpha = Math.min(prev.life, curr.life);
      if (alpha <= 0.02) continue;

      ctx2d.strokeStyle = color;
      ctx2d.globalAlpha = alpha * 0.65;
      ctx2d.lineWidth = Math.max(2, ratio * 16 * alpha);
      ctx2d.beginPath();
      ctx2d.moveTo(prev.x, prev.y);
      ctx2d.lineTo(curr.x, curr.y);
      ctx2d.stroke();

      // Luminous white core
      ctx2d.strokeStyle = '#ffffff';
      ctx2d.globalAlpha = alpha * 0.92;
      ctx2d.lineWidth = Math.max(1, ratio * 6 * alpha);
      ctx2d.beginPath();
      ctx2d.moveTo(prev.x, prev.y);
      ctx2d.lineTo(curr.x, curr.y);
      ctx2d.stroke();
    }
    ctx2d.restore();
  }

  function render() {
    readThemePalette();
    const isGolden = phase === 'playing' && timeLeftSec <= 10;

    // 1. Pastel Sky Gradient
    const grad = ctx2d.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, palette.skyTop);
    grad.addColorStop(0.55, palette.skyMid);
    grad.addColorStop(1, palette.skyBot);
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, W, H);

    // Special atmosphere tint overlays
    if (frenzyLeft > 0) {
      const fGrad = ctx2d.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.8);
      fGrad.addColorStop(0, 'rgba(255, 207, 102, 0.12)');
      fGrad.addColorStop(1, 'rgba(255, 122, 162, 0.24)');
      ctx2d.fillStyle = fGrad;
      ctx2d.fillRect(0, 0, W, H);
    } else if (freezeLeft > 0) {
      ctx2d.fillStyle = 'rgba(126, 200, 227, 0.16)';
      ctx2d.fillRect(0, 0, W, H);
    } else if (isGolden) {
      ctx2d.fillStyle = 'rgba(255, 207, 102, 0.12)';
      ctx2d.fillRect(0, 0, W, H);
    }

    // 2. Soft Drifting Clouds
    ctx2d.save();
    ctx2d.fillStyle = palette.cloud;
    for (const c of clouds) {
      ctx2d.beginPath();
      ctx2d.arc(c.x, c.y, 24 * c.s, 0, Math.PI * 2);
      ctx2d.arc(c.x + 22 * c.s, c.y - 6 * c.s, 19 * c.s, 0, Math.PI * 2);
      ctx2d.arc(c.x - 20 * c.s, c.y - 3 * c.s, 17 * c.s, 0, Math.PI * 2);
      ctx2d.fill();
    }
    ctx2d.restore();

    // 3. Fading Juice Splashes on Sky Backdrop
    for (const sp of splashes) {
      ctx2d.save();
      ctx2d.globalAlpha = Math.max(0, sp.life * 0.28);
      ctx2d.fillStyle = sp.color;
      ctx2d.beginPath();
      ctx2d.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
      for (const b of sp.blobs) {
        ctx2d.moveTo(sp.x + b.ox + b.br, sp.y + b.oy);
        ctx2d.arc(sp.x + b.ox, sp.y + b.oy, b.br, 0, Math.PI * 2);
      }
      ctx2d.fill();
      ctx2d.restore();
    }

    // 4. Sliced Flying Halves
    for (const h of halves) {
      ctx2d.save();
      ctx2d.globalAlpha = Math.max(0, Math.min(1, h.life * 1.4));
      ctx2d.translate(h.x, h.y);
      ctx2d.rotate(h.rot);
      ctx2d.beginPath();
      if (h.side < 0) ctx2d.rect(-h.r * 1.4, -h.r * 1.4, h.r * 1.4, h.r * 2.8);
      else ctx2d.rect(0, -h.r * 1.4, h.r * 1.4, h.r * 2.8);
      ctx2d.clip();
      ctx2d.fillStyle = '#000000';
      ctx2d.font = `${Math.round(h.r * 1.75)}px sans-serif`;
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText(h.icon, 0, 2);
      ctx2d.restore();
    }

    // 5. Active Flying Fruits & Specials
    const nowSec = performance.now() / 1000;
    for (const t of targets) {
      if (!t.alive) continue;
      ctx2d.save();
      ctx2d.translate(t.x, t.y);

      // Special aura rings
      if (t.def.special === 'bomb') {
        const pulse = 1 + Math.sin(nowSec * 14) * 0.1;
        ctx2d.beginPath();
        ctx2d.arc(0, 0, t.r * 1.25 * pulse, 0, Math.PI * 2);
        ctx2d.fillStyle = 'rgba(240, 80, 110, 0.22)';
        ctx2d.fill();
        ctx2d.lineWidth = 2.5;
        ctx2d.strokeStyle = 'rgba(240, 80, 110, 0.78)';
        ctx2d.stroke();
      } else if (t.def.special) {
        const auraR = t.r * (t.def.special === 'crown' ? 1.55 : 1.42);
        const aura = ctx2d.createRadialGradient(0, 0, 6, 0, 0, auraR);
        aura.addColorStop(0, `${t.def.color}88`);
        aura.addColorStop(1, `${t.def.color}00`);
        ctx2d.fillStyle = aura;
        ctx2d.beginPath();
        ctx2d.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx2d.fill();
      } else {
        // Subtle soft pastel sticker backing makes every fruit pop!
        ctx2d.beginPath();
        ctx2d.arc(0, 0, t.r * 0.96, 0, Math.PI * 2);
        ctx2d.fillStyle = `${t.def.juice}38`;
        ctx2d.fill();
      }

      // Reset to opaque fillStyle + soft drop shadow so color emojis render at 100% vibrancy!
      ctx2d.rotate(t.rot);
      ctx2d.fillStyle = '#000000';
      ctx2d.shadowColor = 'rgba(60, 46, 74, 0.22)';
      ctx2d.shadowBlur = 8;
      ctx2d.shadowOffsetY = 3;
      ctx2d.font = `${Math.round(t.r * 1.72)}px sans-serif`;
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText(t.def.icon, 0, 2);
      ctx2d.restore();

      // Boss Crown HP indicator above crown
      if (t.def.special === 'crown') {
        ctx2d.save();
        const barW = 54;
        const barH = 7;
        const bx = t.x - barW / 2;
        const by = t.y - t.r - 14;
        ctx2d.fillStyle = 'rgba(255,255,255,0.9)';
        ctx2d.fillRect(bx - 2, by - 2, barW + 4, barH + 4);
        ctx2d.fillStyle = '#f06595';
        ctx2d.fillRect(bx, by, barW * (t.hp / t.maxHp), barH);
        ctx2d.restore();
      }
    }

    // 6. Crisp Slash Cut Flashes
    for (const sf of slashFlashes) {
      ctx2d.save();
      ctx2d.globalAlpha = Math.max(0, sf.life);
      ctx2d.translate(sf.x, sf.y);
      ctx2d.rotate(sf.ang);
      ctx2d.strokeStyle = '#ffffff';
      ctx2d.lineWidth = 4 * sf.life;
      ctx2d.beginPath();
      ctx2d.moveTo(-46, 0);
      ctx2d.lineTo(46, 0);
      ctx2d.stroke();
      ctx2d.restore();
    }

    // 7. Juice Droplets & Sparks
    for (const p of particles) {
      ctx2d.save();
      ctx2d.globalAlpha = Math.max(0, p.life);
      ctx2d.fillStyle = p.color;
      ctx2d.beginPath();
      ctx2d.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.restore();
    }

    // 8. Dual Glowing Blade Ribbons (Partner behind, Mine on top!)
    drawBladeRibbon(opTrail, palette.p2);
    drawBladeRibbon(myTrail, palette.p1);

    // 9. Floating Callouts
    for (const ft of floatTexts) {
      const lift = (1 - ft.life) * 48;
      ctx2d.save();
      ctx2d.globalAlpha = Math.min(1, ft.life * 1.45);
      ctx2d.font = ft.big
        ? '800 24px "Baloo Bhaijaan 2", Tajawal, sans-serif'
        : '800 19px "Baloo Bhaijaan 2", Tajawal, sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.lineWidth = 5;
      ctx2d.strokeStyle = '#ffffff';
      ctx2d.strokeText(ft.text, ft.x, ft.y - lift);
      ctx2d.fillStyle = ft.color;
      ctx2d.fillText(ft.text, ft.x, ft.y - lift);
      ctx2d.restore();
    }

    // 10. Countdown Big Number
    if (phase === 'countdown') {
      const num = Math.max(1, Math.ceil((phaseEndMs - performance.now()) / 1000));
      ctx2d.save();
      ctx2d.font = '800 76px "Baloo Bhaijaan 2", sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.lineWidth = 10;
      ctx2d.strokeStyle = '#ffffff';
      ctx2d.strokeText(String(num), W / 2, H / 2);
      ctx2d.fillStyle = palette.p1;
      ctx2d.fillText(String(num), W / 2, H / 2);
      ctx2d.restore();
    }
  }

  // ==================== Main 60fps Loop ====================
  function loop(nowMs) {
    if (!isOpen) return;
    if (!lastFrameMs) lastFrameMs = nowMs;
    const dt = Math.min(0.034, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    stepSimulation(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  // ==================== Pointer & Touch Controls ====================
  function recordLocalSlashPoint(pt) {
    myTrail.push({ x: pt.x, y: pt.y, life: 1 });
    if (myTrail.length > 20) myTrail.shift();
    if (!isBotActive()) {
      pendingBladePts.push([round1(pt.x), round1(pt.y)]);
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (phase !== 'playing') return;
    isSlashing = true;
    activePointerId = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    const pt = clientToCanvas(e.clientX, e.clientY);
    prevPtr = pt;
    recordLocalSlashPoint(pt);
    // Single tap/click also slices anything right under the finger (accessible non-drag fallback!)
    handleLocalBladeSegment(pt.x - 14, pt.y - 14, pt.x + 14, pt.y + 14);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (phase !== 'playing' || !isSlashing) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    const pt = clientToCanvas(e.clientX, e.clientY);
    if (prevPtr) {
      handleLocalBladeSegment(prevPtr.x, prevPtr.y, pt.x, pt.y);
    }
    prevPtr = pt;
    recordLocalSlashPoint(pt);
  });

  function stopSlash() {
    isSlashing = false;
    activePointerId = null;
    prevPtr = null;
    if (swipeComboCount >= 3) flushSwipeCombo();
  }

  canvas.addEventListener('pointerup', stopSlash);
  canvas.addEventListener('pointercancel', stopSlash);
  canvas.addEventListener('lostpointercapture', stopSlash);

  // Keyboard accessible quick-slash when canvas is focused (Space / Enter slices nearest safe fruit)
  canvas.addEventListener('keydown', (e) => {
    if (phase !== 'playing') return;
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      const safe = targets.find((t) => t.alive && t.def.special !== 'bomb' && t.y < H - 10);
      if (safe) {
        recordLocalSlashPoint({ x: safe.x - 36, y: safe.y + 22 });
        recordLocalSlashPoint({ x: safe.x + 36, y: safe.y - 22 });
        handleLocalBladeSegment(safe.x - 36, safe.y + 22, safe.x + 36, safe.y - 22);
      }
    }
  });

  // Settings & Start Controls (Synced!)
  function broadcastSettings() {
    syncSettingsChips();
    if (!isBotActive()) {
      ctx.send({ type: 'sl_settings', mode, durationSec });
    }
  }

  document.querySelectorAll('[data-sl-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      mode = btn.dataset.slMode;
      broadcastSettings();
    });
  });

  document.querySelectorAll('[data-sl-time]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      durationSec = Number(btn.dataset.slTime) || 60;
      if (phase === 'idle') timeLeftSec = durationSec;
      broadcastSettings();
    });
  });

  function requestOrStartMatch() {
    sfx.pop();
    if (isHostAuth()) {
      startMatchLocal(false);
    } else {
      ctx.send({ type: 'sl_req_start', mode, durationSec });
      elStatusPill.textContent = 'جاري البدء...';
    }
  }

  btnStart.addEventListener('click', requestOrStartMatch);
  btnRestart.addEventListener('click', requestOrStartMatch);

  // ==================== Public Controller API ====================
  return {
    open() {
      isOpen = true;
      lastFrameMs = 0;
      syncCanvasResolution();
      readThemePalette();
      syncSettingsChips();
      if (phase === 'idle' || phase === 'finished') {
        resetToIdle();
      } else {
        updateScoreboardDOM();
      }
      if (!rafId) rafId = requestAnimationFrame(loop);
    },

    close() {
      isOpen = false;
      stopSlash();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      phase = 'idle';
      clearArenaEntities();
    },

    onMessage(msg) {
      if (!msg || !msg.type) return;

      if (msg.type === 'sl_settings') {
        if (msg.mode) mode = msg.mode;
        if (msg.durationSec) durationSec = Number(msg.durationSec);
        if (phase === 'idle') timeLeftSec = durationSec;
        syncSettingsChips();
        updateScoreboardDOM();
        showToast(`🍓 تم التحديث: ${mode === 'chaos' ? 'فوضى وقنابل 🌈' : 'فواكه فقط 🍓'} • ${durationSec}ث`);
        return;
      }

      if (msg.type === 'sl_req_start') {
        if (msg.mode) mode = msg.mode;
        if (msg.durationSec) durationSec = Number(msg.durationSec);
        if (isHostAuth()) startMatchLocal(false);
        return;
      }

      if (msg.type === 'sl_start') {
        if (msg.mode) mode = msg.mode;
        if (msg.durationSec) durationSec = Number(msg.durationSec);
        startMatchLocal(true);
        return;
      }

      if (msg.type === 'sl_spawn' && Array.isArray(msg.items)) {
        if (!isHostAuth()) {
          msg.items.forEach(addTargetFromSpec);
        }
        return;
      }

      if (msg.type === 'sl_blade' && Array.isArray(msg.pts)) {
        for (const pt of msg.pts) {
          if (Array.isArray(pt) && pt.length >= 2) {
            opTrail.push({ x: Number(pt[0]), y: Number(pt[1]), life: 1 });
            if (opTrail.length > 20) opTrail.shift();
          }
        }
        return;
      }

      if (msg.type === 'sl_hit') {
        const item = targets.find((t) => t.id === msg.id && t.alive);
        if (item) {
          applySliceOutcome(item, Number(msg.by), Number(msg.ang) || -0.5, false);
        } else {
          // Simultaneous dual-slice grace (both sliced same fruit within 40ms RTT!)
          const byNum = Number(msg.by);
          if (byNum !== myPlayerNum()) {
            addScoreFor(byNum, 1);
          }
        }
        return;
      }

      if (msg.type === 'sl_combo') {
        const byNum = Number(msg.by);
        const bonus = Number(msg.bonus) || 3;
        const cnt = Number(msg.count) || 3;
        addScoreFor(byNum, bonus);
        if (byNum === 1) stats.p1BestCombo = Math.max(stats.p1BestCombo, cnt);
        else stats.p2BestCombo = Math.max(stats.p2BestCombo, cnt);
        spawnCallout(Number(msg.x) || W / 2, Number(msg.y) || H / 2, `🔥 الشريك ×${cnt}! (+${bonus})`, palette.p2, true);
        flashComboBadge(false, `🔥 كومبو ×${cnt}`);
        return;
      }

      if (msg.type === 'sl_sync') {
        if (isHostAuth()) return;
        score1 = Number(msg.s1) || 0;
        score2 = Number(msg.s2) || 0;
        if (typeof msg.rem === 'number' && phase === 'playing') {
          timeLeftSec = msg.rem;
          matchEndMs = performance.now() + msg.rem * 1000;
        }
        if (typeof msg.frz === 'number') freezeLeft = msg.frz;
        if (typeof msg.frn === 'number') frenzyLeft = msg.frn;
        updateScoreboardDOM();
        return;
      }

      if (msg.type === 'sl_end') {
        finishMatch(Number(msg.s1) || score1, Number(msg.s2) || score2, msg.stats || null);
      }
    },
  };
}
