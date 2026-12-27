// ============================================================================
// لعبة Meriem 👑💖 — View 9: Watch Party Cinema Room (سينما Meriem 🍿🎬)
// Multi-Platform Synced Cinema: YouTube API • Vimeo API • Dailymotion • Twitch
// SoundCloud • Spotify • Direct MP4/HLS • Local File Sync • PC Tab Screen Share
// ============================================================================

import { sfx, showToast } from '../sound.js';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const SPEEDS = [1, 1.25, 1.5, 0.75];
const DRIFT_TOLERANCE_SEC = 1.8;

const DRM_DOMAINS = ['netflix.com', 'shahid.mbc.net', 'disneyplus.com', 'primevideo.com', 'osn.com', 'watchit.com', 'starzplay.com'];

let ytApiPromise = null;
let vimeoApiPromise = null;
let hlsLibPromise = null;

function loadScriptOnce(src, checkReady, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (checkReady()) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${src}"]`);
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ok) resolve();
      else reject(new Error('Script load failed'));
    };
    const timer = setTimeout(() => finish(checkReady()), timeoutMs);

    if (existing) {
      const poll = setInterval(() => {
        if (checkReady()) {
          clearInterval(poll);
          finish(true);
        }
      }, 120);
      setTimeout(() => clearInterval(poll), timeoutMs);
      return;
    }

    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => {
      if (checkReady()) finish(true);
      else {
        const poll = setInterval(() => {
          if (checkReady()) {
            clearInterval(poll);
            finish(true);
          }
        }, 80);
        setTimeout(() => clearInterval(poll), timeoutMs);
      }
    };
    s.onerror = () => finish(false);
    document.head.appendChild(s);
  });
}

function loadYouTubeAPI() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (!ytApiPromise) {
    ytApiPromise = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      const timer = setTimeout(() => {
        if (window.YT && window.YT.Player) resolve();
        else reject(new Error('YouTube API timeout'));
      }, 8000);

      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        if (typeof prev === 'function') prev();
        resolve();
      };

      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      s.onerror = () => {
        clearTimeout(timer);
        ytApiPromise = null;
        reject(new Error('YouTube API error'));
      };
      document.head.appendChild(s);
    });
  }
  return ytApiPromise;
}

function loadVimeoAPI() {
  if (window.Vimeo && window.Vimeo.Player) return Promise.resolve();
  if (!vimeoApiPromise) {
    vimeoApiPromise = loadScriptOnce(
      'https://player.vimeo.com/api/player.js',
      () => Boolean(window.Vimeo && window.Vimeo.Player)
    ).catch((err) => {
      vimeoApiPromise = null;
      throw err;
    });
  }
  return vimeoApiPromise;
}

function loadHlsLib() {
  if (window.Hls) return Promise.resolve();
  if (!hlsLibPromise) {
    hlsLibPromise = loadScriptOnce(
      'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js',
      () => Boolean(window.Hls)
    ).catch((err) => {
      hlsLibPromise = null;
      throw err;
    });
  }
  return hlsLibPromise;
}

function parseStartSeconds(rawT) {
  if (!rawT) return 0;
  if (/^\d+$/.test(rawT)) return Number(rawT);
  const m = rawT.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(r).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function parseMediaUrl(rawInput, customTitle = '') {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return { error: 'الرجاء لصق رابط فيديو أولاً 🎬' };

  // Extract URL even if pasted with Arabic share text from mobile YouTube/WhatsApp
  const urlMatch = trimmed.match(/https?:\/\/[^\s]+/i);
  let candidate = urlMatch ? urlMatch[0] : trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { error: 'الرابط غير صالح! تأكد من نسخ الرابط بالكامل 🔗' };
  }

  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const path = parsed.pathname;

  if (DRM_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
    return {
      drm: true,
      error: 'ℹ️ منصات مثل نتفلكس وشاهد محمية ضد التضمين المباشر — افتحها في تبويب الكمبيوتر واضغط «🖥️ بث تبويب» لمشاهدتها معاً!',
    };
  }

  // 1. YouTube (watch, youtu.be, shorts, live, embed)
  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    let ytId = '';
    if (host === 'youtu.be') {
      ytId = path.split('/').filter(Boolean)[0] || '';
    } else if (path === '/watch') {
      ytId = parsed.searchParams.get('v') || '';
    } else {
      const m = path.match(/^\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/);
      if (m) ytId = m[1];
    }
    ytId = ytId.slice(0, 11);
    if (!/^[A-Za-z0-9_-]{11}$/.test(ytId)) {
      return { error: 'تعذر استخراج كود فيديو يوتيوب — انسخ رابط الفيديو مباشرة ▶️' };
    }
    const startSec = parseStartSeconds(parsed.searchParams.get('t') || parsed.searchParams.get('start'));
    return {
      platform: 'youtube',
      id: ytId,
      url: `https://www.youtube.com/watch?v=${ytId}`,
      title: customTitle || `فيديو يوتيوب (${ytId})`,
      badge: '▶️ يوتيوب',
      syncMode: 'full',
      startSec,
    };
  }

  // 2. Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = path.match(/\/(\d{6,12})/);
    if (m) {
      return {
        platform: 'vimeo',
        id: m[1],
        url: `https://vimeo.com/${m[1]}`,
        embedUrl: `https://player.vimeo.com/video/${m[1]}?dnt=1&title=0&byline=0`,
        title: customTitle || `فيديو فيميو #${m[1]}`,
        badge: '🎬 فيميو',
        syncMode: 'full',
      };
    }
  }

  // 3. Dailymotion
  if (host === 'dailymotion.com' || host === 'dai.ly' || host === 'geo.dailymotion.com') {
    let dmId = parsed.searchParams.get('video') || '';
    if (!dmId) {
      const m = path.match(/(?:\/video\/|^\/)([A-Za-z0-9]+)/);
      if (m) dmId = m[1];
    }
    if (dmId) {
      return {
        platform: 'dailymotion',
        id: dmId,
        url: `https://www.dailymotion.com/video/${dmId}`,
        embedUrl: `https://geo.dailymotion.com/player.html?video=${encodeURIComponent(dmId)}`,
        title: customTitle || `فيديو ديلي موشن (${dmId})`,
        badge: '📺 ديلي موشن',
        syncMode: 'embed',
      };
    }
  }

  // 4. Twitch (Live Channel or VOD)
  if (host === 'twitch.tv' || host === 'm.twitch.tv') {
    const parent = location.hostname || 'localhost';
    const vodMatch = path.match(/^\/videos\/(\d+)/);
    if (vodMatch) {
      return {
        platform: 'twitch',
        id: `vod_${vodMatch[1]}`,
        url: parsed.toString(),
        embedUrl: `https://player.twitch.tv/?video=${vodMatch[1]}&parent=${encodeURIComponent(parent)}&autoplay=true`,
        title: customTitle || `بث تويتش #${vodMatch[1]}`,
        badge: '💜 تويتش',
        syncMode: 'embed',
      };
    }
    const chan = path.split('/').filter(Boolean)[0];
    if (chan && !['directory', 'settings', 'downloads'].includes(chan)) {
      return {
        platform: 'twitch',
        id: `ch_${chan}`,
        url: parsed.toString(),
        embedUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(chan)}&parent=${encodeURIComponent(parent)}&autoplay=true`,
        title: customTitle || `بث مباشر: ${chan}`,
        badge: '💜 تويتش مباشر',
        syncMode: 'embed',
      };
    }
  }

  // 5. SoundCloud
  if (host === 'soundcloud.com' || host === 'm.soundcloud.com' || host === 'on.soundcloud.com') {
    return {
      platform: 'soundcloud',
      id: parsed.toString(),
      url: parsed.toString(),
      embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(parsed.toString())}&color=%23f06595&auto_play=true&visual=true`,
      title: customTitle || 'مقطع ساوند كلاود 🎵',
      badge: '🎵 ساوند كلاود',
      syncMode: 'embed',
    };
  }

  // 6. Spotify
  if (host === 'open.spotify.com') {
    const m = path.match(/^\/(?:intl-[a-z-]+\/)?(track|album|playlist|episode|show)\/([A-Za-z0-9]+)/i);
    if (m) {
      return {
        platform: 'spotify',
        id: `${m[1]}_${m[2]}`,
        url: parsed.toString(),
        embedUrl: `https://open.spotify.com/embed/${m[1]}/${m[2]}?utm_source=generator&theme=0`,
        title: customTitle || 'موسيقى سبوتيفاي 🎧',
        badge: '🎧 سبوتيفاي',
        syncMode: 'embed',
      };
    }
  }

  // 7. HLS (.m3u8) Live or VOD stream
  if (/\.m3u8(\?|$)/i.test(parsed.pathname + parsed.search)) {
    return {
      platform: 'hls',
      id: parsed.toString(),
      url: parsed.toString(),
      title: customTitle || 'بث فيديو مباشر (HLS) 📡',
      badge: '📡 بث HLS',
      syncMode: 'full',
    };
  }

  // 8. Direct Video (.mp4 / .webm / .ogg / .mov / .m4v)
  if (/\.(mp4|webm|ogg|mov|m4v)(\?|$)/i.test(parsed.pathname)) {
    const fname = decodeURIComponent(path.split('/').pop() || 'فيديو مباشر').replace(/\.[^.]+$/, '');
    return {
      platform: 'direct',
      id: parsed.toString(),
      url: parsed.toString(),
      title: customTitle || fname.slice(0, 48) || 'فيديو مباشر 🎞️',
      badge: '🎞️ فيديو مباشر',
      syncMode: 'full',
    };
  }

  return {
    error: 'المنصة غير مدعومة مباشرة — الصق رابط يوتيوب، فيميو، ديلي موشن، تويتش، ساوند كلاود، سبوتيفاي، أو رابط MP4/M3U8 (أو استخدم «🖥️ بث تبويب»)!',
  };
}

async function fetchMetadataTitle(item) {
  if (!item || !item.url) return null;
  if (!['youtube', 'vimeo', 'soundcloud'].includes(item.platform)) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(item.url)}`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && typeof data.title === 'string' && data.title.trim()) {
      return data.title.trim().slice(0, 80);
    }
  } catch {}
  return null;
}

export function createCinemaRoom(ctx) {
  // DOM refs
  const urlForm = document.getElementById('cin-url-form');
  const urlInput = document.getElementById('cin-url-input');
  const suggestList = document.getElementById('cin-suggest-list');
  const btnPaste = document.getElementById('btn-cin-paste');
  const btnAddQueue = document.getElementById('btn-cin-add-queue');
  const localFileInput = document.getElementById('cin-local-file');
  const btnScreenShare = document.getElementById('btn-cin-screen-share');
  const ytGrid = document.getElementById('cin-yt-grid');
  const browseStatus = document.getElementById('cin-browse-status');
  const btnYtRelated = document.getElementById('btn-cin-yt-related');

  const stageBox = document.getElementById('cin-stage-box');
  const emptyState = document.getElementById('cin-empty-state');
  const ytMount = document.getElementById('cin-yt-mount');
  const embedIframe = document.getElementById('cin-embed-iframe');
  const htmlVideo = document.getElementById('cin-html-video');
  const unlockBanner = document.getElementById('cin-unlock-banner');
  const btnUnlock = document.getElementById('btn-cin-unlock');
  const localBanner = document.getElementById('cin-local-banner');
  const localBannerText = document.getElementById('cin-local-text');
  const btnPickLocalInline = document.getElementById('btn-cin-pick-local-inline');
  const videoReactions = document.getElementById('cin-video-reactions');
  const stageBadge = document.getElementById('cin-stage-badge');

  const elPlatformPill = document.getElementById('cin-platform-pill');
  const elSyncPill = document.getElementById('cin-sync-pill');
  const elTimeReadout = document.getElementById('cin-time-readout');
  const elNowTitle = document.getElementById('cin-now-title');
  const elScreenTitle = document.getElementById('cin-screen-title');
  const elSrLive = document.getElementById('cin-sr-live');

  const btnTogglePlay = document.getElementById('btn-cin-toggle-play');
  const btnBack10 = document.getElementById('btn-cin-back10');
  const btnFwd10 = document.getElementById('btn-cin-fwd10');
  const btnSpeed = document.getElementById('btn-cin-speed');
  const btnSyncNow = document.getElementById('btn-cin-sync-now');
  const btnRotate = document.getElementById('btn-cin-rotate');
  const btnFullscreen = document.getElementById('btn-cin-fullscreen');

  // Floating Cinema HUD, Mic, Discreet Reactions, Rotate & Fullscreen Chat refs
  const fsHud = document.getElementById('cin-fs-hud');
  const btnFabMic = document.getElementById('btn-cin-fab-mic');
  const fabMicIcon = document.getElementById('cin-fab-mic-icon');
  const micPopover = document.getElementById('cin-mic-popover');
  const btnMicCall = document.getElementById('btn-cin-mic-call');
  const btnMicMute = document.getElementById('btn-cin-mic-mute');
  const btnMicWalkie = document.getElementById('btn-cin-mic-walkie');
  const btnMicAccept = document.getElementById('btn-cin-mic-accept');

  const btnHudReact = document.getElementById('btn-cin-hud-react');
  const reactTray = document.getElementById('cin-react-tray');
  const btnHudChat = document.getElementById('btn-cin-hud-chat');
  const fsUnreadBadge = document.getElementById('cin-fs-unread');
  const btnHudRotate = document.getElementById('btn-cin-hud-rotate');
  const btnHudFs = document.getElementById('btn-cin-hud-fs');

  const fsChatFeed = document.getElementById('cin-fs-chat-feed');
  const fsChatDrawer = document.getElementById('cin-fs-chat-drawer');
  const btnFsChatClose = document.getElementById('btn-cin-fs-chat-close');
  const fsChatMsgs = document.getElementById('cin-fs-chat-msgs');
  const fsChatForm = document.getElementById('cin-fs-chat-form');
  const fsChatInput = document.getElementById('cin-fs-chat-input');

  const elQueueCount = document.getElementById('cin-queue-count');
  const elQueueList = document.getElementById('cin-queue-list');
  const btnNextQueue = document.getElementById('btn-cin-next-queue');
  const btnClearQueue = document.getElementById('btn-cin-clear-queue');

  // Engine State
  let isOpen = false;
  let activeEngine = 'none'; // 'none' | 'youtube' | 'vimeo' | 'embed' | 'html5' | 'local' | 'screen'
  let currentItem = null;
  let queue = [];
  let speedIdx = 0;
  let isRotated = false;
  let fsUnreadCount = 0;
  let hudFadeTimer = null;
  let badgeFadeTimer = null;

  // Players & Resources
  let ytPlayer = null;
  let ytReady = false;
  let vimeoPlayer = null;
  let hlsInstance = null;
  let localObjectUrl = null;
  let localFileName = '';

  // Sync guards
  let suppressEventsUntil = 0;
  let lastDesiredPlay = false;
  let lastDesiredTime = 0;
  let lastDesiredRate = 1;
  let heartbeatTimer = null;
  let clockTimer = null;

  // WebRTC Screen Share state
  let screenStream = null;
  let screenPc = null;
  let screenRole = null; // 'sender' | 'viewer' | null
  let pendingIce = [];

  // ==================== Helpers ====================
  function suppressSync(ms = 950) {
    suppressEventsUntil = Math.max(suppressEventsUntil, performance.now() + ms);
  }

  function isSuppressed() {
    return performance.now() < suppressEventsUntil;
  }

  function announce(msg) {
    if (!elSrLive) return;
    elSrLive.textContent = msg;
    setTimeout(() => {
      if (elSrLive.textContent === msg) elSrLive.textContent = '';
    }, 1500);
  }

  function setStatusPills(platformLabel, syncLabel) {
    if (platformLabel) elPlatformPill.textContent = platformLabel;
    if (syncLabel) elSyncPill.textContent = syncLabel;
  }

  function showStageBadge(text) {
    if (!text) {
      stageBadge.classList.add('hidden');
      stageBadge.classList.remove('is-visible');
      if (elNowTitle) elNowTitle.textContent = 'اختر فيديو من يوتيوب بالأسفل لبدء المشاهدة معاً 🍿';
      return;
    }
    stageBadge.textContent = text;
    stageBadge.classList.remove('hidden');
    stageBadge.classList.add('is-visible');
    if (elNowTitle) elNowTitle.textContent = currentItem?.title || text;
    clearTimeout(badgeFadeTimer);
    badgeFadeTimer = setTimeout(() => {
      stageBadge.classList.remove('is-visible');
    }, 4000);
  }

  function showOnlySlot(slotName) {
    emptyState.classList.toggle('hidden', slotName !== 'empty');
    ytMount.classList.toggle('hidden', slotName !== 'youtube');
    embedIframe.classList.toggle('hidden', slotName !== 'embed');
    htmlVideo.classList.toggle('hidden', slotName !== 'html5');
    if (slotName !== 'html5' && slotName !== 'youtube') {
      unlockBanner.classList.add('hidden');
    }
  }

  function updateControlsEnabled() {
    const canControl = activeEngine === 'youtube' || activeEngine === 'vimeo' || activeEngine === 'html5' || activeEngine === 'local';
    btnTogglePlay.disabled = !canControl;
    btnBack10.disabled = !canControl;
    btnFwd10.disabled = !canControl;
    btnSpeed.disabled = !canControl;
    btnSyncNow.disabled = !canControl;
  }

  // ==================== Floating Cinema Reactions Over Video ====================
  function spawnCinemaReaction(emoji, isRemote = false) {
    sfx.react();
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      showToast(`${emoji} ${isRemote ? ctx.getPartner().name : ctx.getMe().name}`);
      return;
    }
    const count = 3;
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'cin-float-emoji';
      el.textContent = emoji;
      const leftPct = 14 + Math.random() * 72;
      const drift = (Math.random() - 0.5) * 85;
      el.style.left = `${leftPct}%`;
      el.style.setProperty('--drift-x', `${drift.toFixed(0)}px`);
      el.style.animationDelay = `${i * 0.12}s`;
      videoReactions.appendChild(el);
      setTimeout(() => el.remove(), 2750);
    }
  }

  // ==================== Player Cleanup ====================
  function teardownPlayers(keepScreen = false) {
    unlockBanner.classList.add('hidden');
    localBanner.classList.add('hidden');

    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch {}
      hlsInstance = null;
    }

    if (vimeoPlayer) {
      try { vimeoPlayer.destroy(); } catch {}
      vimeoPlayer = null;
    }

    if (ytPlayer) {
      try { ytPlayer.destroy(); } catch {}
      ytPlayer = null;
      ytReady = false;
    }
    ytMount.innerHTML = '';

    embedIframe.src = 'about:blank';

    if (!keepScreen) {
      stopScreenShare(false);
    }

    htmlVideo.pause();
    htmlVideo.srcObject = null;
    htmlVideo.removeAttribute('src');
    htmlVideo.load();
    htmlVideo.muted = false;

    if (localObjectUrl) {
      URL.revokeObjectURL(localObjectUrl);
      localObjectUrl = null;
    }

    activeEngine = 'none';
    updateControlsEnabled();
  }

  // ==================== Unified Player Read / Write ====================
  async function getCurrentTimeSec() {
    try {
      if (activeEngine === 'youtube' && ytPlayer && ytReady && typeof ytPlayer.getCurrentTime === 'function') {
        return Number(ytPlayer.getCurrentTime()) || 0;
      }
      if (activeEngine === 'vimeo' && vimeoPlayer) {
        return Number(await vimeoPlayer.getCurrentTime()) || 0;
      }
      if (activeEngine === 'html5' || activeEngine === 'local') {
        return Number(htmlVideo.currentTime) || 0;
      }
    } catch {}
    return 0;
  }

  async function getIsPlaying() {
    try {
      if (activeEngine === 'youtube' && ytPlayer && ytReady && typeof ytPlayer.getPlayerState === 'function') {
        return ytPlayer.getPlayerState() === 1;
      }
      if (activeEngine === 'vimeo' && vimeoPlayer) {
        return !(await vimeoPlayer.getPaused());
      }
      if (activeEngine === 'html5' || activeEngine === 'local') {
        return !htmlVideo.paused && !htmlVideo.ended;
      }
    } catch {}
    return false;
  }

  async function applyPlaybackState(shouldPlay, targetTime = null, rate = null, forceSeek = false) {
    suppressSync(1000);
    lastDesiredPlay = Boolean(shouldPlay);
    if (typeof targetTime === 'number' && !Number.isNaN(targetTime)) lastDesiredTime = Math.max(0, targetTime);
    if (typeof rate === 'number' && rate > 0) lastDesiredRate = rate;

    if (activeEngine === 'youtube' && ytPlayer && ytReady) {
      try {
        if (rate && typeof ytPlayer.setPlaybackRate === 'function') {
          ytPlayer.setPlaybackRate(rate);
        }
        if (typeof targetTime === 'number') {
          const cur = Number(ytPlayer.getCurrentTime()) || 0;
          if (forceSeek || Math.abs(cur - targetTime) > DRIFT_TOLERANCE_SEC) {
            ytPlayer.seekTo(Math.max(0, targetTime), true);
          }
        }
        if (shouldPlay) ytPlayer.playVideo();
        else ytPlayer.pauseVideo();
      } catch {}
      setStatusPills(null, shouldPlay ? '▶️ متزامن (يعمل)' : '⏸️ متوقف');
      return;
    }

    if (activeEngine === 'vimeo' && vimeoPlayer) {
      try {
        if (rate) await vimeoPlayer.setPlaybackRate(rate).catch(() => {});
        if (typeof targetTime === 'number') {
          const cur = Number(await vimeoPlayer.getCurrentTime()) || 0;
          if (forceSeek || Math.abs(cur - targetTime) > DRIFT_TOLERANCE_SEC) {
            await vimeoPlayer.setCurrentTime(Math.max(0, targetTime));
          }
        }
        if (shouldPlay) {
          await vimeoPlayer.play().catch(() => {
            unlockBanner.classList.remove('hidden');
          });
        } else {
          await vimeoPlayer.pause();
        }
      } catch {}
      setStatusPills(null, shouldPlay ? '▶️ متزامن (يعمل)' : '⏸️ متوقف');
      return;
    }

    if (activeEngine === 'html5' || activeEngine === 'local') {
      if (rate) htmlVideo.playbackRate = rate;
      if (typeof targetTime === 'number' && htmlVideo.readyState >= 1) {
        if (forceSeek || Math.abs(htmlVideo.currentTime - targetTime) > DRIFT_TOLERANCE_SEC) {
          htmlVideo.currentTime = Math.max(0, targetTime);
        }
      }
      if (shouldPlay) {
        htmlVideo.play().then(() => {
          unlockBanner.classList.add('hidden');
        }).catch(() => {
          // Mobile browser blocked unmuted remote autoplay — show 1-tap unlock!
          unlockBanner.classList.remove('hidden');
        });
      } else {
        htmlVideo.pause();
        unlockBanner.classList.add('hidden');
      }
      setStatusPills(null, shouldPlay ? '▶️ متزامن (يعمل)' : '⏸️ متوقف');
    }
  }

  function broadcastControl(action, time, playing, rate = SPEEDS[speedIdx]) {
    lastDesiredPlay = playing;
    lastDesiredTime = time;
    lastDesiredRate = rate;
    setStatusPills(null, playing ? '▶️ متزامن (يعمل)' : '⏸️ متوقف');
    ctx.send({
      type: 'cin_ctrl',
      action,
      time: Math.round(time * 100) / 100,
      playing,
      rate,
      sentAt: Date.now(),
    });
  }

  // ==================== Load Media Item Across Platforms ====================
  async function loadMediaItem(item, broadcast = true, autoplay = true) {
    if (!item || !item.platform) return;
    teardownPlayers(false);
    currentItem = { ...item };
    speedIdx = 0;
    btnSpeed.textContent = '⚡ 1×';
    lastDesiredPlay = autoplay;
    lastDesiredTime = item.startSec || 0;
    lastDesiredRate = 1;

    setStatusPills(item.badge || '🎬 سينما', autoplay ? '🔄 جاري التحميل...' : '⏸️ جاهز');
    showStageBadge(`${item.badge || '🎬'} ${item.title || ''}`);
    renderQueue();
    if (item.platform === 'youtube') {
      btnYtRelated.classList.remove('hidden');
    }
    renderYtBrowser();

    if (broadcast) {
      ctx.send({ type: 'cin_load', item: currentItem, autoplay });
    }

    // Fetch pretty title asynchronously if generic
    if (['youtube', 'vimeo', 'soundcloud'].includes(item.platform) && item.title.includes('(')) {
      fetchMetadataTitle(item).then((niceTitle) => {
        if (niceTitle && currentItem && currentItem.id === item.id) {
          currentItem.title = niceTitle;
          showStageBadge(`${currentItem.badge} ${niceTitle}`);
          renderQueue();
        }
      });
    }

    // 1. YouTube Official IFrame API
    if (item.platform === 'youtube') {
      activeEngine = 'youtube';
      showOnlySlot('youtube');
      updateControlsEnabled();
      ytMount.innerHTML = '<div id="cin-yt-inner"></div>';

      try {
        await loadYouTubeAPI();
        if (!currentItem || currentItem.id !== item.id) return;
        suppressSync(1400);
        ytPlayer = new window.YT.Player('cin-yt-inner', {
          width: '100%',
          height: '100%',
          videoId: item.id,
          playerVars: {
            autoplay: autoplay ? 1 : 0,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            start: Math.floor(item.startSec || 0),
          },
          events: {
            onReady: () => {
              ytReady = true;
              setStatusPills(item.badge, autoplay ? '▶️ متزامن (يوتيوب)' : '⏸️ جاهز');
              if (autoplay) {
                suppressSync(1000);
                ytPlayer.playVideo();
              }
            },
            onStateChange: (ev) => {
              if (!ytReady) return;
              const st = ev.data;
              if (st === 0) {
                // Video ended -> auto-advance queue (Host drives!)
                if (ctx.getMyRole() === 'host' || ctx.isDemo()) {
                  playNextInQueue(true);
                }
                return;
              }
              if (isSuppressed()) return;
              const t = Number(ytPlayer.getCurrentTime()) || 0;
              if (st === 1) {
                broadcastControl('play', t, true);
              } else if (st === 2) {
                broadcastControl('pause', t, false);
              }
            },
            onPlaybackRateChange: (ev) => {
              if (isSuppressed()) return;
              const t = Number(ytPlayer.getCurrentTime()) || 0;
              broadcastControl('rate', t, ytPlayer.getPlayerState() === 1, ev.data);
            },
          },
        });
      } catch {
        // Fallback plain YouTube embed if iframe_api blocked
        activeEngine = 'embed';
        showOnlySlot('embed');
        updateControlsEnabled();
        embedIframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(item.id)}?autoplay=${autoplay ? 1 : 0}&rel=0&playsinline=1`;
        setStatusPills(item.badge, '🎬 وضع التضمين');
      }
      return;
    }

    // 2. Vimeo Official Player API
    if (item.platform === 'vimeo') {
      activeEngine = 'vimeo';
      showOnlySlot('embed');
      updateControlsEnabled();
      embedIframe.src = item.embedUrl;

      try {
        await loadVimeoAPI();
        if (!currentItem || currentItem.id !== item.id) return;
        vimeoPlayer = new window.Vimeo.Player(embedIframe);
        vimeoPlayer.on('play', async () => {
          if (isSuppressed()) return;
          const t = await getCurrentTimeSec();
          broadcastControl('play', t, true);
        });
        vimeoPlayer.on('pause', async () => {
          if (isSuppressed()) return;
          const t = await getCurrentTimeSec();
          broadcastControl('pause', t, false);
        });
        vimeoPlayer.on('seeked', async (d) => {
          if (isSuppressed()) return;
          const playing = await getIsPlaying();
          broadcastControl('seek', d.seconds || 0, playing);
        });
        vimeoPlayer.on('ended', () => {
          if (ctx.getMyRole() === 'host' || ctx.isDemo()) playNextInQueue(true);
        });
        setStatusPills(item.badge, '▶️ فيميو متزامن');
        if (autoplay) {
          suppressSync(1000);
          vimeoPlayer.play().catch(() => unlockBanner.classList.remove('hidden'));
        }
      } catch {
        activeEngine = 'embed';
        updateControlsEnabled();
        setStatusPills(item.badge, '🎬 فيميو');
      }
      return;
    }

    // 3. Generic Embed (Dailymotion, Twitch, SoundCloud, Spotify)
    if (item.syncMode === 'embed' && item.embedUrl) {
      activeEngine = 'embed';
      showOnlySlot('embed');
      updateControlsEnabled();
      embedIframe.src = item.embedUrl;
      setStatusPills(item.badge, '🎬 عرض مشترك');
      return;
    }

    // 4. Direct Video MP4 / WebM or HLS (.m3u8)
    if (item.platform === 'direct' || item.platform === 'hls') {
      activeEngine = 'html5';
      showOnlySlot('html5');
      updateControlsEnabled();
      suppressSync(1200);

      if (item.platform === 'hls' && !htmlVideo.canPlayType('application/vnd.apple.mpegurl')) {
        try {
          await loadHlsLib();
          if (window.Hls && window.Hls.isSupported()) {
            hlsInstance = new window.Hls();
            hlsInstance.loadSource(item.url);
            hlsInstance.attachMedia(htmlVideo);
          } else {
            htmlVideo.src = item.url;
          }
        } catch {
          htmlVideo.src = item.url;
        }
      } else {
        htmlVideo.src = item.url;
      }

      setStatusPills(item.badge, autoplay ? '▶️ متزامن (HD)' : '⏸️ جاهز');
      if (autoplay) {
        htmlVideo.play().then(() => {
          unlockBanner.classList.add('hidden');
        }).catch(() => {
          unlockBanner.classList.remove('hidden');
        });
      }
    }
  }

  // ==================== Local Synced Movie File (Zero 4G Upload!) ====================
  function attachLocalVideoFile(file, notifyPartner = true) {
    if (!file) return;
    teardownPlayers(false);
    localFileName = file.name;
    localObjectUrl = URL.createObjectURL(file);
    activeEngine = 'local';
    currentItem = {
      platform: 'local',
      id: `local_${file.name}`,
      title: file.name,
      badge: '📁 فيلم محلي',
      syncMode: 'full',
    };
    showOnlySlot('html5');
    updateControlsEnabled();
    suppressSync(1000);
    htmlVideo.src = localObjectUrl;
    setStatusPills('📁 فيلم محلي متزامن', '✅ جاهز للتشغيل');
    showStageBadge(`📁 ${file.name}`);
    localBanner.classList.add('hidden');
    showToast(`📁 تم تجهيز «${file.name}» للمشاهدة المتزامنة بدون استهلاك 4G!`);

    if (notifyPartner) {
      ctx.send({ type: 'cin_local_ready', name: file.name });
    }
  }

  // ==================== PC Tab / Screen Share WebRTC Cinema ====================
  function cleanupScreenPc() {
    if (screenPc) {
      try { screenPc.close(); } catch {}
      screenPc = null;
    }
    pendingIce = [];
  }

  function stopScreenShare(notify = true) {
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      screenStream = null;
    }
    cleanupScreenPc();
    const wasActive = screenRole !== null;
    screenRole = null;
    btnScreenShare.classList.remove('is-live');
    if (elScreenTitle) elScreenTitle.textContent = 'بث تبويب (نتفلكس / شاهد)';
    if (wasActive && activeEngine === 'screen') {
      htmlVideo.srcObject = null;
      activeEngine = 'none';
      showOnlySlot('empty');
      showStageBadge('');
      setStatusPills('🎬 جاهز للعرض', '✨ متزامنان');
      updateControlsEnabled();
    }
    if (notify && wasActive) {
      ctx.send({ type: 'cin_screen_stop' });
    }
  }

  async function startScreenShare() {
    if (screenRole === 'sender') {
      stopScreenShare(true);
      showToast('⏹️ تم إيقاف بث الشاشة');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      showToast('📱 بث التبويب يعمل من متصفح الكمبيوتر (Chrome/Edge) لتبث نتفلكس أو شاهد لهاتفها — على الهاتف استخدم يوتيوب أو روابط الفيديو أو الملف المحلي! 🎬');
      return;
    }
    if (!ctx.isPartnerPresent() && !ctx.isDemo()) {
      showToast('💡 أرسل رابط الغرفة لشريكك أولاً لتبث له الشاشة مباشرة!');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 24, max: 30 } },
        audio: true,
      });

      teardownPlayers(false);
      screenStream = stream;
      screenRole = 'sender';
      activeEngine = 'screen';
      currentItem = { platform: 'screen', id: 'screen_live', title: 'بث شاشة مباشر 🖥️', badge: '🖥️ بث مباشر', syncMode: 'stream' };

      showOnlySlot('html5');
      updateControlsEnabled();
      htmlVideo.srcObject = stream;
      htmlVideo.muted = true; // Mute local preview to prevent echo!
      htmlVideo.play().catch(() => {});

      btnScreenShare.classList.add('is-live');
      if (elScreenTitle) elScreenTitle.textContent = '⏹️ إيقاف البث الآن';
      setStatusPills('🖥️ بث مباشر', '🔴 تبث الآن لشريكك');
      showStageBadge('🖥️ بث تبويب مباشر (مع الصوت)');
      sfx.match();

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.addEventListener('ended', () => stopScreenShare(true));
      }

      if (ctx.isDemo()) {
        showToast('🖥️ معاينة بث الشاشة شغّالة! في الغرفة الأونلاين ستشاهدها Meriem مباشرة على هاتفها.');
        return;
      }

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      screenPc = pc;
      stream.getTracks().forEach((tr) => pc.addTrack(tr, stream));
      pc.onicecandidate = (ev) => {
        if (ev.candidate) ctx.send({ type: 'cin_rtc_ice', candidate: ev.candidate });
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      ctx.send({ type: 'cin_rtc_offer', sdp: offer });
    } catch (err) {
      if (err && err.name !== 'NotAllowedError') {
        showToast('⚠️ تعذر بدء بث الشاشة، تأكد من اختيار تبويب وتفعيل «مشاركة الصوت».');
      }
    }
  }

  async function handleIncomingScreenOffer(sdp) {
    teardownPlayers(false);
    screenRole = 'viewer';
    activeEngine = 'screen';
    currentItem = { platform: 'screen', id: 'screen_live', title: 'بث الشريك المباشر 🖥️', badge: '🖥️ بث الشريك', syncMode: 'stream' };
    showOnlySlot('html5');
    updateControlsEnabled();
    setStatusPills('🖥️ بث مباشر', `🔴 من ${ctx.getPartner().name}`);
    showStageBadge(`🖥️ بث مباشر من ${ctx.getPartner().name}`);

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    screenPc = pc;
    pc.onicecandidate = (ev) => {
      if (ev.candidate) ctx.send({ type: 'cin_rtc_ice', candidate: ev.candidate });
    };
    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (remoteStream) {
        htmlVideo.srcObject = remoteStream;
        htmlVideo.muted = false;
        htmlVideo.play().then(() => {
          unlockBanner.classList.add('hidden');
        }).catch(() => {
          unlockBanner.classList.remove('hidden');
        });
      }
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      for (const c of pendingIce.splice(0)) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      ctx.send({ type: 'cin_rtc_answer', sdp: answer });
      showToast(`🖥️ ${ctx.getPartner().name} بدأ بثاً مباشراً في السينما!`);
    } catch {
      showToast('⚠️ تعذر استقبال بث الشاشة — قد تمنع شبكة 4G الاتصال المباشر، جرّبا روابط يوتيوب أو الفيديو المباشر.');
    }
  }

  // ==================== Shared Watch Queue (Playlist) ====================
  function broadcastQueue() {
    ctx.send({ type: 'cin_queue', queue });
  }

  function renderQueue() {
    elQueueCount.textContent = String(queue.length);
    if (queue.length === 0) {
      elQueueList.innerHTML = '<p class="cin-queue-empty">القائمة فارغة حالياً — الصق أي رابط واضغط «➕ للقائمة» لبناء قائمة سهرتكما! 🍿</p>';
      return;
    }

    elQueueList.innerHTML = '';
    queue.forEach((entry, idx) => {
      const row = document.createElement('div');
      const isCur = currentItem && currentItem.id === entry.id && currentItem.platform === entry.platform;
      row.className = `cin-queue-item${isCur ? ' is-current' : ''}`;

      const meta = document.createElement('div');
      meta.className = 'cin-queue-meta';
      const titleEl = document.createElement('span');
      titleEl.className = 'cin-queue-title';
      titleEl.textContent = `${idx + 1}. ${entry.title}`;
      const subEl = document.createElement('span');
      subEl.className = 'cin-queue-sub';
      subEl.textContent = `${entry.badge} • أضافه ${entry.addedBy}`;
      meta.append(titleEl, subEl);

      const actions = document.createElement('div');
      actions.className = 'cin-queue-item-actions';

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'btn btn-primary btn-sm';
      playBtn.textContent = '▶️';
      playBtn.title = 'تشغيل الآن';
      playBtn.setAttribute('aria-label', `تشغيل ${entry.title}`);
      playBtn.addEventListener('click', () => {
        sfx.pop();
        loadMediaItem(entry, true, true);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-soft btn-sm';
      delBtn.textContent = '✕';
      delBtn.title = 'حذف من القائمة';
      delBtn.setAttribute('aria-label', `حذف ${entry.title}`);
      delBtn.addEventListener('click', () => {
        sfx.soft();
        queue = queue.filter((q) => q.qid !== entry.qid);
        renderQueue();
        broadcastQueue();
      });

      actions.append(playBtn, delBtn);
      row.append(meta, actions);
      elQueueList.appendChild(row);
    });
  }

  function addItemToQueue(item) {
    const qEntry = {
      ...item,
      qid: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      addedBy: ctx.getMe().name || 'أنت',
    };
    queue.push(qEntry);
    renderQueue();
    broadcastQueue();
    sfx.pop();
    showToast(`➕ أُضيف «${qEntry.title}» إلى قائمة السهرة!`);

    // Async title enrichment
    fetchMetadataTitle(qEntry).then((niceTitle) => {
      if (niceTitle) {
        const found = queue.find((x) => x.qid === qEntry.qid);
        if (found) {
          found.title = niceTitle;
          renderQueue();
          broadcastQueue();
        }
      }
    });

    if (!currentItem) {
      loadMediaItem(qEntry, true, true);
    }
  }

  function playNextInQueue(broadcast = true) {
    if (queue.length === 0) return;
    let nextIdx = 0;
    if (currentItem) {
      const curIdx = queue.findIndex((q) => q.id === currentItem.id && q.platform === currentItem.platform);
      if (curIdx >= 0) nextIdx = curIdx + 1;
    }
    if (nextIdx >= queue.length) {
      showToast('🍿 انتهت قائمة السهرة! أضيفا فيديوهات جديدة للمتابعة.');
      return;
    }
    const nextItem = queue[nextIdx];
    showToast(`⏭️ جاري تشغيل التالي: ${nextItem.title}`);
    loadMediaItem(nextItem, broadcast, true);
  }

  // ==================== HTML5 Video Native Event Hooks ====================
  htmlVideo.addEventListener('play', () => {
    if (activeEngine !== 'html5' && activeEngine !== 'local') return;
    unlockBanner.classList.add('hidden');
    if (isSuppressed()) return;
    broadcastControl('play', htmlVideo.currentTime || 0, true, htmlVideo.playbackRate || 1);
  });

  htmlVideo.addEventListener('pause', () => {
    if (activeEngine !== 'html5' && activeEngine !== 'local') return;
    if (htmlVideo.ended || isSuppressed()) return;
    broadcastControl('pause', htmlVideo.currentTime || 0, false, htmlVideo.playbackRate || 1);
  });

  htmlVideo.addEventListener('seeked', () => {
    if (activeEngine !== 'html5' && activeEngine !== 'local') return;
    if (isSuppressed()) return;
    broadcastControl('seek', htmlVideo.currentTime || 0, !htmlVideo.paused, htmlVideo.playbackRate || 1);
  });

  htmlVideo.addEventListener('ratechange', () => {
    if (activeEngine !== 'html5' && activeEngine !== 'local') return;
    if (isSuppressed()) return;
    broadcastControl('rate', htmlVideo.currentTime || 0, !htmlVideo.paused, htmlVideo.playbackRate || 1);
  });

  htmlVideo.addEventListener('ended', () => {
    if (activeEngine === 'html5' && (ctx.getMyRole() === 'host' || ctx.isDemo())) {
      playNextInQueue(true);
    }
  });

  // ==================== Synced Live YouTube Browser ====================
  const ytBrowser = {
    query: '',
    label: '🎬 ملخصات أفلام',
    activeCat: 'ملخصات افلام',
    byName: '',
    items: [],
    spotlightId: null,
    spotlightBy: '',
    loading: false,
  };

  let suggestDebounce = null;
  let suppressScrollUntil = 0;
  let lastScrollSentMs = 0;

  function looksLikeMediaUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return false;
    if (/https?:\/\//i.test(s)) return true;
    if (/(?:youtube\.com|youtu\.be|vimeo\.com|dailymotion\.com|dai\.ly|twitch\.tv|soundcloud\.com|spotify\.com|netflix\.com|shahid\.mbc\.net)/i.test(s)) return true;
    if (/\.(mp4|webm|ogg|mov|m4v|m3u8)(\?|$)/i.test(s)) return true;
    return false;
  }

  function hideSuggestions() {
    suggestList.classList.add('hidden');
    suggestList.innerHTML = '';
  }

  function syncCategoryChips() {
    document.querySelectorAll('[data-cin-yt-cat]').forEach((chip) => {
      chip.classList.toggle('is-selected', chip.dataset.cinYtCat === ytBrowser.activeCat);
    });
  }

  function updateBrowseStatusBanner() {
    if (ytBrowser.loading) {
      browseStatus.textContent = `🔍 جاري البحث عن: «${ytBrowser.label}»...`;
      return;
    }
    if (ytBrowser.spotlightId && ytBrowser.spotlightBy) {
      browseStatus.textContent = `👆 ${ytBrowser.spotlightBy} يشير لفيديو!`;
      return;
    }
    if (ytBrowser.byName && ytBrowser.label) {
      browseStatus.textContent = `👀 ${ytBrowser.byName} يتصفح الآن: ${ytBrowser.label} (${ytBrowser.items.length})`;
      return;
    }
    browseStatus.textContent = `📺 ${ytBrowser.label || 'يوتيوب المباشر'} (${ytBrowser.items.length})`;
  }

  function ytItemToMedia(v) {
    return {
      platform: 'youtube',
      id: v.id,
      url: `https://www.youtube.com/watch?v=${v.id}`,
      title: v.title || `فيديو يوتيوب (${v.id})`,
      badge: '▶️ يوتيوب',
      syncMode: 'full',
      startSec: 0,
    };
  }

  function renderYtBrowser() {
    syncCategoryChips();
    updateBrowseStatusBanner();

    if (ytBrowser.loading) {
      ytGrid.innerHTML = '<div class="cin-yt-loading">🔍 جاري جلب فيديوهات يوتيوب المباشرة لكما...</div>';
      return;
    }

    if (!ytBrowser.items || ytBrowser.items.length === 0) {
      ytGrid.innerHTML = '<div class="cin-yt-loading">🎬 لم يتم العثور على نتائج — جرّب كلمة بحث أخرى أو اختر قسماً بالأعلى!</div>';
      return;
    }

    ytGrid.innerHTML = '';
    ytBrowser.items.forEach((v) => {
      const card = document.createElement('article');
      const isPlaying = currentItem && currentItem.platform === 'youtube' && currentItem.id === v.id;
      const isSpot = ytBrowser.spotlightId === v.id;
      card.className = `cin-yt-card${isPlaying ? ' is-playing' : ''}${isSpot ? ' is-spotlight' : ''}`;
      card.dataset.ytId = v.id;

      if (isSpot) {
        const tag = document.createElement('span');
        tag.className = 'cin-yt-spotlight-tag';
        tag.textContent = `👆 ${ytBrowser.spotlightBy || 'إشارة'} يشير هنا!`;
        card.appendChild(tag);
      }

      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'cin-yt-thumb-btn';
      thumbBtn.setAttribute('aria-label', `تشغيل ${v.title}`);
      const img = document.createElement('img');
      img.src = v.thumb || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`;
      img.alt = v.title;
      img.loading = 'lazy';
      img.width = 320;
      img.height = 180;
      const dur = document.createElement('span');
      dur.className = 'cin-yt-dur';
      dur.textContent = v.dur || 'فيديو';
      thumbBtn.append(img, dur);
      thumbBtn.addEventListener('click', () => {
        sfx.pop();
        loadMediaItem(ytItemToMedia(v), true, true);
      });

      const body = document.createElement('div');
      body.className = 'cin-yt-body';
      const titleEl = document.createElement('div');
      titleEl.className = 'cin-yt-title';
      titleEl.textContent = v.title;
      const metaEl = document.createElement('div');
      metaEl.className = 'cin-yt-meta';
      metaEl.textContent = [v.channel, v.views].filter(Boolean).join(' • ') || 'YouTube';
      body.append(titleEl, metaEl);

      const actions = document.createElement('div');
      actions.className = 'cin-yt-actions';

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'cin-yt-act-btn cin-yt-act-play';
      playBtn.textContent = isPlaying ? '🔊 يعمل الآن' : '▶️ شغّل معاً';
      playBtn.addEventListener('click', () => {
        sfx.pop();
        loadMediaItem(ytItemToMedia(v), true, true);
      });

      const qBtn = document.createElement('button');
      qBtn.type = 'button';
      qBtn.className = 'cin-yt-act-btn';
      qBtn.textContent = '➕';
      qBtn.title = 'إضافة لقائمة السهرة';
      qBtn.setAttribute('aria-label', `إضافة ${v.title} لقائمة السهرة`);
      qBtn.addEventListener('click', () => {
        addItemToQueue(ytItemToMedia(v));
      });

      const spotBtn = document.createElement('button');
      spotBtn.type = 'button';
      spotBtn.className = 'cin-yt-act-btn';
      spotBtn.textContent = '👆';
      spotBtn.title = 'أشر لهذا الفيديو ليظهر لشريكك فوراً!';
      spotBtn.setAttribute('aria-label', `الإشارة لفيديو ${v.title}`);
      spotBtn.addEventListener('click', () => {
        sfx.pop();
        const myName = ctx.getMe().name || 'أنت';
        ytBrowser.spotlightId = v.id;
        ytBrowser.spotlightBy = myName;
        renderYtBrowser();
        ctx.send({ type: 'cin_yt_spot', id: v.id, title: v.title, byName: myName });
        showToast(`👆 أشرتَ إلى «${v.title.slice(0, 36)}» عند شريكك!`);
      });

      actions.append(playBtn, qBtn, spotBtn);
      card.append(thumbBtn, body, actions);
      ytGrid.appendChild(card);
    });
  }

  function broadcastYtBrowserState() {
    ctx.send({
      type: 'cin_yt_browse',
      query: ytBrowser.query,
      label: ytBrowser.label,
      activeCat: ytBrowser.activeCat,
      byName: ytBrowser.byName,
      items: ytBrowser.items,
      spotlightId: ytBrowser.spotlightId,
      spotlightBy: ytBrowser.spotlightBy,
    });
  }

  async function performYouTubeBrowse(query, { label = '', activeCat = '', broadcast = true, isRelated = false, videoId = '' } = {}) {
    hideSuggestions();
    switchCinemaTab('browse');
    ytBrowser.loading = true;
    ytBrowser.query = query;
    ytBrowser.label = label || query;
    ytBrowser.activeCat = activeCat;
    ytBrowser.byName = ctx.getMe().name || 'أنت';
    ytBrowser.spotlightId = null;
    ytBrowser.spotlightBy = '';
    renderYtBrowser();

    try {
      const endpoint = isRelated
        ? `/api/yt/related?v=${encodeURIComponent(videoId)}`
        : `/api/yt/search?q=${encodeURIComponent(query)}`;
      const res = await fetch(endpoint, { cache: 'no-store' });
      const data = await res.json();
      ytBrowser.items = Array.isArray(data?.items) ? data.items : [];
    } catch {
      ytBrowser.items = [];
    } finally {
      ytBrowser.loading = false;
      suppressScrollUntil = performance.now() + 400;
      ytGrid.scrollTop = 0;
      renderYtBrowser();
      if (broadcast) {
        broadcastYtBrowserState();
      }
    }
  }

  // Live Scroll Sync inside YouTube Browser Grid!
  ytGrid.addEventListener('scroll', () => {
    if (!isOpen || performance.now() < suppressScrollUntil) return;
    if (ctx.isDemo() || !ctx.isPartnerPresent()) return;
    const now = performance.now();
    if (now - lastScrollSentMs < 160) return;
    const maxScroll = ytGrid.scrollHeight - ytGrid.clientHeight;
    if (maxScroll <= 20) return;
    lastScrollSentMs = now;
    const ratio = Math.round((ytGrid.scrollTop / maxScroll) * 1000) / 1000;
    ctx.send({ type: 'cin_yt_scroll', ratio });
  }, { passive: true });

  // Live YouTube Autocomplete Suggestions while typing
  urlInput.addEventListener('input', () => {
    const val = urlInput.value.trim();
    if (suggestDebounce) clearTimeout(suggestDebounce);
    if (val.length < 2 || looksLikeMediaUrl(val)) {
      hideSuggestions();
      return;
    }
    suggestDebounce = setTimeout(async () => {
      try {
        const res = await fetch(`/api/yt/suggest?q=${encodeURIComponent(val)}`, { cache: 'no-store' });
        const data = await res.json();
        const sugs = Array.isArray(data?.suggestions) ? data.suggestions.slice(0, 6) : [];
        if (sugs.length === 0 || document.activeElement !== urlInput) {
          hideSuggestions();
          return;
        }
        suggestList.innerHTML = '';
        sugs.forEach((s) => {
          const opt = document.createElement('button');
          opt.type = 'button';
          opt.className = 'cin-suggest-item';
          opt.setAttribute('role', 'option');
          opt.textContent = `🔍 ${s}`;
          opt.addEventListener('pointerdown', (ev) => {
            ev.preventDefault();
            sfx.pop();
            urlInput.value = s;
            performYouTubeBrowse(s, { label: s, activeCat: '', broadcast: true });
          });
          suggestList.appendChild(opt);
        });
        suggestList.classList.remove('hidden');
      } catch {
        hideSuggestions();
      }
    }, 240);
  });

  urlInput.addEventListener('blur', () => {
    setTimeout(hideSuggestions, 160);
  });

  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideSuggestions();
  });

  document.querySelectorAll('[data-cin-yt-cat]').forEach((chip) => {
    chip.addEventListener('click', () => {
      sfx.pop();
      const cat = chip.dataset.cinYtCat;
      const chipLabel = chip.textContent.trim();
      if (cat === '__related__') {
        if (currentItem && currentItem.platform === 'youtube') {
          performYouTubeBrowse('', {
            label: '✨ فيديوهات مشابهة',
            activeCat: '__related__',
            broadcast: true,
            isRelated: true,
            videoId: currentItem.id,
          });
        }
        return;
      }
      performYouTubeBrowse(cat, { label: chipLabel, activeCat: cat, broadcast: true });
    });
  });

  // ==================== UI Controls Wiring ====================
  urlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = urlInput.value.trim();
    if (!raw) {
      showToast('🔍 اكتب كلمة بحث ليوتيوب أو الصق رابط أي فيديو!');
      return;
    }
    hideSuggestions();

    // If user typed search keywords (not a URL), search LIVE YouTube for BOTH players!
    if (!looksLikeMediaUrl(raw)) {
      sfx.pop();
      performYouTubeBrowse(raw, { label: raw, activeCat: '', broadcast: true });
      return;
    }

    const res = parseMediaUrl(raw);
    if (res.error) {
      showToast(res.error);
      return;
    }
    sfx.pop();
    urlInput.value = '';
    loadMediaItem(res, true, true);
  });

  btnAddQueue.addEventListener('click', () => {
    const raw = urlInput.value.trim();
    if (!raw) {
      showToast('الصق رابطاً أو اضغط «➕» على أي فيديو من متصفح يوتيوب بالأسفل! 🍿');
      return;
    }
    if (!looksLikeMediaUrl(raw)) {
      sfx.pop();
      performYouTubeBrowse(raw, { label: raw, activeCat: '', broadcast: true });
      return;
    }
    const res = parseMediaUrl(raw);
    if (res.error) {
      showToast(res.error);
      return;
    }
    urlInput.value = '';
    addItemToQueue(res);
  });

  btnPaste.addEventListener('click', async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        urlInput.value = clip.trim();
        urlInput.focus();
        sfx.pop();
        showToast('📋 تم لصق الرابط! اضغط «🔍 بحث / تشغيل» أو «➕ للقائمة»');
      } else {
        showToast('الحافظة فارغة — انسخ رابط فيديو أولاً 📋');
      }
    } catch {
      urlInput.focus();
      showToast('اضغط مطوّلاً داخل خانة البحث واختر «لصق» 📋');
    }
  });

  localFileInput.addEventListener('change', () => {
    const file = localFileInput.files && localFileInput.files[0];
    if (file) attachLocalVideoFile(file, true);
    localFileInput.value = '';
  });

  btnPickLocalInline.addEventListener('click', () => localFileInput.click());
  btnScreenShare.addEventListener('click', startScreenShare);

  btnUnlock.addEventListener('click', () => {
    unlockBanner.classList.add('hidden');
    if (activeEngine === 'screen') {
      htmlVideo.muted = false;
      htmlVideo.play().catch(() => {});
      return;
    }
    applyPlaybackState(true, lastDesiredTime, lastDesiredRate, true);
    ctx.send({ type: 'cin_req_sync' });
  });

  btnTogglePlay.addEventListener('click', async () => {
    sfx.pop();
    const playing = await getIsPlaying();
    const t = await getCurrentTimeSec();
    const nextPlay = !playing;
    await applyPlaybackState(nextPlay, t, SPEEDS[speedIdx], false);
    broadcastControl(nextPlay ? 'play' : 'pause', t, nextPlay);
  });

  btnBack10.addEventListener('click', async () => {
    sfx.pop();
    const t = Math.max(0, (await getCurrentTimeSec()) - 10);
    const playing = await getIsPlaying();
    await applyPlaybackState(playing, t, SPEEDS[speedIdx], true);
    broadcastControl('seek', t, playing);
  });

  btnFwd10.addEventListener('click', async () => {
    sfx.pop();
    const t = (await getCurrentTimeSec()) + 10;
    const playing = await getIsPlaying();
    await applyPlaybackState(playing, t, SPEEDS[speedIdx], true);
    broadcastControl('seek', t, playing);
  });

  btnSpeed.addEventListener('click', async () => {
    sfx.pop();
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    const rate = SPEEDS[speedIdx];
    btnSpeed.textContent = `⚡ ${rate}×`;
    const t = await getCurrentTimeSec();
    const playing = await getIsPlaying();
    await applyPlaybackState(playing, t, rate, false);
    broadcastControl('rate', t, playing, rate);
  });

  btnSyncNow.addEventListener('click', async () => {
    sfx.pop();
    const t = await getCurrentTimeSec();
    const playing = await getIsPlaying();
    broadcastControl('seek', t, playing, SPEEDS[speedIdx]);
    showToast(`🔄 تمت مزامنة التوقيت عند ${formatClock(t)}!`);
  });

  // ==================== Modern Cinema Tabs, Floating HUD, Mic, Rotate & Fullscreen Chat ====================
  function switchCinemaTab(tabName) {
    document.querySelectorAll('[data-cin-tab]').forEach((t) => {
      const active = t.dataset.cinTab === tabName;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', String(active));
    });
    ['browse', 'queue', 'sources'].forEach((name) => {
      const panel = document.getElementById(`cin-panel-${name}`);
      if (panel) panel.classList.toggle('hidden', name !== tabName);
    });
  }

  document.querySelectorAll('[data-cin-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      sfx.pop();
      switchCinemaTab(tab.dataset.cinTab);
    });
  });

  function closeHudFlyouts() {
    micPopover.classList.add('hidden');
    reactTray.classList.add('hidden');
    btnFabMic.setAttribute('aria-expanded', 'false');
    btnHudReact.setAttribute('aria-expanded', 'false');
  }

  function wakeHud(ms = 4200) {
    fsHud.classList.add('is-awake');
    clearTimeout(hudFadeTimer);
    hudFadeTimer = setTimeout(() => {
      const hasOpen = !micPopover.classList.contains('hidden')
        || !reactTray.classList.contains('hidden')
        || !fsChatDrawer.classList.contains('hidden');
      if (!hasOpen) {
        fsHud.classList.remove('is-awake');
      }
    }, ms);
  }

  stageBox.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#cin-fs-hud') && !e.target.closest('#cin-fs-chat-drawer')) {
      closeHudFlyouts();
    }
    wakeHud(3800);
  });

  // Sync Floating Mic Button state with existing room voice controls!
  const rootVoiceCall = document.getElementById('btn-voice-call');
  const rootVoiceMute = document.getElementById('btn-voice-mute');
  const rootVoiceWalkie = document.getElementById('btn-voice-walkie');
  const rootVoiceRecBar = document.getElementById('voice-rec-bar');
  const rootVoiceRecSend = document.getElementById('btn-voice-rec-send');
  const rootVoiceIncoming = document.getElementById('voice-incoming-banner');
  const rootVoiceAccept = document.getElementById('btn-voice-accept');

  function syncFloatingMicUI() {
    if (!rootVoiceCall) return;
    const isRec = rootVoiceRecBar && !rootVoiceRecBar.classList.contains('hidden');
    const isRinging = rootVoiceIncoming && !rootVoiceIncoming.classList.contains('hidden');
    const inCall = rootVoiceMute && !rootVoiceMute.classList.contains('hidden');
    const isMuted = inCall && rootVoiceMute.textContent.includes('مكتوم');

    btnFabMic.classList.remove('is-live', 'is-muted', 'is-ringing', 'is-rec');

    if (isRinging) {
      btnFabMic.classList.add('is-ringing');
      fabMicIcon.textContent = '📞';
      btnMicAccept.classList.remove('hidden');
      wakeHud(8000);
    } else {
      btnMicAccept.classList.add('hidden');
      if (isRec) {
        btnFabMic.classList.add('is-rec');
        fabMicIcon.textContent = '🔴';
      } else if (inCall && isMuted) {
        btnFabMic.classList.add('is-muted');
        fabMicIcon.textContent = '🔇';
      } else if (inCall) {
        btnFabMic.classList.add('is-live');
        fabMicIcon.textContent = '🎤';
      } else {
        fabMicIcon.textContent = '🎤';
      }
    }

    btnMicCall.textContent = inCall ? '📵 إنهاء المكالمة' : '🎧 مكالمة حية';
    btnMicMute.classList.toggle('hidden', !inCall);
    btnMicMute.textContent = isMuted ? '🎤 فتح المايك' : '🔇 كتم المايك';
    btnMicWalkie.textContent = isRec ? '✅ إرسال الصوت' : '🎙️ رسالة صوتية';
  }

  const voiceObserver = new MutationObserver(syncFloatingMicUI);
  [rootVoiceCall, rootVoiceMute, rootVoiceRecBar, rootVoiceIncoming].forEach((el) => {
    if (el) voiceObserver.observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
  });

  btnFabMic.addEventListener('click', (e) => {
    e.stopPropagation();
    sfx.pop();
    const opening = micPopover.classList.contains('hidden');
    closeHudFlyouts();
    if (opening) {
      syncFloatingMicUI();
      micPopover.classList.remove('hidden');
      btnFabMic.setAttribute('aria-expanded', 'true');
      wakeHud(6000);
    }
  });

  btnMicCall.addEventListener('click', () => {
    if (rootVoiceCall) rootVoiceCall.click();
    closeHudFlyouts();
  });

  btnMicMute.addEventListener('click', () => {
    if (rootVoiceMute) rootVoiceMute.click();
    closeHudFlyouts();
  });

  btnMicWalkie.addEventListener('click', () => {
    const isRec = rootVoiceRecBar && !rootVoiceRecBar.classList.contains('hidden');
    if (isRec && rootVoiceRecSend) rootVoiceRecSend.click();
    else if (rootVoiceWalkie) rootVoiceWalkie.click();
    closeHudFlyouts();
  });

  btnMicAccept.addEventListener('click', () => {
    if (rootVoiceAccept) rootVoiceAccept.click();
    closeHudFlyouts();
  });

  // Discreet Hidden Reactions Tray (Works seamlessly inside Fullscreen!)
  btnHudReact.addEventListener('click', (e) => {
    e.stopPropagation();
    sfx.pop();
    const opening = reactTray.classList.contains('hidden');
    closeHudFlyouts();
    if (opening) {
      reactTray.classList.remove('hidden');
      btnHudReact.setAttribute('aria-expanded', 'true');
      wakeHud(6000);
    }
  });

  document.querySelectorAll('[data-cin-react]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const emoji = btn.dataset.cinReact;
      spawnCinemaReaction(emoji, false);
      ctx.send({ type: 'cin_react', emoji });
      if (ctx.isDemo() && Math.random() < 0.6) {
        setTimeout(() => spawnCinemaReaction(emoji, true), 650);
      }
      setTimeout(() => {
        reactTray.classList.add('hidden');
        btnHudReact.setAttribute('aria-expanded', 'false');
        wakeHud(2200);
      }, 260);
    });
  });

  // Fullscreen & Theater Live Chat Drawer + Translucent Incoming Chat Toasts!
  function appendFsChatBubble(entry) {
    const row = document.createElement('div');
    row.className = `cin-fs-msg is-${entry.kind}`;
    if (entry.kind !== 'system') {
      const a = document.createElement('div');
      a.className = 'cin-fs-msg-author';
      a.textContent = entry.author;
      row.appendChild(a);
    }
    const b = document.createElement('div');
    b.textContent = entry.text;
    row.appendChild(b);
    fsChatMsgs.appendChild(row);
    while (fsChatMsgs.children.length > 40) fsChatMsgs.firstChild.remove();
    fsChatMsgs.scrollTop = fsChatMsgs.scrollHeight;
  }

  function popFsChatToast(entry) {
    if (!isOpen || entry.kind === 'system') return;
    if (!fsChatDrawer.classList.contains('hidden')) return;
    const toast = document.createElement('div');
    toast.className = 'cin-fs-toast';
    const strong = document.createElement('strong');
    strong.textContent = `${entry.author}:`;
    const span = document.createElement('span');
    span.textContent = entry.text;
    toast.append(strong, span);
    fsChatFeed.appendChild(toast);
    while (fsChatFeed.children.length > 3) fsChatFeed.firstChild.remove();
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      setTimeout(() => toast.remove(), 360);
    }, 5200);
  }

  function updateFsUnreadBadge() {
    fsUnreadBadge.textContent = String(fsUnreadCount);
    fsUnreadBadge.classList.toggle('hidden', fsUnreadCount === 0);
  }

  function toggleFsChat(forceState = null) {
    const show = forceState !== null ? forceState : fsChatDrawer.classList.contains('hidden');
    fsChatDrawer.classList.toggle('hidden', !show);
    btnHudChat.classList.toggle('is-active', show);
    btnHudChat.setAttribute('aria-expanded', String(show));
    if (show) {
      fsUnreadCount = 0;
      updateFsUnreadBadge();
      fsChatMsgs.scrollTop = fsChatMsgs.scrollHeight;
      wakeHud(6000);
    } else {
      wakeHud(2600);
    }
  }

  btnHudChat.addEventListener('click', (e) => {
    e.stopPropagation();
    sfx.pop();
    closeHudFlyouts();
    toggleFsChat();
  });

  btnFsChatClose.addEventListener('click', () => {
    sfx.soft();
    toggleFsChat(false);
  });

  fsChatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = fsChatInput.value.trim();
    if (!text) return;
    if (typeof ctx.sendChat === 'function') ctx.sendChat(text);
    fsChatInput.value = '';
  });

  document.querySelectorAll('[data-cin-quick]').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (typeof ctx.sendChat === 'function') ctx.sendChat(chip.dataset.cinQuick);
    });
  });

  if (typeof ctx.onChat === 'function') {
    ctx.onChat((entry) => {
      appendFsChatBubble(entry);
      if (isOpen && entry.kind === 'partner' && fsChatDrawer.classList.contains('hidden')) {
        fsUnreadCount += 1;
        updateFsUnreadBadge();
        popFsChatToast(entry);
      }
    });
  }

  // Screen Rotation (Native Landscape Orientation Lock + Universal CSS 90° Fallback for iOS/Desktop/WebView!)
  function withTimeout(promise, ms = 450) {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
    ]);
  }

  function updateRotateUI() {
    btnRotate.textContent = isRotated ? '↩️ إلغاء التدوير' : '📱 تدوير الشاشة';
    btnHudRotate.classList.toggle('is-active', isRotated);
    btnHudRotate.title = isRotated ? 'إلغاء التدوير الأفقي' : 'تدوير الشاشة أفقياً';
  }

  async function toggleScreenRotate() {
    sfx.pop();
    closeHudFlyouts();

    if (isRotated) {
      isRotated = false;
      document.body.classList.remove('cin-rotated-landscape');
      if (screen.orientation && typeof screen.orientation.unlock === 'function') {
        try { screen.orientation.unlock(); } catch {}
      }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      updateRotateUI();
      announce('تم إلغاء تدوير الشاشة');
      return;
    }

    // Only try native Fullscreen + Screen Orientation Lock on portrait touch screens (with fast 450ms timeout!)
    let nativeLocked = false;
    const isPortraitTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches && window.innerHeight > window.innerWidth;
    if (isPortraitTouch && screen.orientation && typeof screen.orientation.lock === 'function') {
      try {
        if (!document.fullscreenElement && stageBox.requestFullscreen) {
          await withTimeout(stageBox.requestFullscreen(), 450);
        }
        await withTimeout(screen.orientation.lock('landscape'), 450);
        nativeLocked = true;
      } catch {}
    }

    isRotated = true;
    if (!nativeLocked) {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      document.body.classList.add('cin-rotated-landscape');
    }
    updateRotateUI();
    wakeHud(4500);
    announce('تم تدوير شاشة السينما للوضع الأفقي');
  }

  function toggleCinemaFullscreen() {
    sfx.pop();
    closeHudFlyouts();
    if (isRotated && document.body.classList.contains('cin-rotated-landscape')) {
      isRotated = false;
      document.body.classList.remove('cin-rotated-landscape');
      updateRotateUI();
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (stageBox.requestFullscreen) {
      stageBox.requestFullscreen().catch(() => {
        showToast('اضغط زر «📱 تدوير الشاشة» للعرض الأفقي الكامل!');
      });
    } else if (htmlVideo.webkitEnterFullscreen && (activeEngine === 'html5' || activeEngine === 'local')) {
      htmlVideo.webkitEnterFullscreen();
    }
  }

  btnRotate.addEventListener('click', toggleScreenRotate);
  btnHudRotate.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleScreenRotate();
  });
  btnFullscreen.addEventListener('click', toggleCinemaFullscreen);
  btnHudFs.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleCinemaFullscreen();
  });

  document.addEventListener('fullscreenchange', () => {
    const inFs = Boolean(document.fullscreenElement);
    btnHudFs.classList.toggle('is-active', inFs);
    if (!inFs && isRotated && !document.body.classList.contains('cin-rotated-landscape')) {
      isRotated = false;
      if (screen.orientation && typeof screen.orientation.unlock === 'function') {
        try { screen.orientation.unlock(); } catch {}
      }
      updateRotateUI();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isRotated) {
      isRotated = false;
      document.body.classList.remove('cin-rotated-landscape');
      updateRotateUI();
    }
  });

  btnNextQueue.addEventListener('click', () => {
    sfx.pop();
    playNextInQueue(true);
  });

  btnClearQueue.addEventListener('click', () => {
    if (queue.length === 0) return;
    sfx.soft();
    queue = [];
    renderQueue();
    broadcastQueue();
    showToast('🗑️ تم تفريغ قائمة السهرة');
  });

  // ==================== Heartbeat & Live Clock Timers ====================
  function startTimers() {
    stopTimers();
    clockTimer = setInterval(async () => {
      if (!isOpen) return;
      const t = await getCurrentTimeSec();
      elTimeReadout.textContent = formatClock(t);
    }, 500);

    heartbeatTimer = setInterval(async () => {
      if (!isOpen || !currentItem || ctx.isDemo() || !ctx.isPartnerPresent()) return;
      if (ctx.getMyRole() !== 'host') return;
      if (!['youtube', 'vimeo', 'html5', 'local'].includes(activeEngine)) return;
      const playing = await getIsPlaying();
      const t = await getCurrentTimeSec();
      ctx.send({
        type: 'cin_hb',
        itemId: currentItem.id,
        time: Math.round(t * 100) / 100,
        playing,
        rate: SPEEDS[speedIdx],
      });
    }, 3600);
  }

  function stopTimers() {
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  }

  // ==================== Public Controller API ====================
  return {
    open() {
      isOpen = true;
      updateControlsEnabled();
      renderQueue();
      syncFloatingMicUI();
      updateRotateUI();
      startTimers();
      wakeHud(3500);

      // Hydrate fullscreen chat drawer from recent room chat history
      if (fsChatMsgs.children.length === 0 && typeof ctx.getRecentChat === 'function') {
        ctx.getRecentChat().forEach(appendFsChatBubble);
      }

      if (!currentItem) {
        showOnlySlot('empty');
        setStatusPills('🎬 جاهز', '✨ متزامنان');
        showStageBadge('');
      }
      if (!ctx.isDemo() && ctx.isPartnerPresent() && ctx.getMyRole() === 'guest') {
        ctx.send({ type: 'cin_hello' });
        if (ytBrowser.items.length === 0) {
          renderYtBrowser();
        }
      } else if (ytBrowser.items.length === 0) {
        // Host / Demo automatically populates live YouTube shelf and shares it!
        performYouTubeBrowse('ملخصات افلام', { label: '🎬 ملخصات أفلام', activeCat: 'ملخصات افلام', broadcast: true });
      }
    },

    close() {
      isOpen = false;
      hideSuggestions();
      closeHudFlyouts();
      toggleFsChat(false);
      stopTimers();
      if (isRotated) {
        isRotated = false;
        document.body.classList.remove('cin-rotated-landscape');
        if (screen.orientation && typeof screen.orientation.unlock === 'function') {
          try { screen.orientation.unlock(); } catch {}
        }
        updateRotateUI();
      }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      teardownPlayers(false);
      currentItem = null;
    },

    async onMessage(msg) {
      if (!msg || !msg.type) return;

      if (msg.type === 'cin_hello') {
        if (queue.length > 0) broadcastQueue();
        if (ytBrowser.items.length > 0) broadcastYtBrowserState();
        if (currentItem && currentItem.platform !== 'screen' && currentItem.platform !== 'local') {
          const t = await getCurrentTimeSec();
          const playing = await getIsPlaying();
          ctx.send({ type: 'cin_load', item: { ...currentItem, startSec: Math.floor(t) }, autoplay: playing });
        }
        return;
      }

      if (msg.type === 'cin_yt_browse') {
        switchCinemaTab('browse');
        ytBrowser.loading = false;
        ytBrowser.query = msg.query || '';
        ytBrowser.label = msg.label || msg.query || 'يوتيوب';
        ytBrowser.activeCat = msg.activeCat || '';
        ytBrowser.byName = msg.byName || ctx.getPartner().name;
        ytBrowser.items = Array.isArray(msg.items) ? msg.items : [];
        ytBrowser.spotlightId = msg.spotlightId || null;
        ytBrowser.spotlightBy = msg.spotlightBy || '';
        suppressScrollUntil = performance.now() + 450;
        ytGrid.scrollTop = 0;
        renderYtBrowser();
        showToast(`🔍 ${ytBrowser.byName} يتصفح الآن: ${ytBrowser.label}`);
        return;
      }

      if (msg.type === 'cin_yt_scroll' && typeof msg.ratio === 'number') {
        const maxScroll = ytGrid.scrollHeight - ytGrid.clientHeight;
        if (maxScroll > 20) {
          suppressScrollUntil = performance.now() + 450;
          ytGrid.scrollTop = Math.round(Math.max(0, Math.min(1, msg.ratio)) * maxScroll);
        }
        return;
      }

      if (msg.type === 'cin_yt_spot' && msg.id) {
        ytBrowser.spotlightId = msg.id;
        ytBrowser.spotlightBy = msg.byName || ctx.getPartner().name;
        renderYtBrowser();
        const card = ytGrid.querySelector(`[data-yt-id="${CSS.escape(msg.id)}"]`);
        if (card) {
          suppressScrollUntil = performance.now() + 600;
          card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        sfx.pop();
        showToast(`👆 ${ytBrowser.spotlightBy} يشير إلى: «${(msg.title || 'فيديو').slice(0, 42)}»!`);
        return;
      }

      if (msg.type === 'cin_load' && msg.item) {
        showToast(`🍿 ${ctx.getPartner().name} شغّل: ${msg.item.title || 'فيديو جديد'}`);
        loadMediaItem(msg.item, false, msg.autoplay !== false);
        return;
      }

      if (msg.type === 'cin_ctrl') {
        const targetRate = Number(msg.rate) || 1;
        const rIdx = SPEEDS.indexOf(targetRate);
        if (rIdx >= 0) {
          speedIdx = rIdx;
          btnSpeed.textContent = `⚡ ${targetRate}×`;
        }
        const netLagSec = msg.playing && msg.sentAt ? Math.min(1.5, Math.max(0, (Date.now() - msg.sentAt) / 1000)) : 0;
        const targetTime = (Number(msg.time) || 0) + netLagSec;
        const forceSeek = msg.action === 'seek';
        await applyPlaybackState(Boolean(msg.playing), targetTime, targetRate, forceSeek);
        if (msg.action === 'seek') {
          showToast(`🔄 ${ctx.getPartner().name} ضبط الوقت عند ${formatClock(targetTime)}`);
        }
        return;
      }

      if (msg.type === 'cin_hb') {
        if (!currentItem || currentItem.id !== msg.itemId) return;
        const localPlaying = await getIsPlaying();
        const localTime = await getCurrentTimeSec();
        const drift = Math.abs(localTime - (Number(msg.time) || 0));
        if (localPlaying !== Boolean(msg.playing) || drift > DRIFT_TOLERANCE_SEC) {
          await applyPlaybackState(Boolean(msg.playing), Number(msg.time) || 0, Number(msg.rate) || 1, drift > DRIFT_TOLERANCE_SEC);
        }
        return;
      }

      if (msg.type === 'cin_req_sync') {
        if (!currentItem) return;
        const t = await getCurrentTimeSec();
        const playing = await getIsPlaying();
        ctx.send({
          type: 'cin_ctrl',
          action: 'seek',
          time: Math.round(t * 100) / 100,
          playing,
          rate: SPEEDS[speedIdx],
          sentAt: Date.now(),
        });
        return;
      }

      if (msg.type === 'cin_queue' && Array.isArray(msg.queue)) {
        queue = msg.queue;
        renderQueue();
        return;
      }

      if (msg.type === 'cin_react' && msg.emoji) {
        spawnCinemaReaction(msg.emoji, true);
        return;
      }

      if (msg.type === 'cin_local_ready') {
        localBannerText.textContent = `📁 ${ctx.getPartner().name} جهّز ملف «${msg.name || 'فيلم'}» — اختر نفس الملف من جهازك للمزامنة بدون نت!`;
        localBanner.classList.remove('hidden');
        showToast(`📁 ${ctx.getPartner().name} اختار فيلماً من جهازه للمشاهدة المتزامنة!`);
        return;
      }

      if (msg.type === 'cin_rtc_offer' && msg.sdp) {
        handleIncomingScreenOffer(msg.sdp);
        return;
      }

      if (msg.type === 'cin_rtc_answer' && msg.sdp && screenPc) {
        try {
          await screenPc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          for (const c of pendingIce.splice(0)) {
            await screenPc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
          }
        } catch {}
        return;
      }

      if (msg.type === 'cin_rtc_ice' && msg.candidate) {
        if (screenPc && screenPc.remoteDescription) {
          screenPc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        } else {
          pendingIce.push(msg.candidate);
        }
        return;
      }

      if (msg.type === 'cin_screen_stop') {
        stopScreenShare(false);
        showToast(`⏹️ أوقف ${ctx.getPartner().name} بث الشاشة`);
      }
    },
  };
}
