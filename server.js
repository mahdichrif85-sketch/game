import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 3000);
const GRACE_MS = 3 * 60 * 1000; // Keep room alive 3 minutes when switching to WhatsApp on 4G phones

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ok: true, relay: true, rooms: rooms.size }));
    return;
  }

  let relPath = decodeURIComponent(url.pathname);
  if (relPath === '/') relPath = '/index.html';

  const safePath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    const target = !err && stat.isFile() ? fullPath : path.join(PUBLIC_DIR, 'index.html');
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': (ext === '.html' || ext === '.js' || ext === '.css') ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(target).pipe(res);
  });
});

// Rooms map: code -> { host: ws|null, guest: ws|null, createdAt, expireTimer }
const rooms = new Map();

function sanitizeCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

function isOpen(ws) {
  return Boolean(ws && ws.readyState === 1);
}

function sendJson(ws, payload) {
  if (isOpen(ws)) {
    ws.send(JSON.stringify(payload));
  }
}

function clearExpireTimer(room) {
  if (room && room.expireTimer) {
    clearTimeout(room.expireTimer);
    room.expireTimer = null;
  }
}

function scheduleExpireIfEmpty(code) {
  const room = rooms.get(code);
  if (!room) return;
  if (isOpen(room.host) || isOpen(room.guest)) {
    clearExpireTimer(room);
    return;
  }
  clearExpireTimer(room);
  room.expireTimer = setTimeout(() => {
    const latest = rooms.get(code);
    if (latest && !isOpen(latest.host) && !isOpen(latest.guest)) {
      rooms.delete(code);
    }
  }, GRACE_MS);
}

function detachSocket(ws, explicitLeave = false) {
  const code = ws._roomCode;
  const role = ws._role;
  ws._roomCode = null;
  ws._role = null;
  if (!code) return;

  const room = rooms.get(code);
  if (!room) return;

  if (role === 'host' && room.host === ws) {
    room.host = null;
    if (explicitLeave) {
      if (isOpen(room.guest)) {
        sendJson(room.guest, { _sys: 'peer_left' });
        room.guest._roomCode = null;
      }
      clearExpireTimer(room);
      rooms.delete(code);
      return;
    }
    // Transient mobile/4G drop: keep room alive during grace window
    if (isOpen(room.guest)) {
      sendJson(room.guest, { _sys: 'peer_reconnecting' });
    }
    scheduleExpireIfEmpty(code);
  } else if (role === 'guest' && room.guest === ws) {
    room.guest = null;
    if (isOpen(room.host)) {
      sendJson(room.host, explicitLeave ? { _sys: 'peer_left' } : { _sys: 'peer_reconnecting' });
    }
    scheduleExpireIfEmpty(code);
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 * 1024 });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    if (msg._sys === 'ping') {
      ws.isAlive = true;
      sendJson(ws, { _sys: 'pong' });
      return;
    }

    if (msg._sys === 'create') {
      detachSocket(ws, true);
      const code = sanitizeCode(msg.code);
      if (!code || code.length < 4) {
        sendJson(ws, { _sys: 'error', reason: 'invalid_code' });
        return;
      }
      const existing = rooms.get(code);
      if (existing && (isOpen(existing.host) || isOpen(existing.guest))) {
        sendJson(ws, { _sys: 'error', reason: 'room_taken' });
        return;
      }
      if (existing) clearExpireTimer(existing);
      rooms.set(code, { host: ws, guest: null, createdAt: Date.now(), expireTimer: null });
      ws._roomCode = code;
      ws._role = 'host';
      sendJson(ws, { _sys: 'created', code });
      return;
    }

    if (msg._sys === 'join') {
      detachSocket(ws, true);
      const code = sanitizeCode(msg.code);
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { _sys: 'error', reason: 'room_not_found' });
        return;
      }
      if (isOpen(room.guest)) {
        sendJson(ws, { _sys: 'error', reason: 'room_full' });
        return;
      }
      clearExpireTimer(room);
      room.guest = ws;
      ws._roomCode = code;
      ws._role = 'guest';
      sendJson(ws, { _sys: 'joined', code, hostOnline: isOpen(room.host) });
      if (isOpen(room.host)) {
        sendJson(room.host, { _sys: 'peer_joined', code });
      }
      return;
    }

    if (msg._sys === 'rejoin') {
      const code = sanitizeCode(msg.code);
      const role = msg.role === 'guest' ? 'guest' : 'host';
      let room = rooms.get(code);
      if (!room) {
        if (role === 'host' && code.length >= 4) {
          room = { host: null, guest: null, createdAt: Date.now(), expireTimer: null };
          rooms.set(code, room);
        } else {
          sendJson(ws, { _sys: 'error', reason: 'room_not_found' });
          return;
        }
      }
      clearExpireTimer(room);
      if (role === 'host') {
        if (isOpen(room.host) && room.host !== ws) {
          try { room.host.close(); } catch {}
        }
        room.host = ws;
      } else {
        if (isOpen(room.guest) && room.guest !== ws) {
          try { room.guest.close(); } catch {}
        }
        room.guest = ws;
      }
      ws._roomCode = code;
      ws._role = role;
      const peer = role === 'host' ? room.guest : room.host;
      sendJson(ws, { _sys: 'rejoined', code, peerOnline: isOpen(peer) });
      if (isOpen(peer)) {
        sendJson(peer, { _sys: 'peer_joined', code });
      }
      return;
    }

    if (msg._sys === 'leave') {
      detachSocket(ws, true);
      return;
    }

    if (msg._sys === 'relay') {
      const code = ws._roomCode;
      if (!code) return;
      const room = rooms.get(code);
      if (!room) return;
      const target = room.host === ws ? room.guest : room.host;
      if (isOpen(target)) {
        sendJson(target, { _sys: 'relay', data: msg.data });
      }
    }
  });

  ws.on('close', () => detachSocket(ws, false));
  ws.on('error', () => detachSocket(ws, false));
});

// Keepalive ping every 25 seconds
const interval = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      detachSocket(ws, false);
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

wss.on('close', () => clearInterval(interval));

server.listen(PORT, '0.0.0.0', () => {
  console.log(`👑  لعبة Meriem تعمل على: http://localhost:${PORT}`);
});
