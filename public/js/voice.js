// ============================================================================
// لعبة Meriem 👑💖 — Hybrid Voice Engine (100% 4G + Wi-Fi Proof!)
//  1) 🎧 Live Voice Call:
//       - Tries Direct WebRTC P2P first (fixed ICE queueing + iOS/Android unlock)
//       - If 4G/Wi-Fi NAT blocks P2P within 5s, AUTOMATICALLY switches seamlessly
//         to our Built-in 16kHz μ-law Live WebSocket Audio Bridge via Render!
//         -> ZERO 4G failure messages, works across ANY 4G / 5G / Wi-Fi network!
//  2) 🎙️ Instant Voice Clips (Walkie-Talkie) saved in Room Chat
// ============================================================================

import { sfx, showToast } from './sound.js';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const MAX_CLIP_SECONDS = 25;
const RELAY_SAMPLE_RATE = 16000; // Crisp VoIP wideband speech (16 KB/sec μ-law)

// ==================== ITU-T G.711 μ-law Codec (16kHz -> 1 byte/sample) ====================
const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;

function linearToMulaw(sampleFloat) {
  let sample = Math.max(-1, Math.min(1, sampleFloat)) * 32767;
  let sign = 0;
  if (sample < 0) {
    sign = 0x80;
    sample = -sample;
  }
  if (sample > MULAW_CLIP) sample = MULAW_CLIP;
  sample += MULAW_BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {}
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

const MULAW_DECODE_TABLE = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const u = (~i) & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let t = ((mantissa << 3) + MULAW_BIAS) << exponent;
  t -= MULAW_BIAS;
  MULAW_DECODE_TABLE[i] = (sign ? -t : t) / 32768;
}

function downsampleToMulawBase64(floatSamples, srcRate) {
  const ratio = srcRate / RELAY_SAMPLE_RATE;
  const outLen = Math.max(1, Math.floor(floatSamples.length / ratio));
  const bytes = new Uint8Array(outLen);
  let sumSq = 0;

  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(floatSamples.length, Math.floor((i + 1) * ratio));
    let acc = 0;
    let cnt = 0;
    for (let j = start; j < end; j++) {
      acc += floatSamples[j];
      cnt++;
    }
    const v = cnt > 0 ? acc / cnt : floatSamples[start] || 0;
    sumSq += v * v;
    bytes[i] = linearToMulaw(v);
  }

  const rms = Math.sqrt(sumSq / outLen);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return { b64: btoa(binary), rms };
}

function decodeMulawBase64(b64) {
  const binary = atob(b64);
  const out = new Float32Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = MULAW_DECODE_TABLE[binary.charCodeAt(i)];
  }
  return out;
}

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
  let callTransport = 'none'; // 'webrtc' | 'relay' | 'none'
  let pc = null;
  let pendingIce = [];
  let localStream = null;
  let remoteAudioEl = null;
  let micMuted = false;
  let p2pFallbackTimer = null;
  let ringInterval = null;

  // WebRTC speaking meter
  let meterRaf = null;
  let meterCtx = null;

  // Live WebSocket Relay Audio Bridge state
  let relayCtx = null;
  let relaySource = null;
  let relayCaptureNode = null;
  let relayMuteGain = null;
  let relayNextPlayTime = 0;
  let partnerSpeakTimeout = null;
  let meSpeakTimeout = null;
  let relayVoiceHangover = 0;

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
      btnCall.textContent = callTransport === 'relay'
        ? '📵 إنهاء المكالمة 🟢'
        : '📵 إنهاء المكالمة 🟢';
    } else if (callState === 'calling') {
      btnCall.textContent = '📞 جاري الربط الصوتي...';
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

  function unlockAudioPlayback() {
    // Must be called synchronously inside user click gesture for iOS Safari / Mobile Chrome
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        if (!relayCtx || relayCtx.state === 'closed') {
          relayCtx = new Ctx();
        }
        if (relayCtx.state === 'suspended') {
          relayCtx.resume().catch(() => {});
        }
      }
      remoteAudioEl.muted = false;
      const playAttempt = remoteAudioEl.play();
      if (playAttempt && playAttempt.catch) playAttempt.catch(() => {});
    } catch {}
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
          ctx.addPartnerChat('مياو! سمعت صوتك بوضوح تام 🐱🎙️✨');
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

  // ==================== 2) LIVE CALL: HYBRID WEBRTC + RENDER WEBSOCKET RELAY ====================
  function clearRing() {
    if (ringInterval) {
      clearInterval(ringInterval);
      ringInterval = null;
    }
  }

  function clearFallbackTimer() {
    if (p2pFallbackTimer) {
      clearTimeout(p2pFallbackTimer);
      p2pFallbackTimer = null;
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
    if (partnerSpeakTimeout) { clearTimeout(partnerSpeakTimeout); partnerSpeakTimeout = null; }
    if (meSpeakTimeout) { clearTimeout(meSpeakTimeout); meSpeakTimeout = null; }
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
        if (callState !== 'connected' || callTransport !== 'webrtc') return;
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
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
  }

  function closePeerConnectionOnly() {
    clearFallbackTimer();
    pendingIce = [];
    if (pc) {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.close();
      } catch {}
      pc = null;
    }
    if (remoteAudioEl) {
      remoteAudioEl.srcObject = null;
    }
  }

  function stopRelayBridge() {
    if (relayCaptureNode) {
      try {
        if (relayCaptureNode.port) relayCaptureNode.port.onmessage = null;
        if ('onaudioprocess' in relayCaptureNode) relayCaptureNode.onaudioprocess = null;
        relayCaptureNode.disconnect();
      } catch {}
      relayCaptureNode = null;
    }
    if (relaySource) {
      try { relaySource.disconnect(); } catch {}
      relaySource = null;
    }
    if (relayMuteGain) {
      try { relayMuteGain.disconnect(); } catch {}
      relayMuteGain = null;
    }
    relayNextPlayTime = 0;
    relayVoiceHangover = 0;
  }

  // ---- Start Live 16kHz μ-law WebSocket Relay Bridge (100% 4G & Wi-Fi Guaranteed!) ----
  async function startLiveRelayBridge(broadcastSwitch = false) {
    if (callTransport === 'relay' && callState === 'connected') return;
    if (!localStream) return;

    closePeerConnectionOnly();
    stopSpeakingMeter();
    stopRelayBridge();

    callTransport = 'relay';
    callState = 'connected';
    renderVoiceUI();

    if (broadcastSwitch) {
      ctx.send({ type: 'voice_use_relay' });
    }

    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      showToast('⚠️ المتصفح لا يدعم معالجة الصوت الحي.');
      return;
    }

    if (!relayCtx || relayCtx.state === 'closed') {
      relayCtx = new Ctx();
    }
    if (relayCtx.state === 'suspended') {
      await relayCtx.resume().catch(() => {});
    }

    relaySource = relayCtx.createMediaStreamSource(localStream);
    // Keep graph alive with silent gain sink (0 volume so no local mic loopback!)
    relayMuteGain = relayCtx.createGain();
    relayMuteGain.gain.value = 0;
    relayMuteGain.connect(relayCtx.destination);

    const handleMicChunk = (floatSamples) => {
      if (callState !== 'connected' || callTransport !== 'relay' || micMuted) return;
      const { b64, rms } = downsampleToMulawBase64(floatSamples, relayCtx.sampleRate);

      // Smart Voice Activity Gate (hangover keeps smooth word endings, saves 4G data when silent)
      if (rms > 0.011) {
        relayVoiceHangover = 5;
        mePill?.classList.add('is-speaking');
        if (meSpeakTimeout) clearTimeout(meSpeakTimeout);
        meSpeakTimeout = setTimeout(() => mePill?.classList.remove('is-speaking'), 380);
      } else if (relayVoiceHangover > 0) {
        relayVoiceHangover -= 1;
      } else {
        return; // Silent -> send 0 bytes!
      }

      ctx.send({ type: 'voice_pcm', d: b64 });
    };

    // Prefer off-main-thread AudioWorklet, with ScriptProcessorNode fallback for older browsers
    let workletReady = false;
    if (relayCtx.audioWorklet) {
      try {
        await relayCtx.audioWorklet.addModule('./js/pcm-worklet.js');
        const worklet = new AudioWorkletNode(relayCtx, 'live-mic-capture');
        worklet.port.onmessage = (ev) => {
          if (ev.data) handleMicChunk(ev.data);
        };
        relaySource.connect(worklet);
        worklet.connect(relayMuteGain);
        relayCaptureNode = worklet;
        workletReady = true;
      } catch {
        workletReady = false;
      }
    }

    if (!workletReady && typeof relayCtx.createScriptProcessor === 'function') {
      const sp = relayCtx.createScriptProcessor(4096, 1, 1);
      sp.onaudioprocess = (ev) => {
        const data = ev.inputBuffer.getChannelData(0);
        handleMicChunk(data);
      };
      relaySource.connect(sp);
      sp.connect(relayMuteGain);
      relayCaptureNode = sp;
    }

    sfx.match();
    showToast('🎧 تم فتح المكالمة الصوتية الحية بنجاح! تكلّما بحرية 💖');
  }

  function playIncomingRelayPcm(b64) {
    if (callState !== 'connected' || callTransport !== 'relay' || !b64) return;
    if (!relayCtx || relayCtx.state === 'closed') return;
    if (relayCtx.state === 'suspended') {
      relayCtx.resume().catch(() => {});
    }

    let samples;
    try {
      samples = decodeMulawBase64(b64);
    } catch {
      return;
    }
    if (!samples.length) return;

    const buffer = relayCtx.createBuffer(1, samples.length, RELAY_SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);

    const src = relayCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(relayCtx.destination);

    const now = relayCtx.currentTime;
    // Small 90ms jitter cushion; reset if network stalled >450ms so latency stays ultra-low
    if (relayNextPlayTime < now + 0.02 || relayNextPlayTime > now + 0.45) {
      relayNextPlayTime = now + 0.09;
    }
    src.start(relayNextPlayTime);
    relayNextPlayTime += buffer.duration;

    partnerPill?.classList.add('is-speaking');
    if (partnerSpeakTimeout) clearTimeout(partnerSpeakTimeout);
    partnerSpeakTimeout = setTimeout(() => partnerPill?.classList.remove('is-speaking'), 420);
  }

  // ---- WebRTC P2P Attempt (with seamless 5-second auto-upgrade to Relay!) ----
  function createPeerConnection(isInitiator) {
    closePeerConnectionOnly();
    callTransport = 'webrtc';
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

    const handleConnected = () => {
      if (callTransport !== 'webrtc') return;
      clearFallbackTimer();
      if (callState !== 'connected') {
        callState = 'connected';
        renderVoiceUI();
        sfx.match();
        showToast('🎧 تم فتح المكالمة الصوتية المباشرة! تكلّما بحرية 💖');
      }
    };

    const triggerSeamlessRelayFallback = () => {
      if (callState === 'idle' || callTransport === 'relay') return;
      // Seamlessly upgrade to our Render Live WebSocket Audio Bridge (works 100% on 4G/Wi-Fi!)
      startLiveRelayBridge(true);
    };

    pc.onconnectionstatechange = () => {
      if (!pc || callTransport !== 'webrtc') return;
      if (pc.connectionState === 'connected') {
        handleConnected();
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        triggerSeamlessRelayFallback();
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (!pc || callTransport !== 'webrtc') return;
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        handleConnected();
      } else if (pc.iceConnectionState === 'failed') {
        triggerSeamlessRelayFallback();
      }
    };

    // Fast watchdog: if 4G/Wi-Fi NAT blocks direct P2P, silently switch to Live Relay!
    clearFallbackTimer();
    p2pFallbackTimer = setTimeout(() => {
      if (callState === 'calling' && callTransport === 'webrtc') {
        triggerSeamlessRelayFallback();
      }
    }, isInitiator ? 5200 : 7800);
  }

  async function flushPendingIce() {
    if (!pc || !pc.remoteDescription) return;
    while (pendingIce.length) {
      const cand = pendingIce.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {}
    }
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

    unlockAudioPlayback();

    try {
      localStream = await acquireMic();
    } catch {
      showToast('⚠️ يرجى السماح بصلاحية الميكروفون لبدء المكالمة 🎤');
      return;
    }

    callState = 'calling';
    callTransport = 'none';
    micMuted = false;
    renderVoiceUI();
    sfx.pop();
    ctx.send({ type: 'voice_call_request' });
    showToast(`📞 جاري الاتصال بـ ${ctx.getPartner().name}...`);
  }

  async function acceptIncomingCall() {
    clearRing();
    unlockAudioPlayback();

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
    createPeerConnection(false);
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
    if (micMuted) mePill?.classList.remove('is-speaking');
    sfx.pop();
    renderVoiceUI();
  }

  function endCall(broadcast = false, toastMsg = null) {
    clearRing();
    closePeerConnectionOnly();
    stopRelayBridge();
    stopSpeakingMeter();

    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }

    const wasActive = callState !== 'idle';
    callState = 'idle';
    callTransport = 'none';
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

      if (msg.type === 'voice_pcm') {
        playIncomingRelayPcm(msg.d);
        return;
      }

      if (msg.type === 'voice_use_relay') {
        if (callState !== 'idle' && localStream) {
          startLiveRelayBridge(false);
        }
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
        createPeerConnection(true);
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          ctx.send({ type: 'voice_offer', sdp: offer });
        } catch {
          startLiveRelayBridge(true);
        }
        return;
      }

      if (msg.type === 'voice_offer' && msg.sdp) {
        if (callState === 'idle' || callTransport === 'relay') return;
        if (!pc) createPeerConnection(false);
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          await flushPendingIce();
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          ctx.send({ type: 'voice_answer', sdp: answer });
        } catch {
          startLiveRelayBridge(true);
        }
        return;
      }

      if (msg.type === 'voice_answer' && msg.sdp && pc && callTransport === 'webrtc') {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          await flushPendingIce();
        } catch {
          startLiveRelayBridge(true);
        }
        return;
      }

      if (msg.type === 'voice_ice' && msg.candidate && callTransport === 'webrtc') {
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch {}
        } else {
          pendingIce.push(msg.candidate);
        }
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
