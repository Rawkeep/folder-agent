const crypto = require('crypto');

const COOKIE_NAME = 'fa_token';

/**
 * Liefert das aktive Zugriffs-Token. Ist FOLDER_AGENT_TOKEN nicht gesetzt, wird
 * beim Start eines generiert — die App ist damit nie versehentlich ungeschützt.
 */
function resolveToken() {
  const configured = (process.env.FOLDER_AGENT_TOKEN || '').trim();
  if (configured) return { token: configured, generated: false };
  return { token: crypto.randomBytes(24).toString('base64url'), generated: true };
}

/** Vergleicht zwei Strings zeitkonstant (über SHA-256, damit Längen nichts verraten). */
function safeEqual(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function parseCookies(header) {
  const result = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    result[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return result;
}

function extractPresentedToken(req) {
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME];

  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice('Bearer '.length).trim();

  return null;
}

/**
 * Express-Middleware: lässt nur Anfragen mit gültigem Token durch.
 * Öffentlich bleiben nur die Login-Seite und ihre Assets (siehe PUBLIC_PATHS in server.js).
 */
function createAuthMiddleware(expectedToken, publicPaths) {
  const publicSet = new Set(publicPaths);
  return (req, res, next) => {
    if (publicSet.has(req.path)) {
      next();
      return;
    }

    const presented = extractPresentedToken(req);
    if (presented && safeEqual(presented, expectedToken)) {
      next();
      return;
    }

    if (req.path.startsWith('/api/')) {
      res.status(401).json({ error: 'Nicht angemeldet' });
      return;
    }
    res.redirect('/login');
  };
}

function buildCookieHeader(token) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${60 * 60 * 24 * 30}`;
}

module.exports = { resolveToken, safeEqual, createAuthMiddleware, buildCookieHeader, COOKIE_NAME };
