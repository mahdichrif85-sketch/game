// ============================================================================
// لعبة Meriem 👑💖 — Main Application Controller
// Features Dynamic Lazy Loading (import()) for 8 Games + Watch Party Cinema + Voice Mic
// ============================================================================

import { AVATARS, PROFILE_COLORS } from './data.js';
import { sfx, spawnFloatingEmoji, launchConfetti, showToast } from './sound.js';
import { RoomTransport, generateRoomCode, cleanRoomCode } from './network.js';
import { createVoiceController } from './voice.js';

const THEMES = ['strawberry', 'matcha', 'twilight'];
const THEME_NAMES = {
  strawberry: '🌸 فراولة ولافندر',
  matcha: '🍵 ماتشا وخوخ',
  twilight: '🌙 سحابة ليلية',
};

const ALL_VIEWS = ['hub', 'sync', 'td', 'draw', 'brain', 'memory', 'trivia', 'hockey', 'slice', 'cinema'];

const state = {
  me: {
    name: '',
    avatar: AVATARS[0],
    color: PROFILE_COLORS[0].hex,
    score: 0,
  },
  partner: {
    name: 'بانتظار الشريك...',
    avatar: '☁️',
    color: PROFILE_COLORS[2].hex,
    score: 0,
    present: false,
  },
  theme: 'strawberry',
  activeView: 'hub',
  pendingInviteCode: null,
  unreadMobileChat: 0,
};

const transport = new RoomTransport();

// ==================== DOM References ====================
const entryScreen = document.getElementById('entry-screen');
const roomScreen = document.getElementById('room-screen');
const nameInput = document.getElementById('player-name-input');
const avatarGrid = document.getElementById('avatar-grid');
const colorGrid = document.getElementById('color-grid');
const joinCodeInput = document.getElementById('join-code-input');
const transportHint = document.getElementById('transport-hint');

const inviteArrivalBanner = document.getElementById('invite-arrival-banner');
const inviteArrivalCode = document.getElementById('invite-arrival-code');
const entryDefaultActions = document.getElementById('entry-default-actions');
const entryInviteActions = document.getElementById('entry-invite-actions');

// HUD refs
const hudMeAvatar = document.getElementById('hud-me-avatar');
const hudMeName = document.getElementById('hud-me-name');
const hudMeScore = document.getElementById('hud-me-score');
const hudPartnerAvatar = document.getElementById('hud-partner-avatar');
const hudPartnerName = document.getElementById('hud-partner-name');
const hudPartnerScore = document.getElementById('hud-partner-score');
const roomStatusPill = document.getElementById('room-status-pill');
const btnBackHub = document.getElementById('btn-back-hub');
const waitingBanner = document.getElementById('waiting-banner');
const waitingRoomCode = document.getElementById('waiting-room-code');

// Chat refs
const chatPanel = document.getElementById('chat-panel');
const chatMessages = document.getElementById('chat-messages');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const mobileChatToggle = document.getElementById('btn-mobile-chat-toggle');
const mobileUnreadBadge = document.getElementById('mobile-unread-badge');

// Dialogs
const inviteDialog = document.getElementById('invite-dialog');
const helpDialog = document.getElementById('help-dialog');
const dialogRoomCode = document.getElementById('dialog-room-code');
const dialogInviteUrl = document.getElementById('dialog-invite-url');
const dialogNetNote = document.getElementById('dialog-net-note');

// ==================== Game Context & Dynamic Lazy Loader ====================
const chatSubscribers = new Set();
const recentChatHistory = [];

const gameCtx = {
  send(msg) {
    transport.send(msg);
  },
  isDemo() {
    return transport.mode === 'demo';
  },
  isPartnerPresent() {
    return state.partner.present;
  },
  getMyRole() {
    return transport.role || 'host';
  },
  getMe() {
    return state.me;
  },
  getPartner() {
    return state.partner;
  },
  addScores(myDelta, partnerDelta) {
    state.me.score += myDelta;
    state.partner.score += partnerDelta;
    renderHUD();
  },
  addPartnerChat(text) {
    appendChatMessage('partner', `${state.partner.avatar} ${state.partner.name}`, text);
  },
  addVoiceChat(kind, author, audioUrl, durationSec) {
    return appendVoiceMessage(kind, author, audioUrl, durationSec);
  },
  sendChat(text) {
    sendChatMessage(text);
  },
  onChat(fn) {
    chatSubscribers.add(fn);
    return () => chatSubscribers.delete(fn);
  },
  getRecentChat() {
    return recentChatHistory.slice();
  },
};

const voice = createVoiceController(gameCtx);

// Each game is only downloaded over 4G the very first time a player opens it!
const GAME_LOADERS = {
  sync: () => import('./games/syncQuiz.js').then((m) => m.createSyncQuiz(gameCtx)),
  td: () => import('./games/truthDare.js').then((m) => m.createTruthDareGame(gameCtx)),
  draw: () => import('./games/drawGame.js').then((m) => m.createDrawGame(gameCtx)),
  brain: () => import('./games/brainGame.js').then((m) => m.createBrainGame(gameCtx)),
  memory: () => import('./games/memoryGame.js').then((m) => m.createMemoryGame(gameCtx)),
  trivia: () => import('./games/triviaGame.js').then((m) => m.createTriviaGame(gameCtx)),
  hockey: () => import('./games/hockeyGame.js').then((m) => m.createHockeyGame(gameCtx)),
  slice: () => import('./games/sliceGame.js').then((m) => m.createSliceGame(gameCtx)),
  cinema: () => import('./games/cinemaRoom.js').then((m) => m.createCinemaRoom(gameCtx)),
};

const loadedGames = {};
const loadingPromises = {};
let viewReadyPromise = Promise.resolve();

function ensureGame(name) {
  if (loadedGames[name]) return Promise.resolve(loadedGames[name]);
  if (!GAME_LOADERS[name]) return Promise.resolve(null);
  if (!loadingPromises[name]) {
    loadingPromises[name] = GAME_LOADERS[name]().then((inst) => {
      loadedGames[name] = inst;
      return inst;
    });
  }
  return loadingPromises[name];
}

// ==================== Modern Web Guidance: Dialog Fallbacks ====================
function setupNativeDialogs() {
  const dialogs = document.querySelectorAll('dialog[closedby="any"]');
  dialogs.forEach((d) => {
    d.addEventListener('close', () => {
      d.returnValue = '';
    });
  });

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialogs.forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    });
  }
}

// ==================== Profile, Theme & Sound Setup ====================
function loadSavedProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem('maryam_profile_v1') || localStorage.getItem('sahaba_profile_v1') || '{}');
    if (saved.name) state.me.name = saved.name;
    if (saved.avatar && AVATARS.includes(saved.avatar)) state.me.avatar = saved.avatar;
    if (saved.color) state.me.color = saved.color;
    if (saved.theme && THEMES.includes(saved.theme)) state.theme = saved.theme;
  } catch {}
  nameInput.value = state.me.name;
  applyTheme(state.theme);
}

function saveProfile() {
  try {
    localStorage.setItem('maryam_profile_v1', JSON.stringify({
      name: state.me.name,
      avatar: state.me.avatar,
      color: state.me.color,
      theme: state.theme,
    }));
  } catch {}
}

function applyTheme(theme) {
  state.theme = THEMES.includes(theme) ? theme : 'strawberry';
  document.documentElement.setAttribute('data-theme', state.theme);
  document.querySelectorAll('[data-set-theme]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.setTheme === state.theme);
  });
  saveProfile();
}

function updateSoundIcons() {
  const icon = sfx.isMuted() ? '🔇' : '🔊';
  document.getElementById('entry-sound-btn').textContent = icon;
  document.getElementById('btn-room-sound').textContent = icon;
}

function renderPickers() {
  avatarGrid.innerHTML = '';
  AVATARS.forEach((av) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `avatar-opt${state.me.avatar === av ? ' is-selected' : ''}`;
    btn.textContent = av;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(state.me.avatar === av));
    btn.addEventListener('click', () => {
      sfx.pop();
      state.me.avatar = av;
      renderPickers();
      saveProfile();
    });
    avatarGrid.appendChild(btn);
  });

  colorGrid.innerHTML = '';
  PROFILE_COLORS.forEach((col) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `color-opt${state.me.color === col.hex ? ' is-selected' : ''}`;
    btn.style.backgroundColor = col.hex;
    btn.title = col.name;
    btn.setAttribute('aria-label', col.name);
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(state.me.color === col.hex));
    btn.addEventListener('click', () => {
      sfx.pop();
      state.me.color = col.hex;
      renderPickers();
      saveProfile();
    });
    colorGrid.appendChild(btn);
  });
}

function ensurePlayerName() {
  const typed = nameInput.value.trim();
  state.me.name = typed || (transport.role === 'guest' ? 'Meriem' : 'صاحب الغرفة');
  saveProfile();
}

// ==================== Invite URL Helpers ====================
function getInviteLink() {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  if (transport.code && transport.mode !== 'demo') {
    url.searchParams.set('room', transport.code);
  }
  return url.toString();
}

async function copyText(text, successMsg) {
  try {
    await navigator.clipboard.writeText(text);
    sfx.pop();
    showToast(successMsg);
  } catch {
    const tmp = document.createElement('input');
    tmp.value = text;
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
    sfx.pop();
    showToast(successMsg);
  }
}

function shareWhatsApp() {
  const link = getInviteLink();
  const text = `تعالي نلعب معاً في «لعبة Meriem» 👑💖\nادخلي مباشرة من هذا الرابط:\n${link}\n(كود الغرفة: ${transport.code})`;
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
}

function openInviteDialog() {
  if (transport.mode === 'demo') {
    showToast('أنت الآن في وضع التجربة مع مشمش 🐱 — أنشئ غرفة أونلاين لمشاركة الرابط!');
    return;
  }
  sfx.pop();
  dialogRoomCode.textContent = transport.code || '------';
  dialogInviteUrl.value = getInviteLink();
  dialogNetNote.textContent = transport.mode === 'ws'
    ? '⚡ الغرفة تعمل عبر سيرفر WebSocket المباشر (اتصال فائق الاستقرار لهواتف 4G والكمبيوتر).'
    : '🌐 الغرفة تعمل عبر اتصال مباشر P2P (WebRTC) — تأكد أن الصفحة تبقى مفتوحة أثناء انتظار الشريك.';
  inviteDialog.showModal();
}

// ==================== Room Lifecycle & Lazy Navigation ====================
function renderHUD() {
  hudMeAvatar.textContent = state.me.avatar;
  hudMeAvatar.style.background = `${state.me.color}33`;
  hudMeName.textContent = state.me.name;
  hudMeScore.textContent = String(state.me.score);

  hudPartnerAvatar.textContent = state.partner.avatar;
  hudPartnerAvatar.style.background = `${state.partner.color}33`;
  hudPartnerName.textContent = state.partner.name;
  hudPartnerScore.textContent = String(state.partner.score);

  const showWaiting = !state.partner.present && transport.mode !== 'demo';
  waitingBanner.classList.toggle('hidden', !showWaiting);
  waitingRoomCode.textContent = transport.code || '------';
}

function enterRoomScreen() {
  entryScreen.classList.add('hidden');
  roomScreen.classList.remove('hidden');
  chatMessages.innerHTML = '';
  state.me.score = 0;
  state.partner.score = 0;
  state.unreadMobileChat = 0;
  updateMobileUnread();
  switchView('hub', false);
  renderHUD();
}

function leaveRoom() {
  sfx.soft();
  voice.reset();
  Object.values(loadedGames).forEach((g) => g.close());
  transport.disconnect();
  recentChatHistory.length = 0;
  document.body.classList.remove('is-cinema-active', 'cin-rotated-landscape', 'cinema-lights-off');
  state.partner = {
    name: 'بانتظار الشريك...',
    avatar: '☁️',
    color: PROFILE_COLORS[2].hex,
    score: 0,
    present: false,
  };
  chatPanel.classList.remove('is-mobile-open');
  roomScreen.classList.add('hidden');
  entryScreen.classList.remove('hidden');

  if (location.search.includes('room=')) {
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete('room');
    history.replaceState({}, '', cleanUrl.toString());
  }
}

function switchView(viewName, broadcast = false) {
  if (state.activeView !== 'hub' && loadedGames[state.activeView]) {
    loadedGames[state.activeView].close();
  }
  state.activeView = viewName;

  document.body.classList.toggle('is-cinema-active', viewName === 'cinema');
  if (viewName !== 'cinema') {
    document.body.classList.remove('cin-rotated-landscape', 'cinema-lights-off');
  }

  ALL_VIEWS.forEach((name) => {
    const el = document.getElementById(`view-${name}`);
    if (el) el.classList.toggle('hidden', name !== viewName);
  });

  btnBackHub.classList.toggle('hidden', viewName === 'hub');

  // Notify partner immediately BEFORE async lazy-load so both start loading in parallel!
  if (broadcast) {
    transport.send({ type: 'nav_game', view: viewName });
  }

  if (viewName !== 'hub') {
    viewReadyPromise = ensureGame(viewName)
      .then((game) => {
        if (game && state.activeView === viewName) {
          game.open();
        }
      })
      .catch(() => {
        showToast('⚠️ تعذر تحميل اللعبة، تحقق من الإنترنت وحاول مجدداً.');
      });
  } else {
    viewReadyPromise = Promise.resolve();
  }
  return viewReadyPromise;
}

// ==================== Chat, Voice Clips & Reactions ====================
function appendChatMessage(kind, author, text) {
  const wrap = document.createElement('div');
  wrap.className = `chat-msg is-${kind}`;

  if (kind !== 'system') {
    const authorEl = document.createElement('div');
    authorEl.className = 'chat-msg-author';
    authorEl.textContent = author;
    wrap.appendChild(authorEl);
  }

  const bodyEl = document.createElement('div');
  bodyEl.textContent = text;
  wrap.appendChild(bodyEl);

  chatMessages.appendChild(wrap);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  const entry = { kind, author, text };
  recentChatHistory.push(entry);
  if (recentChatHistory.length > 30) recentChatHistory.shift();
  chatSubscribers.forEach((fn) => {
    try { fn(entry); } catch {}
  });

  if (kind === 'partner') {
    sfx.chat();
    if (window.innerWidth <= 920 && !chatPanel.classList.contains('is-mobile-open')) {
      state.unreadMobileChat += 1;
      updateMobileUnread();
    }
  }
}

function appendVoiceMessage(kind, author, audioUrl, durationSec) {
  const wrap = document.createElement('div');
  wrap.className = `chat-msg is-${kind}`;

  const authorEl = document.createElement('div');
  authorEl.className = 'chat-msg-author';
  authorEl.textContent = author;

  const box = document.createElement('div');
  box.className = 'chat-voice-player';

  const meta = document.createElement('span');
  meta.className = 'chat-voice-meta';
  meta.textContent = `🎙️ رسالة صوتية (${durationSec}ث)`;

  const audio = document.createElement('audio');
  audio.className = 'chat-voice-audio';
  audio.controls = true;
  audio.preload = 'auto';
  audio.src = audioUrl;

  box.append(meta, audio);
  wrap.append(authorEl, box);
  chatMessages.appendChild(wrap);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  if (kind === 'partner' && window.innerWidth <= 920 && !chatPanel.classList.contains('is-mobile-open')) {
    state.unreadMobileChat += 1;
    updateMobileUnread();
  }
  return audio;
}

function updateMobileUnread() {
  mobileUnreadBadge.textContent = String(state.unreadMobileChat);
  mobileUnreadBadge.classList.toggle('hidden', state.unreadMobileChat === 0);
}

function sendChatMessage(text) {
  const clean = text.trim();
  if (!clean) return;
  appendChatMessage('me', `${state.me.avatar} ${state.me.name}`, clean);
  sfx.pop();
  transport.send({ type: 'chat', text: clean });

  if (transport.mode === 'demo') {
    setTimeout(() => {
      const replies = [
        'مياو! كلامك لطيف جداً 🐱💖',
        'ههههه «لعبة Meriem» أمتع غرفة في العالم! 👑✨',
        'يلا نلعب صراحة وجرأة أو تحدي المعلومات الكبرى! 🔥🧠',
        'أنت أروع شريك لعب اليوم 🌸🎀',
      ];
      appendChatMessage('partner', `${state.partner.avatar} ${state.partner.name}`, replies[Math.floor(Math.random() * replies.length)]);
    }, 850);
  }
}

function triggerNudge(isRemote = false) {
  sfx.nudge();
  spawnFloatingEmoji('💓', 5);
  roomScreen.classList.remove('room-nudge-shake');
  void roomScreen.offsetWidth;
  roomScreen.classList.add('room-nudge-shake');
  showToast(isRemote ? `💓 ${state.partner.name} أرسل لك نبضة لطيفة!` : '💓 تم إرسال نبضة لشريكك!');
}

// ==================== Transport Event Handlers ====================
transport.on('status', (code, label) => {
  roomStatusPill.textContent = label;
  roomStatusPill.classList.toggle('is-online', code === 'online' || code === 'demo');
});

transport.on('peerConnected', ({ mode }) => {
  if (mode === 'demo') {
    state.partner = {
      name: 'مشمش',
      avatar: '🐱',
      color: PROFILE_COLORS[2].hex,
      score: 0,
      present: true,
    };
    renderHUD();
    appendChatMessage('system', '', '🐱 انضم «مشمش» ليلعب معك في لعبة Meriem بوضع التجربة!');
    appendChatMessage('partner', '🐱 مشمش', 'أهلاً بك في «لعبة Meriem»! صار عندنا «سينما Meriem 🍿🎬» للمشاهدة معاً + 8 ألعاب ممتعة + مايك ورسائل صوتية 🎙️👑 اختر لعبة أو افتح السينما!');
    sfx.match();
    return;
  }

  transport.send({
    type: 'hello',
    profile: {
      name: state.me.name,
      avatar: state.me.avatar,
      color: state.me.color,
    },
  });
});

transport.on('peerDisconnected', () => {
  const prevName = state.partner.name;
  voice.reset();
  state.partner.present = false;
  state.partner.name = 'بانتظار الشريك...';
  state.partner.avatar = '☁️';
  renderHUD();
  appendChatMessage('system', '', `☁️ غادر ${prevName} الغرفة. يمكنك إرسال الرابط مجدداً للعودة.`);
  showToast('انفصل الشريك عن الغرفة ☁️');
});

transport.on('error', (msg) => {
  showToast(`⚠️ ${msg}`);
});

async function forwardToGame(gameKey, msg) {
  await viewReadyPromise;
  const game = await ensureGame(gameKey);
  if (game) game.onMessage(msg);
}

transport.on('message', (msg) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'hello' && msg.profile) {
    const wasAbsent = !state.partner.present;
    state.partner.name = msg.profile.name || 'شريك لطيف';
    state.partner.avatar = msg.profile.avatar || '🐰';
    state.partner.color = msg.profile.color || PROFILE_COLORS[2].hex;
    state.partner.present = true;
    renderHUD();

    if (wasAbsent) {
      sfx.win();
      launchConfetti(50);
      spawnFloatingEmoji('💖', 5);
      showToast(`🎉 انضم ${state.partner.avatar} ${state.partner.name} إلى لعبة Meriem!`);
      appendChatMessage('system', '', `👑 دخل ${state.partner.avatar} ${state.partner.name} الغرفة! اختارا لعبة وابدآ المرح`);
      if (inviteDialog.open) inviteDialog.close();

      if (transport.role === 'host' && state.activeView !== 'hub') {
        transport.send({ type: 'nav_game', view: state.activeView });
      }
    }
    return;
  }

  if (msg.type === 'chat') {
    appendChatMessage('partner', `${state.partner.avatar} ${state.partner.name}`, msg.text);
    return;
  }

  if (msg.type === 'react') {
    sfx.react();
    spawnFloatingEmoji(msg.emoji, 4);
    return;
  }

  if (msg.type === 'nudge') {
    triggerNudge(true);
    return;
  }

  if (msg.type.startsWith('voice_')) {
    voice.onMessage(msg);
    return;
  }

  if (msg.type === 'nav_game') {
    sfx.pop();
    switchView(msg.view, false);
    const names = {
      hub: 'قائمة الألعاب 🏠',
      sync: '💞 اختبار التوافق',
      td: '🔥💎 صراحة وجرأة الأسطورية',
      draw: '🎨 ارسم وخمّن',
      brain: '🧩 تحدي الذكاء',
      memory: '🧠 تحدي الذاكرة الباستيل',
      trivia: '🧠🏆 تحدي المعلومات الكبرى',
      hockey: '🏒 هوكي النجوم السريع',
      slice: '🍓 سيف الفواكه الثنائي',
      cinema: '🍿🎬 سينما Meriem — غرفة المشاهدة',
    };
    showToast(`${state.partner.avatar} ${state.partner.name} فتح: ${names[msg.view] || ''}`);
    return;
  }

  if (msg.type.startsWith('sync_')) forwardToGame('sync', msg);
  else if (msg.type.startsWith('td_')) forwardToGame('td', msg);
  else if (msg.type.startsWith('draw_')) forwardToGame('draw', msg);
  else if (msg.type.startsWith('brain_')) forwardToGame('brain', msg);
  else if (msg.type.startsWith('mem_')) forwardToGame('memory', msg);
  else if (msg.type.startsWith('trv_')) forwardToGame('trivia', msg);
  else if (msg.type.startsWith('hk_')) forwardToGame('hockey', msg);
  else if (msg.type.startsWith('sl_')) forwardToGame('slice', msg);
  else if (msg.type.startsWith('cin_')) forwardToGame('cinema', msg);
});

// ==================== Bind All UI Events ====================
function bindEvents() {
  document.querySelectorAll('[data-set-theme]').forEach((b) => {
    b.addEventListener('click', () => {
      sfx.pop();
      applyTheme(b.dataset.setTheme);
    });
  });

  document.getElementById('btn-cycle-theme').addEventListener('click', () => {
    sfx.pop();
    const next = THEMES[(THEMES.indexOf(state.theme) + 1) % THEMES.length];
    applyTheme(next);
    showToast(`تم تغيير الألوان إلى: ${THEME_NAMES[next]}`);
  });

  const handleSoundToggle = () => {
    sfx.toggleMute();
    updateSoundIcons();
  };
  document.getElementById('entry-sound-btn').addEventListener('click', handleSoundToggle);
  document.getElementById('btn-room-sound').addEventListener('click', handleSoundToggle);

  const btnCreate = document.getElementById('btn-create-room');
  btnCreate.addEventListener('click', async () => {
    ensurePlayerName();
    btnCreate.disabled = true;
    try {
      const code = generateRoomCode();
      await transport.createRoom(code);
      enterRoomScreen();
      appendChatMessage('system', '', `👑 تم إنشاء غرفة «لعبة Meriem» بكود ${code} — أرسل الرابط لشريكك لينضم فوراً!`);
      sfx.match();
    } catch (err) {
      showToast(`⚠️ ${err.message || 'تعذر إنشاء الغرفة'}`);
    } finally {
      btnCreate.disabled = false;
    }
  });

  async function joinWithCode(rawCode, triggerBtn) {
    const code = cleanRoomCode(rawCode);
    if (code.length < 4) {
      showToast('أدخل كود غرفة صحيح (4 أحرف أو أكثر) 🎀');
      return;
    }
    ensurePlayerName();
    if (triggerBtn) triggerBtn.disabled = true;
    try {
      await transport.joinRoom(code);
      enterRoomScreen();
      appendChatMessage('system', '', `🎀 دخلت غرفة لعبة Meriem (${code})!`);
    } catch (err) {
      showToast(`⚠️ ${err.message || 'تعذر الدخول للغرفة'}`);
    } finally {
      if (triggerBtn) triggerBtn.disabled = false;
    }
  }

  document.getElementById('join-room-form').addEventListener('submit', (e) => {
    e.preventDefault();
    joinWithCode(joinCodeInput.value, document.getElementById('btn-join-room'));
  });

  document.getElementById('btn-accept-invite').addEventListener('click', () => {
    joinWithCode(state.pendingInviteCode, document.getElementById('btn-accept-invite'));
  });

  document.getElementById('btn-cancel-invite').addEventListener('click', () => {
    state.pendingInviteCode = null;
    inviteArrivalBanner.classList.add('hidden');
    entryInviteActions.classList.add('hidden');
    entryDefaultActions.classList.remove('hidden');
  });

  document.getElementById('btn-demo-mode').addEventListener('click', () => {
    ensurePlayerName();
    enterRoomScreen();
    transport.startDemoMode();
  });

  btnBackHub.addEventListener('click', () => {
    sfx.pop();
    switchView('hub', true);
  });

  document.querySelectorAll('[data-back-hub]').forEach((b) => {
    b.addEventListener('click', () => {
      sfx.pop();
      switchView('hub', true);
    });
  });

  document.getElementById('btn-open-invite').addEventListener('click', openInviteDialog);
  document.getElementById('btn-open-help').addEventListener('click', () => {
    sfx.pop();
    helpDialog.showModal();
  });
  document.getElementById('btn-leave-room').addEventListener('click', leaveRoom);

  document.getElementById('btn-copy-code-inline').addEventListener('click', () => {
    copyText(transport.code || '', '📋 تم نسخ كود الغرفة!');
  });
  document.getElementById('btn-copy-link-inline').addEventListener('click', () => {
    copyText(getInviteLink(), '🔗 تم نسخ رابط دعوة «لعبة Meriem»! أرسله لها الآن');
  });
  document.getElementById('btn-whatsapp-inline').addEventListener('click', shareWhatsApp);
  document.getElementById('btn-dialog-copy-link').addEventListener('click', () => {
    copyText(getInviteLink(), '🔗 تم نسخ رابط الدعوة!');
  });
  document.getElementById('btn-dialog-whatsapp').addEventListener('click', shareWhatsApp);

  document.querySelectorAll('[data-launch-game]').forEach((card) => {
    card.addEventListener('click', () => {
      if (!state.partner.present && transport.mode !== 'demo') {
        showToast('💡 يمكنك التصفح الآن، وأرسل الرابط لشريكك لتلعبا معاً!');
      }
      sfx.pop();
      switchView(card.dataset.launchGame, true);
    });
  });

  document.querySelectorAll('[data-react]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const emoji = btn.dataset.react;
      sfx.react();
      spawnFloatingEmoji(emoji, 4);
      transport.send({ type: 'react', emoji });
      if (transport.mode === 'demo' && Math.random() < 0.55) {
        setTimeout(() => spawnFloatingEmoji(emoji, 3), 550);
      }
    });
  });

  document.getElementById('btn-send-nudge').addEventListener('click', () => {
    triggerNudge(false);
    transport.send({ type: 'nudge' });
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendChatMessage(chatInput.value);
    chatInput.value = '';
  });

  chatInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      chatForm.requestSubmit();
    }
  });

  document.querySelectorAll('[data-quick-msg]').forEach((chip) => {
    chip.addEventListener('click', () => {
      sendChatMessage(chip.dataset.quickMsg);
    });
  });

  mobileChatToggle.addEventListener('click', () => {
    sfx.pop();
    chatPanel.classList.toggle('is-mobile-open');
    if (chatPanel.classList.contains('is-mobile-open')) {
      state.unreadMobileChat = 0;
      updateMobileUnread();
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }
  });

  document.getElementById('btn-close-mobile-chat').addEventListener('click', () => {
    chatPanel.classList.remove('is-mobile-open');
  });
}

// ==================== Boot ====================
async function init() {
  setupNativeDialogs();
  loadSavedProfile();
  renderPickers();
  updateSoundIcons();
  bindEvents();

  const params = new URLSearchParams(location.search);
  const inviteCode = cleanRoomCode(params.get('room'));
  if (inviteCode.length >= 4) {
    state.pendingInviteCode = inviteCode;
    inviteArrivalCode.textContent = inviteCode;
    inviteArrivalBanner.classList.remove('hidden');
    entryDefaultActions.classList.add('hidden');
    entryInviteActions.classList.remove('hidden');
  }

  const hasRelay = await transport.detectRelay();
  transportHint.textContent = hasRelay
    ? '⚡ متصل بمحرك الغرف المباشر (WebSocket) — جاهز للعب والصوت على هواتف 4G!'
    : '🌐 وضع أونلاين بدون سيرفر (WebRTC P2P) — يعمل مباشرة عبر رابط الغرفة!';
}

init();
