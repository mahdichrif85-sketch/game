// ============================================================================
// لعبة Meriem 👑💖 — Hybrid Voice Engine
//  1) 🎙️ 4G-Guaranteed Walkie-Talkie / Voice Clips (via WebSocket relay)
//  2) 🎧 Live Bidirectional WebRTC Voice Call (with speaking-ring analyzer)
// ============================================================================

import { sfx, showToast } from './sound.js';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const MAX_CLIP_SECONDS = 25;

function pickAudioMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function base64ToBlobUrl(base64, mimeType) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/webm' });
  return URL.createObjectURL(blob);
}

export function createVoiceController(ctx) {
  // Walkie-Talkie state
  let recorder = null;
  let recStream = null;
  let recChunks = [];
  let recStartTs = 0;
  let recTimerId = null;
  let recCancelled = false;
  let autoPlayClips = true;

  // Live Call state
  let callState = 'idle'; // 'idle' | 'calling' | 'ringing' | 'connected'
  let pc = null;
  let localStream = null;
  let remoteAudioEl = null;
  let micMuted = false;
  let iceWatchdog = null;
  let ringInterval = null;
  let meterRaf = null;
  let meterCtx = null;

  // DOM refs
  const btnCall = document.getElementById('btn-voice-call');
  const btnMute = document.getElementById('btn-voice-mute');
  const btnWalkie = document.getElementById('btn-voice-walkie');
  const btnAutoPlay = document.getElementById('btn-voice-autoplay');

  const recBar = document.getElementById('voice-rec-bar');
  const recTimerEl = document.getElementById('voice-rec-timer');
  const btnRecSend = document.getElementById('btn-voice-rec-send');
  const btnRecCancel = document.getElementById('btn-voice-rec-cancel');

  const incomingBanner = document.getElementById('voice-incoming-banner');
  const incomingText = document.getElementById('voice-incoming-text');
  const btnAcceptCall = document.getElementById('btn-voice-accept');
  const btnDeclineCall = document.getElementById('btn-voice-decline');

  const speakingBanner = document.getElementById('voice-speaking-banner');
  const mePill = document.querySelector('.me-pill');
  const partnerPill = document.getElementById('hud-partner-pill');

  // Create hidden audio element for live call remote voice
  remoteAudioEl = document.createElement('audio');
  remoteAudioEl.autoplay = true;
  remoteAudioEl.playsInline = true;
  remoteAudioEl.className = 'hidden';
  document.body.appendChild(remoteAudioEl);

  // ==================== UI Sync ====================
  function renderVoiceUI() {
    const inCall = callState === 'connected' || callState === 'calling';
    btnCall.classList.toggle('is-live', callState === 'connected');
    btnCall.classList.toggle('is-calling', callState === 'calling');

    if (callState === 'connected') {
      btnCall.textContent = '📵 إنهاء المكالمة';
    } else if (callState === 'calling') {
      btnCall.textContent = '📞 جاري الاتصال...';
    } else {
      btnCall.textContent = '🎧 مكالمة صوتية';
    }

    btnMute.classList.toggle('hidden', !inCall);
    btnMute.textContent = micMuted ? '🔇 المايك مكتوم' : '🎤 المايك مفتوح';
    btnMute.classList.toggle('is-muted', micMuted);

    btnAutoPlay.textContent = autoPlayClips ? '🔊 تشغيل تلقائي' : '🔈 تشغيل يدوي';
    btnAutoPlay.classList.toggle('is-active', autoPlayClips);

    incomingBanner.classList.toggle('hidden', callState !== 'ringing');
  }

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  // ==================== 1) 4G WALKIE-TALKIE / VOICE CLIPS ====================
  async function startWalkieRecord() {
    if (recorder && recorder.state === 'recording') {
      stopWalkieRecord(true);
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('⚠️ المتصفح لا يدعم التسجيل الصوتي (تأكد من فتح الموقع عبر HTTPS)');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      showToast('⚠️ التسجيل الصوتي غير مدعوم على هذا المتصفح.');
      return;
    }

    try {
      recStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      showToast('⚠️ يرجى السماح بصلاحية الميكروفون للتحدث 🎙️');
      return;
    }

    const mime = pickAudioMime();
    const options = mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 };
    try {
      recorder = new MediaRecorder(recStream, options);
    } catch {
      recorder = new MediaRecorder(recStream);
    }

    recChunks = [];
    recCancelled = false;
    recStartTs = Date.now();

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recChunks.push(ev.data);
    };

    recorder.onstop = async () => {
      cleanupRecStream();
      const durationSec = Math.max(1, Math.round((Date.now() - recStartTs) / 1000));
      if (recCancelled || recChunks.length === 0) return;

      const finalMime = recorder.mimeType || mime || 'audio/webm';
      const blob = new Blob(recChunks, { type: finalMime });
      if (blob.size > 700 * 1024) {
        showToast('⚠️ الرسالة الصوتية كبيرة جداً، جرّب تسجيل رسالة أقصر (حتى 25 ثانية).');
        return;
      }

      const localUrl = URL.createObjectURL(blob);
      ctx.addVoiceChat('me', `${ctx.getMe().avatar} ${ctx.getMe().name}`, localUrl, durationSec);
      sfx.pop();

      if (ctx.isDemo()) {
        setTimeout(() => {
          sfx.react();
          ctx.addPartnerChat('مياو! سمعت صوتك بوضوح تام 🐱🎙️✨ (في الغرفة الأونلاين سيصل صوتك مباشرة لشريكك على 4G!)');
        }, 700);
        return;
      }

      try {
        const data = await blobToBase64(blob);
        ctx.send({
          type: 'voice_clip',
          mime: finalMime,
          duration: durationSec,
          data,
        });
      } catch {
        showToast('⚠️ تعذر إرسال الرسالة الصوتية.');
      }
    };

    recorder.start(250);
    sfx.pop();
    recBar.classList.remove('hidden');
    btnWalkie.classList.add('is-recording');
    btnWalkie.textContent = '⏹️ إرسال الصوت';
    recTimerEl.textContent = '0:00';

    recTimerId = setInterval(() => {
      const elapsed = Math.floor((Date.now() - recStartTs) / 1000);
      recTimerEl.textContent = formatSec(elapsed);
      if (elapsed >= MAX_CLIP_SECONDS) {
        stopWalkieRecord(true);
      }
    }, 300);
  }

  function stopWalkieRecord(shouldSend) {
    recCancelled = !shouldSend;
    if (recTimerId) {
      clearInterval(recTimerId);
      recTimerId = null;
    }
    recBar.classList.add('hidden');
    btnWalkie.classList.remove('is-recording');
    btnWalkie.textContent = '🎙️ رسالة صوتية';

    if (recorder && recorder.state === 'recording') {
      try { recorder.stop(); } catch {}
    } else {
      cleanupRecStream();
    }
  }

  function cleanupRecStream() {
    if (recStream) {
      recStream.getTracks().forEach((t) => t.stop());
      recStream = null;
    }
  }

  function handleIncomingClip(msg) {
    if (!msg.data) return;
    let url;
    try {
      url = base64ToBlobUrl(msg.data, msg.mime);
    } catch {
      return;
    }

    const partner = ctx.getPartner();
    const audioEl = ctx.addVoiceChat('partner', `${partner.avatar} ${partner.name}`, url, msg.duration || 1);

    if (autoPlayClips && audioEl) {
      speakingBanner.textContent = `🔊 ${partner.avatar} ${partner.name} يتكلم الآن... 🎙️`;
      speakingBanner.classList.remove('hidden');
      partnerPill?.classList.add('is-speaking');

      const clearSpeaking = () => {
        speakingBanner.classList.add('hidden');
        partnerPill?.classList.remove('is-speaking');
      };
      audioEl.addEventListener('ended', clearSpeaking, { once: true });
      audioEl.addEventListener('pause', clearSpeaking, { once: true });
      audioEl.play().catch(() => {
        clearSpeaking();
        showToast(`🎙️ رسالة صوتية جديدة من ${partner.name} — اضغط تشغيل في الدردشة!`);
      });
    } else {
      sfx.chat();
      showToast(`🎙️ وصلتك رسالة صوتية من ${partner.avatar} ${partner.name}!`);
    }
  }

  // ==================== 2) LIVE WEBRTC VOICE CALL ====================
  function clearRing() {
    if (ringInterval) {
      clearInterval(ringInterval);
      ringInterval = null;
    }
  }

  function stopSpeakingMeter() {
    if (meterRaf) {
      cancelAnimationFrame(meterRaf);
      meterRaf = null;
    }
    if (meterCtx) {
      meterCtx.close().catch(() => {});
      meterCtx = null;
    }
    mePill?.classList.remove('is-speaking');
    partnerPill?.classList.remove('is-speaking');
  }

  function startSpeakingMeter(localS, remoteS) {
    stopSpeakingMeter();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      meterCtx = new Ctx();
      const makeAnalyser = (stream) => {
        if (!stream || !stream.getAudioTracks().length) return null;
        const src = meterCtx.createMediaStreamSource(stream);
        const an = meterCtx.createAnalyser();
        an.fftSize = 256;
        src.connect(an);
        return { an, buf: new Uint8Array(an.frequencyBinCount) };
      };
      const loc = makeAnalyser(localS);
      const rem = makeAnalyser(remoteS);

      const levelOf = (item) => {
        if (!item) return 0;
        item.an.getByteFrequencyData(item.buf);
        let sum = 0;
        for (let i = 0; i < item.buf.length; i++) sum += item.buf[i];
        return sum / item.buf.length;
      };

      const loop = () => {
        if (callState !== 'connected') return;
        const locSpeaking = !micMuted && levelOf(loc) > 18;
        const remSpeaking = levelOf(rem) > 18;
        mePill?.classList.toggle('is-speaking', locSpeaking);
        partnerPill?.classList.toggle('is-speaking', remSpeaking);
        meterRaf = requestAnimationFrame(loop);
      };
      meterRaf = requestAnimationFrame(loop);
    } catch {}
  }

  async function acquireMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('المتصفح لا يدعم المكالمات الصوتية (يتطلب HTTPS).');
    }
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  }

  function createPeerConnection() {
    if (pc) {
      try { pc.close(); } catch {}
    }
    pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        ctx.send({ type: 'voice_ice', candidate: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (remoteStream) {
        remoteAudioEl.srcObject = remoteStream;
        remoteAudioEl.play().catch(() => {});
        startSpeakingMeter(localStream, remoteStream);
      }
    };

    pc.onconnectionstatechange = () => {
      if (!pc) return;
      if (pc.connectionState === 'connected') {
        if (iceWatchdog) { clearTimeout(iceWatchdog); iceWatchdog = null; }
        callState = 'connected';
        renderVoiceUI();
        sfx.match();
        showToast('🎧 تم فتح المكالمة الصوتية المباشرة! تكلّما بحرية 💖');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        endCall(false, '⚠️ تعذّر استمرار المكالمة الحية على شبكة 4G — استخدم زر «🎙️ رسالة صوتية» المضمون 100%!');
      }
    };

    // 14-second watchdog in case strict carrier 4G NAT silently drops ICE
    if (iceWatchdog) clearTimeout(iceWatchdog);
    iceWatchdog = setTimeout(() => {
      if (callState === 'calling' && (!pc || pc.connectionState !== 'connected')) {
        endCall(true, '⚠️ شبكة 4G لم تسمح بالمكالمة الحية المباشرة — استخدم «🎙️ رسالة صوتية» فهي مضمونة 100% على 4G!');
      }
    }, 14000);
  }

  async function startLiveCall() {
    if (callState !== 'idle') {
      endCall(true, '📵 تم إنهاء المكالمة الصوتية.');
      return;
    }

    if (ctx.isDemo()) {
      showToast('🎧 المكالمة الحية تعمل عند دخول شريك حقيقي أونلاين — يمكنك تجربة «🎙️ رسالة صوتية» الآن مع مشمش!');
      return;
    }

    if (!ctx.isPartnerPresent()) {
      showToast('⏳ انتظر دخول شريكك للغرفة أولاً لبدء المكالمة الصوتية!');
      return;
    }

    try {
      localStream = await acquireMic();
    } catch {
      showToast('⚠️ يرجى السماح بصلاحية الميكروفون لبدء المكالمة 🎤');
      return;
    }

    callState = 'calling';
    micMuted = false;
    renderVoiceUI();
    sfx.pop();
    ctx.send({ type: 'voice_call_request' });
    showToast(`📞 جاري الاتصال بـ ${ctx.getPartner().name}...`);
  }

  async function acceptIncomingCall() {
    clearRing();
    try {
      localStream = await acquireMic();
    } catch {
      showToast('⚠️ يرجى السماح بصلاحية الميكروفون لقبول المكالمة 🎤');
      declineIncomingCall();
      return;
    }

    callState = 'calling';
    micMuted = false;
    renderVoiceUI();
    createPeerConnection();
    ctx.send({ type: 'voice_call_accept' });
  }

  function declineIncomingCall() {
    clearRing();
    callState = 'idle';
    renderVoiceUI();
    ctx.send({ type: 'voice_call_end', reason: 'declined' });
    showToast('تم رفض المكالمة الصوتية.');
  }

  function toggleMute() {
    if (!localStream) return;
    micMuted = !micMuted;
    localStream.getAudioTracks().forEach((t) => { t.enabled = !micMuted; });
    sfx.pop();
    renderVoiceUI();
  }

  function endCall(broadcast = false, toastMsg = null) {
    clearRing();
    if (iceWatchdog) { clearTimeout(iceWatchdog); iceWatchdog = null; }
    stopSpeakingMeter();

    if (pc) {
      try { pc.close(); } catch {}
      pc = null;
    }
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    if (remoteAudioEl) {
      remoteAudioEl.srcObject = null;
    }

    const wasActive = callState !== 'idle';
    callState = 'idle';
    micMuted = false;
    renderVoiceUI();

    if (broadcast && wasActive) {
      ctx.send({ type: 'voice_call_end' });
    }
    if (toastMsg) showToast(toastMsg);
  }

  // ==================== Bind Buttons ====================
  btnWalkie.addEventListener('click', startWalkieRecord);
  btnRecSend.addEventListener('click', () => stopWalkieRecord(true));
  btnRecCancel.addEventListener('click', () => stopWalkieRecord(false));
  btnAutoPlay.addEventListener('click', () => {
    autoPlayClips = !autoPlayClips;
    sfx.pop();
    renderVoiceUI();
    showToast(autoPlayClips ? '🔊 التشغيل التلقائي للرسائل الصوتية مفعّل' : '🔈 التشغيل اليدوي للرسائل الصوتية');
  });

  btnCall.addEventListener('click', startLiveCall);
  btnMute.addEventListener('click', toggleMute);
  btnAcceptCall.addEventListener('click', acceptIncomingCall);
  btnDeclineCall.addEventListener('click', declineIncomingCall);

  renderVoiceUI();

  // ==================== Public API ====================
  return {
    reset() {
      stopWalkieRecord(false);
      endCall(false);
      speakingBanner.classList.add('hidden');
    },
    async onMessage(msg) {
      if (msg.type === 'voice_clip') {
        handleIncomingClip(msg);
        return;
      }

      if (msg.type === 'voice_call_request') {
        if (callState !== 'idle') return;
        callState = 'ringing';
        incomingText.textContent = `🎧 ${ctx.getPartner().avatar} ${ctx.getPartner().name} يدعوك لمكالمة صوتية مباشرة!`;
        renderVoiceUI();
        sfx.nudge();
        clearRing();
        ringInterval = setInterval(() => {
          if (callState === 'ringing') sfx.nudge();
          else clearRing();
        }, 2800);
        return;
      }

      if (msg.type === 'voice_call_accept') {
        if (callState !== 'calling') return;
        createPeerConnection();
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          ctx.send({ type: 'voice_offer', sdp: offer });
        } catch {
          endCall(true, '⚠️ تعذّر إنشاء المكالمة الصوتية.');
        }
        return;
      }

      if (msg.type === 'voice_offer' && msg.sdp) {
        if (!pc) createPeerConnection();
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          ctx.send({ type: 'voice_answer', sdp: answer });
        } catch {
          endCall(true, '⚠️ تعذّر الرد على المكالمة.');
        }
        return;
      }

      if (msg.type === 'voice_answer' && msg.sdp && pc) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        } catch {}
        return;
      }

      if (msg.type === 'voice_ice' && msg.candidate && pc) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {}
        return;
      }

      if (msg.type === 'voice_call_end') {
        const text = msg.reason === 'declined'
          ? `${ctx.getPartner().name} مشغول حالياً — جرّب إرسال رسالة صوتية 🎙️`
          : `📵 أنهى ${ctx.getPartner().name} المكالمة الصوتية.`;
        endCall(false, text);
      }
    },
  };
}
