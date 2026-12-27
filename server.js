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

// ==================== Live YouTube Browse / Search / Related Proxy (Zero API Key) ====================
const ytCache = new Map();
const YT_CACHE_TTL_MS = 5 * 60 * 1000;
const YT_CLIENT_CTX = { clientName: 'WEB', clientVersion: '2.20250101.00.00', hl: 'ar', gl: 'DZ' };
const YT_HEADERS = {
  'Content-Type': 'application/json',
  'Accept-Language': 'ar,en;q=0.8',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

function ytCacheGet(key) {
  const hit = ytCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.exp) {
    ytCache.delete(key);
    return null;
  }
  return hit.val;
}

function ytCacheSet(key, val) {
  if (ytCache.size > 140) {
    const firstKey = ytCache.keys().next().value;
    if (firstKey) ytCache.delete(firstKey);
  }
  ytCache.set(key, { val, exp: Date.now() + YT_CACHE_TTL_MS });
}

function extractVideoFromLockup(lm) {
  if (!lm || !lm.contentId || lm.contentId.length !== 11) return null;
  if (lm.contentType && lm.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return null;
  const title = lm.metadata?.lockupMetadataViewModel?.title?.content || '';
  if (!title) return null;
  const rows = lm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
  const channel = rows[0]?.metadataParts?.[0]?.text?.content || '';
  const views = rows[1]?.metadataParts?.[0]?.text?.content || '';
  let dur = '';
  const overlays = lm.contentImage?.thumbnailViewModel?.overlays || [];
  for (const ov of overlays) {
    const badges = ov?.thumbnailBottomOverlayViewModel?.badges || [];
    for (const b of badges) {
      if (b?.thumbnailBadgeViewModel?.text) {
        dur = b.thumbnailBadgeViewModel.text;
        break;
      }
    }
    if (dur) break;
  }
  return {
    id: lm.contentId,
    title: title.slice(0, 110),
    channel: channel.slice(0, 50),
    dur: dur || 'فيديو',
    views: views.slice(0, 32),
    thumb: `https://i.ytimg.com/vi/${lm.contentId}/mqdefault.jpg`,
  };
}

function extractVideoFromRenderer(v) {
  if (!v || !v.videoId || v.videoId.length !== 11) return null;
  const title = v.title?.simpleText || (v.title?.runs || []).map((x) => x.text).join('') || '';
  if (!title) return null;
  const channel = v.ownerText?.runs?.[0]?.text
    || v.longBylineText?.runs?.[0]?.text
    || v.shortBylineText?.runs?.[0]?.text
    || '';
  const isLive = Boolean(v.badges?.some((b) => b?.metadataBadgeRenderer?.style === 'BADGE_STYLE_TYPE_LIVE_NOW'));
  const dur = v.lengthText?.simpleText || (isLive ? 'مباشر 🔴' : '');
  const views = v.shortViewCountText?.simpleText || v.viewCountText?.simpleText || '';
  return {
    id: v.videoId,
    title: title.slice(0, 110),
    channel: channel.slice(0, 50),
    dur: dur || 'فيديو',
    views: views.slice(0, 32),
    thumb: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
  };
}

async function fetchYouTubeSearch(query) {
  const cleanQ = String(query || '').trim().slice(0, 100);
  if (!cleanQ) return [];
  const cacheKey = `s:${cleanQ.toLowerCase()}`;
  const cached = ytCacheGet(cacheKey);
  if (cached) return cached;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6500);
  try {
    const resp = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: YT_HEADERS,
      signal: ctrl.signal,
      body: JSON.stringify({ context: { client: YT_CLIENT_CTX }, query: cleanQ }),
    });
    if (!resp.ok) return [];
    const json = await resp.json();
    const sections = json?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const seen = new Set();
    const out = [];
    for (const sec of sections) {
      for (const it of sec?.itemSectionRenderer?.contents || []) {
        const parsed = it?.videoRenderer
          ? extractVideoFromRenderer(it.videoRenderer)
          : it?.lockupViewModel
            ? extractVideoFromLockup(it.lockupViewModel)
            : null;
        if (parsed && !seen.has(parsed.id)) {
          seen.add(parsed.id);
          out.push(parsed);
          if (out.length >= 18) break;
        }
      }
      if (out.length >= 18) break;
    }
    if (out.length > 0) ytCacheSet(cacheKey, out);
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchYouTubeRelated(videoId) {
  const cleanId = String(videoId || '').trim().slice(0, 11);
  if (!/^[A-Za-z0-9_-]{11}$/.test(cleanId)) return [];
  const cacheKey = `r:${cleanId}`;
  const cached = ytCacheGet(cacheKey);
  if (cached) return cached;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6500);
  try {
    const resp = await fetch('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      headers: YT_HEADERS,
      signal: ctrl.signal,
      body: JSON.stringify({ context: { client: YT_CLIENT_CTX }, videoId: cleanId }),
    });
    if (!resp.ok) return [];
    const json = await resp.json();
    const results = json?.contents?.twoColumnWatchNextResults?.secondaryResults?.secondaryResults?.results || [];
    const seen = new Set([cleanId]);
    const out = [];
    for (const item of results) {
      const parsed = item?.lockupViewModel
        ? extractVideoFromLockup(item.lockupViewModel)
        : item?.compactVideoRenderer
          ? extractVideoFromRenderer(item.compactVideoRenderer)
          : null;
      if (parsed && !seen.has(parsed.id)) {
        seen.add(parsed.id);
        out.push(parsed);
        if (out.length >= 16) break;
      }
    }
    if (out.length > 0) ytCacheSet(cacheKey, out);
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchYouTubeSuggest(query) {
  const cleanQ = String(query || '').trim().slice(0, 60);
  if (cleanQ.length < 2) return [];
  const cacheKey = `g:${cleanQ.toLowerCase()}`;
  const cached = ytCacheGet(cacheKey);
  if (cached) return cached;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const resp = await fetch(
      `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=ar&q=${encodeURIComponent(cleanQ)}`,
      { signal: ctrl.signal }
    );
    if (!resp.ok) return [];
    const json = await resp.json();
    const list = Array.isArray(json?.[1]) ? json[1].filter((x) => typeof x === 'string').slice(0, 7) : [];
    ytCacheSet(cacheKey, list);
    return list;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function sendApiJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/health') {
    sendApiJson(res, 200, { ok: true, relay: true, yt: true, rooms: rooms.size });
    return;
  }

  if (url.pathname === '/api/yt/search') {
    const q = url.searchParams.get('q') || '';
    const items = await fetchYouTubeSearch(q);
    sendApiJson(res, 200, { ok: true, query: q, items });
    return;
  }

  if (url.pathname === '/api/yt/related') {
    const v = url.searchParams.get('v') || '';
    const items = await fetchYouTubeRelated(v);
    sendApiJson(res, 200, { ok: true, videoId: v, items });
    return;
  }

  if (url.pathname === '/api/yt/suggest') {
    const q = url.searchParams.get('q') || '';
    const suggestions = await fetchYouTubeSuggest(q);
    sendApiJson(res, 200, { ok: true, query: q, suggestions });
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
