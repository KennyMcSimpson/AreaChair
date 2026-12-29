import crypto from 'node:crypto';
import http from 'node:http';
import { redactSecrets } from '../core/redact.mjs';
import { createStudioRouter } from './routes.mjs';

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB hard cap

export const STUDIO_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function prototypeSafeReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return undefined;
  }
  return value;
}

function applySecurityHeaders(res) {
  res.setHeader('Content-Security-Policy', STUDIO_CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
}

function sendErrorJson(res, statusCode, error, code, extraHeaders = {}) {
  const body = JSON.stringify({ error, code });
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body, 'utf8'));
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(body);
}

function isAllowedHost(rawHost, boundPort) {
  if (typeof rawHost !== 'string' || !rawHost.trim()) return false;
  const host = rawHost.trim().toLowerCase();
  return host === `127.0.0.1:${boundPort}` || host === `localhost:${boundPort}`;
}

function isAllowedOrigin(rawOrigin, boundPort) {
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) return false;
  const origin = rawOrigin.trim().toLowerCase();
  return origin === `http://127.0.0.1:${boundPort}` || origin === `http://localhost:${boundPort}`;
}

function timingSafeTokenMatch(expected, supplied) {
  if (typeof expected !== 'string' || typeof supplied !== 'string') return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function createSseHub() {
  const clients = new Set();
  let eventId = 0;

  const heartbeat = setInterval(() => {
    for (const res of clients) {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clients.delete(res);
      }
    }
  }, 20_000);
  if (typeof heartbeat.unref === 'function') {
    heartbeat.unref();
  }

  return {
    subscribe(req, res) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      eventId += 1;
      res.write(`id: ${eventId}\nevent: connected\ndata: ${JSON.stringify({ ok: true, ts: new Date().toISOString() })}\n\n`);
      clients.add(res);
      req.on('close', () => {
        clients.delete(res);
      });
    },
    broadcast(eventName, payload) {
      eventId += 1;
      const safeName = String(eventName || 'message').replace(/[^a-zA-Z0-9_.:-]/g, '_');
      const frame = `id: ${eventId}\nevent: ${safeName}\ndata: ${JSON.stringify(payload ?? {})}\n\n`;
      for (const res of clients) {
        try {
          res.write(frame);
        } catch {
          clients.delete(res);
        }
      }
    },
    closeAll() {
      clearInterval(heartbeat);
      for (const res of clients) {
        try {
          res.end();
        } catch {
          // Ignore already closed streams
        }
      }
      clients.clear();
    },
  };
}

function decodeJsonPayloadBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return '';
  // Handle UTF-16LE BOM (e.g. Windows PowerShell 5.1 ">" redirection)
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le').replace(/^\uFEFF/, '').trim();
  }
  // Handle UTF-16BE BOM
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le').replace(/^\uFEFF/, '').trim();
  }
  // Strip any leading UTF-8 BOM (e.g. PowerShell Out-File -Encoding utf8)
  return buf.toString('utf8').replace(/^\uFEFF/, '').trim();
}

function readBoundedJsonBody(req, maxBytes, { allowRawHostImportFallback = false } = {}) {
  const drainCap = maxBytes + 4 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const contentLengthHeader = req.headers['content-length'];
    let tooLarge = false;
    if (contentLengthHeader !== undefined) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > maxBytes) {
        if (declared > drainCap) {
          const err = new Error(`Payload exceeds ${maxBytes} byte limit.`);
          err.statusCode = 413;
          err.code = 'PAYLOAD_TOO_LARGE';
          reject(err);
          return;
        }
        tooLarge = true;
      }
    }

    const chunks = [];
    let total = 0;
    let settled = false;

    const fail413 = () => {
      if (settled) return;
      settled = true;
      const err = new Error(`Payload exceeds ${maxBytes} byte limit.`);
      err.statusCode = 413;
      err.code = 'PAYLOAD_TOO_LARGE';
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        if (total > drainCap) {
          fail413();
        }
        return;
      }
      if (!tooLarge) {
        chunks.push(chunk);
      }
    });

    req.on('end', () => {
      if (settled) return;
      if (tooLarge) {
        fail413();
        return;
      }
      settled = true;
      const raw = decodeJsonPayloadBuffer(Buffer.concat(chunks));
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw, prototypeSafeReviver));
      } catch {
        const fenceIdx = allowRawHostImportFallback ? raw.indexOf('```') : -1;
        const hasFenceAndBrace = fenceIdx !== -1 && raw.indexOf('{', fenceIdx + 3) !== -1;
        if (
          allowRawHostImportFallback
          && (raw.includes('<<<AREACHAIR_REVIEW_JSON_BEGIN>>>') || hasFenceAndBrace)
        ) {
          resolve({ rawText: raw });
          return;
        }
        const err = new Error('Malformed JSON request body.');
        err.statusCode = 400;
        err.code = 'INVALID_JSON';
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/**
 * Starts the hardened loopback-only (`127.0.0.1`) AreaChair Editorial Review Studio HTTP + SSE server.
 */
export async function createStudioServer({
  port = 43930,
  host = '127.0.0.1',
  defaultDemoCase = 'ml-iclr',
  rootDir = undefined,
} = {}) {
  const safeHost = String(host || '127.0.0.1').trim();
  if (safeHost !== '127.0.0.1') {
    const err = new Error(`AreaChair Studio strictly binds to 127.0.0.1 only (refused host "${safeHost}").`);
    err.code = 'NON_LOOPBACK_HOST_FORBIDDEN';
    throw err;
  }

  const token = crypto.randomBytes(24).toString('hex');
  const sseHub = createSseHub();
  let boundPort = Number(port);
  const router = createStudioRouter({
    defaultDemoCase,
    sseHub,
    rootDir,
    getBaseUrl: () => `http://${safeHost}:${boundPort}`,
  });

  const server = http.createServer(async (req, res) => {
    applySecurityHeaders(res);

    // 1. Strict Host header verification (DNS-rebinding defense)
    if (!isAllowedHost(req.headers.host, boundPort)) {
      sendErrorJson(res, 403, 'Forbidden: invalid Host header.', 'HOST_VALIDATION_FAILED', { Connection: 'close' });
      return;
    }

    const method = String(req.method || 'GET').toUpperCase();
    const isMutating = MUTATING_METHODS.has(method);

    // 2. Strict Origin validation whenever present
    if (req.headers.origin !== undefined && !isAllowedOrigin(req.headers.origin, boundPort)) {
      sendErrorJson(res, 403, 'Forbidden: cross-origin request rejected.', 'ORIGIN_VALIDATION_FAILED', { Connection: 'close' });
      return;
    }

    // 3. Strict Sec-Fetch-Site validation on mutating requests
    const secFetchSite = typeof req.headers['sec-fetch-site'] === 'string'
      ? req.headers['sec-fetch-site'].trim().toLowerCase()
      : null;
    if (isMutating && secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      sendErrorJson(res, 403, 'Forbidden: cross-site Sec-Fetch-Site rejected.', 'SEC_FETCH_SITE_REJECTED', { Connection: 'close' });
      return;
    }

    // 4. Reject unsupported HTTP methods cleanly
    if (method !== 'GET' && method !== 'POST' && method !== 'HEAD') {
      sendErrorJson(res, 405, `Method not allowed: ${method}`, 'METHOD_NOT_ALLOWED');
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);
    } catch {
      sendErrorJson(res, 400, 'Malformed request URL.', 'INVALID_URL');
      return;
    }

    // 5. Ephemeral per-session bearer token + Content-Type + 10 MiB body cap on POST
    let jsonBody = null;
    let authMode = 'none';
    let suppliedImportToken = null;
    if (isMutating) {
      const suppliedToken = req.headers['x-areachair-token'];
      const hasMasterAuth = timingSafeTokenMatch(token, suppliedToken);
      const importHeader = typeof req.headers['x-areachair-import-token'] === 'string'
        ? req.headers['x-areachair-import-token'].trim()
        : '';
      const hasScopedImportAuth = !hasMasterAuth
        && parsedUrl.pathname === '/api/host-import'
        && Boolean(importHeader)
        && typeof router.hasImportToken === 'function'
        && router.hasImportToken(importHeader);

      if (!hasMasterAuth && !hasScopedImportAuth) {
        sendErrorJson(res, 401, 'Unauthorized: missing or invalid X-AreaChair-Token header.', 'UNAUTHORIZED');
        return;
      }
      authMode = hasMasterAuth ? 'master' : 'scoped-import';
      suppliedImportToken = hasScopedImportAuth ? importHeader : null;

      const contentType = String(req.headers['content-type'] || '').trim().toLowerCase();
      if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
        sendErrorJson(res, 415, 'Unsupported Media Type: expected application/json.', 'UNSUPPORTED_MEDIA_TYPE');
        return;
      }

      try {
        jsonBody = await readBoundedJsonBody(req, MAX_BODY_BYTES, {
          allowRawHostImportFallback: parsedUrl.pathname === '/api/host-import',
        });
      } catch (err) {
        const status = err?.statusCode || 400;
        if (status === 413) {
          req.resume();
        }
        sendErrorJson(res, status, err?.message || 'Request body rejected.', err?.code || 'BAD_REQUEST', {
          Connection: status === 413 ? 'close' : 'keep-alive',
        });
        return;
      }
    }

    try {
      await router(req, res, {
        pathname: parsedUrl.pathname,
        searchParams: parsedUrl.searchParams,
        jsonBody,
        authMode,
        suppliedImportToken,
      });
    } catch (err) {
      if (!res.headersSent) {
        sendErrorJson(res, 500, redactSecrets(err?.message || 'Internal Studio server error.'), 'INTERNAL_ERROR');
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, safeHost, () => {
      server.removeListener('error', reject);
      const addr = server.address();
      boundPort = typeof addr === 'object' && addr ? addr.port : Number(port);
      resolve();
    });
  });

  const baseUrl = `http://${safeHost}:${boundPort}`;
  const url = `${baseUrl}/#token=${token}`;

  let closed = false;
  const close = () => {
    if (closed) return Promise.resolve();
    closed = true;
    sseHub.closeAll();
    return new Promise((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
      if (typeof server.closeIdleConnections === 'function') {
        server.closeIdleConnections();
      }
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    });
  };

  return {
    server,
    port: boundPort,
    host: safeHost,
    baseUrl,
    url,
    token,
    close,
  };
}
