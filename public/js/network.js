// ============================================================================
// سحابة لاثنين ☁️✨ — Unified Network Layer (4G Mobile + Auto-Reconnect Ready)
// Supports:
//  1) WebSocket Relay (/ws when served by server.js -> 100% 4G/5G NAT-proof!)
//     with automatic rejoin after returning from WhatsApp or brief 4G drops
//  2) PeerJS WebRTC P2P (zero-backend static hosting: Netlify/GitHub Pages/Vercel)
//  3) BroadcastChannel fallback for local same-browser 2-tab testing
//  4) Solo Demo Mode with Mishmish 🐱
// ============================================================================

const PEER_PREFIX = 'sahaba-duo-room-v1-';

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function cleanRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

export class RoomTransport {
  constructor() {
    this.mode = 'none'; // 'ws' | 'peerjs' | 'demo'
    this.role = null;   // 'host' | 'guest'
    this.code = null;
    this.connected = false;
    this.hasRelayServer = false;
    this.intentionalClose = false;

    this.ws = null;
    this.wsPingTimer = null;
    this.wsReconnectTimer = null;
    this.peer = null;
    this.conn = null;
    this.bc = null;

    this.handlers = {
      status: () => {},
      peerConnected: () => {},
      peerDisconnected: () => {},
      message: () => {},
      error: () => {},
    };

    // Reconnect immediately when returning from WhatsApp / background tab on mobile phones
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.mode === 'ws' && this.code && !this.intentionalClose) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
          this._scheduleWsRejoin(150);
        }
      }
    });

    window.addEventListener('online', () => {
      if (this.mode === 'ws' && this.code && !this.intentionalClose) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
          this._scheduleWsRejoin(200);
        }
      }
    });
  }

  on(event, fn) {
    this.handlers[event] = fn;
  }

  async detectRelay() {
    if (location.protocol === 'file:') {
      this.hasRelayServer = false;
      return false;
    }
    try {
      const controller = new AbortController();
      // Generous 5s timeout for 4G mobile networks & Render wake-up
      const t = setTimeout(() => controller.abort(), 5000);
      const res = await fetch('/api/health', { cache: 'no-store', signal: controller.signal });
      clearTimeout(t);
      if (res.ok) {
        const json = await res.json();
        this.hasRelayServer = Boolean(json && json.relay);
        return this.hasRelayServer;
      }
    } catch {
      // Static host (Netlify / GitHub Pages / Vercel) -> use PeerJS P2P
    }
    this.hasRelayServer = false;
    return false;
  }

  async createRoom(code = generateRoomCode()) {
    this.disconnect();
    this.intentionalClose = false;
    this.code = cleanRoomCode(code);
    this.role = 'host';

    if (this.hasRelayServer) {
      return this._connectWS('create', this.code);
    }
    return this._hostPeerJS(this.code);
  }

  async joinRoom(code) {
    this.disconnect();
    this.intentionalClose = false;
    this.code = cleanRoomCode(code);
    this.role = 'guest';

    if (this.hasRelayServer) {
      return this._connectWS('join', this.code);
    }
    return this._joinPeerJS(this.code);
  }

  startDemoMode() {
    this.disconnect();
    this.intentionalClose = false;
    this.mode = 'demo';
    this.role = 'host';
    this.code = 'MISHMISH';
    this.connected = true;
    this.handlers.status('demo', 'تجربة مع مشمش 🐱');
    this.handlers.peerConnected({ mode: 'demo' });
  }

  send(data) {
    if (this.mode === 'demo') return;
    if (this.mode === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      // Never queue stale live audio frames if 4G temporarily stalls
      if (data && data.type === 'voice_pcm' && this.ws.bufferedAmount > 48 * 1024) return;
      this.ws.send(JSON.stringify({ _sys: 'relay', data }));
      return;
    }
    if (this.mode === 'peerjs') {
      if (this.conn && this.conn.open) {
        this.conn.send(data);
        return;
      }
      if (this.bc) {
        this.bc.postMessage({ fromRole: this.role, kind: 'data', data });
      }
    }
  }

  disconnect() {
    this.intentionalClose = true;
    this.connected = false;
    this._clearWsTimers();

    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ _sys: 'leave' }));
        }
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    if (this.conn) {
      try { this.conn.close(); } catch {}
      this.conn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    if (this.bc) {
      try { this.bc.close(); } catch {}
      this.bc = null;
    }
    this.mode = 'none';
  }

  // -------------------- Mode 1: WebSocket Relay (4G Resilient) --------------------
  _clearWsTimers() {
    if (this.wsPingTimer) {
      clearInterval(this.wsPingTimer);
      this.wsPingTimer = null;
    }
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
  }

  _scheduleWsRejoin(delayMs = 1500) {
    if (this.intentionalClose || this.mode !== 'ws' || !this.code) return;
    if (this.wsReconnectTimer) clearTimeout(this.wsReconnectTimer);
    this.handlers.status('waiting', 'إعادة الاتصال... 🔄');
    this.wsReconnectTimer = setTimeout(() => {
      if (this.intentionalClose || this.mode !== 'ws' || !this.code) return;
      this._connectWS('rejoin', this.code).catch(() => {
        this._scheduleWsRejoin(2500);
      });
    }, delayMs);
  }

  _connectWS(action, code) {
    return new Promise((resolve, reject) => {
      this._clearWsTimers();
      this.mode = 'ws';
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      let settled = false;

      ws.addEventListener('open', () => {
        const payload = action === 'rejoin'
          ? { _sys: 'rejoin', code, role: this.role }
          : { _sys: action, code };
        ws.send(JSON.stringify(payload));

        // Keep 4G carrier proxies & Render awake with lightweight ping every 18s
        this.wsPingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ _sys: 'ping' }));
          }
        }, 18000);
      });

      ws.addEventListener('message', (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }

        if (msg._sys === 'pong') return;

        if (msg._sys === 'created') {
          settled = true;
          this.handlers.status('waiting', 'بانتظار الشريك... ☁️');
          resolve({ code: msg.code, mode: 'ws' });
          return;
        }
        if (msg._sys === 'joined') {
          settled = true;
          if (msg.hostOnline) {
            this.connected = true;
            this.handlers.status('online', 'متصل أونلاين 🟢');
            resolve({ code: msg.code, mode: 'ws' });
            this.handlers.peerConnected({ mode: 'ws' });
          } else {
            this.handlers.status('waiting', 'بانتظار عودة صاحب الغرفة... ☁️');
            resolve({ code: msg.code, mode: 'ws' });
          }
          return;
        }
        if (msg._sys === 'rejoined') {
          settled = true;
          if (msg.peerOnline) {
            this.connected = true;
            this.handlers.status('online', 'متصل أونلاين 🟢');
            this.handlers.peerConnected({ mode: 'ws' });
          } else {
            this.handlers.status('waiting', 'بانتظار الشريك... ☁️');
          }
          resolve({ code: msg.code, mode: 'ws' });
          return;
        }
        if (msg._sys === 'peer_joined') {
          this.connected = true;
          this.handlers.status('online', 'متصل أونلاين 🟢');
          this.handlers.peerConnected({ mode: 'ws' });
          return;
        }
        if (msg._sys === 'peer_reconnecting') {
          this.handlers.status('waiting', 'شريكك يعيد الاتصال... 🔄');
          return;
        }
        if (msg._sys === 'peer_left') {
          this.connected = false;
          this.handlers.status('waiting', 'غادر الشريك ☁️');
          this.handlers.peerDisconnected();
          return;
        }
        if (msg._sys === 'error') {
          const map = {
            room_not_found: 'لم يتم العثور على غرفة بهذا الكود! تأكد من الكود وحاول مجدداً.',
            room_full: 'هذه الغرفة ممتلئة بالفعل (تتسع لاثنين فقط).',
            room_taken: 'هذا الكود مستخدم حالياً، جرب إنشاء غرفة من جديد.',
            invalid_code: 'الكود غير صالح.',
          };
          const errText = map[msg.reason] || 'تعذر الاتصال بالغرفة.';
          if (!settled) {
            settled = true;
            reject(new Error(errText));
          } else {
            this.handlers.error(errText);
          }
          return;
        }
        if (msg._sys === 'relay' && msg.data) {
          this.handlers.message(msg.data);
        }
      });

      ws.addEventListener('close', () => {
        if (this.wsPingTimer) {
          clearInterval(this.wsPingTimer);
          this.wsPingTimer = null;
        }
        if (!settled) {
          settled = true;
          reject(new Error('انقطع الاتصال بالسيرفر، حاول مرة أخرى.'));
        } else if (!this.intentionalClose && this.mode === 'ws') {
          // Auto-rejoin gracefully after 4G hiccup or returning from WhatsApp!
          this._scheduleWsRejoin(1400);
        }
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          reject(new Error('تعذر الاتصال بسيرفر الغرفة.'));
        }
      });
    });
  }

  // -------------------- Mode 2: PeerJS WebRTC P2P --------------------
  _setupLocalBroadcast(code, isHost) {
    if (typeof BroadcastChannel === 'undefined') return;
    const bc = new BroadcastChannel(`sahaba-local-${code}`);
    this.bc = bc;
    bc.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || msg.fromRole === this.role) return;
      if (msg.kind === 'hello' && isHost && !this.connected) {
        this.connected = true;
        bc.postMessage({ fromRole: this.role, kind: 'welcome' });
        this.handlers.status('online', 'متصل محلياً 🟢');
        this.handlers.peerConnected({ mode: 'local' });
      } else if (msg.kind === 'welcome' && !isHost && !this.connected) {
        this.connected = true;
        this.handlers.status('online', 'متصل محلياً 🟢');
        this.handlers.peerConnected({ mode: 'local' });
      } else if (msg.kind === 'data') {
        this.handlers.message(msg.data);
      }
    };
    if (!isHost) {
      bc.postMessage({ fromRole: this.role, kind: 'hello' });
    }
  }

  _waitForPeerLib() {
    return new Promise((resolve) => {
      if (window.Peer) return resolve(true);
      let tries = 0;
      const timer = setInterval(() => {
        tries += 1;
        if (window.Peer) {
          clearInterval(timer);
          resolve(true);
        } else if (tries > 25) {
          clearInterval(timer);
          resolve(false);
        }
      }, 150);
    });
  }

  async _hostPeerJS(code) {
    this.mode = 'peerjs';
    this._setupLocalBroadcast(code, true);

    const hasPeer = await this._waitForPeerLib();
    if (!hasPeer) {
      this.handlers.status('waiting', 'وضع محلي (أوفلاين) ☁️');
      return { code, mode: 'local' };
    }

    return new Promise((resolve, reject) => {
      const peerId = `${PEER_PREFIX}${code}`;
      const peer = new window.Peer(peerId, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      this.peer = peer;
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.handlers.status('waiting', 'بانتظار الشريك... ☁️');
          resolve({ code, mode: 'peerjs' });
        }
      }, 6500);

      peer.on('open', () => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          this.handlers.status('waiting', 'بانتظار الشريك أونلاين... ☁️');
          resolve({ code, mode: 'peerjs' });
        }
      });

      peer.on('connection', (conn) => {
        if (this.conn && this.conn.open) {
          conn.close();
          return;
        }
        this._bindPeerConn(conn);
      });

      peer.on('error', (err) => {
        clearTimeout(timeout);
        if (!settled) {
          settled = true;
          if (err && err.type === 'unavailable-id') {
            reject(new Error('هذا الكود مستخدم حالياً، اضغط إنشاء مرة أخرى لكود جديد.'));
          } else {
            this.handlers.status('waiting', 'بانتظار الشريك... ☁️');
            resolve({ code, mode: 'peerjs' });
          }
        }
      });
    });
  }

  async _joinPeerJS(code) {
    this.mode = 'peerjs';
    this._setupLocalBroadcast(code, false);

    const hasPeer = await this._waitForPeerLib();
    if (!hasPeer) {
      await new Promise((r) => setTimeout(r, 400));
      if (this.connected) return { code, mode: 'local' };
      throw new Error('تعذر تحميل محرك الاتصال الأونلاين، تحقق من الإنترنت وحاول مجدداً.');
    }

    return new Promise((resolve, reject) => {
      const peer = new window.Peer(undefined, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      this.peer = peer;
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          if (this.connected) {
            settled = true;
            resolve({ code, mode: 'local' });
          } else {
            settled = true;
            reject(new Error('انتهت مهلة الاتصال! تأكد أن منشئ الغرفة فاتح الصفحة وأن الكود صحيح.'));
          }
        }
      }, 12000);

      peer.on('open', () => {
        const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
        this._bindPeerConn(conn, () => {
          clearTimeout(timeout);
          if (!settled) {
            settled = true;
            resolve({ code, mode: 'peerjs' });
          }
        });
      });

      peer.on('error', (err) => {
        clearTimeout(timeout);
        if (!settled) {
          if (this.connected) {
            settled = true;
            resolve({ code, mode: 'local' });
          } else {
            settled = true;
            const msg = err && err.type === 'peer-unavailable'
              ? 'لم يتم العثور على الغرفة! تأكد من الكود وأن صاحب الغرفة متواجد فيها.'
              : 'تعذر الاتصال بالغرفة حالياً، حاول مرة أخرى.';
            reject(new Error(msg));
          }
        }
      });
    });
  }

  _bindPeerConn(conn, onOpenCb) {
    this.conn = conn;
    conn.on('open', () => {
      this.connected = true;
      this.handlers.status('online', 'متصل أونلاين 🟢');
      if (onOpenCb) onOpenCb();
      this.handlers.peerConnected({ mode: 'peerjs' });
    });
    conn.on('data', (data) => {
      this.handlers.message(data);
    });
    conn.on('close', () => {
      this.connected = false;
      this.handlers.status('waiting', 'غادر الشريك ☁️');
      this.handlers.peerDisconnected();
    });
    conn.on('error', () => {
      this.handlers.error('حدث خلل مؤقت في الاتصال.');
    });
  }
}
