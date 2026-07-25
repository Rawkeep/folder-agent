const path = require('path');
const fs = require('fs');

// Pfad explizit setzen: der Server wird oft aus einem anderen Arbeitsverzeichnis
// gestartet, dotenv würde die .env dort sonst nicht finden.
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const { runTask } = require('./agent/harness');
const { getBackend, BackendError } = require('./agent/backends');
const { resolveToken, safeEqual, createAuthMiddleware, buildCookieHeader } = require('./agent/auth');

const PORT = Number(process.env.FOLDER_AGENT_PORT) || 5190;
const HOST = '127.0.0.1'; // bewusst nur Loopback — die App ist nie im LAN erreichbar
const DATA_DIR = path.resolve(__dirname, process.env.FOLDER_AGENT_DATA_DIR || './data');

// Ohne gesetztes Token wird eines generiert, damit die App nie ungeschützt läuft.
const { token: ACCESS_TOKEN, generated: TOKEN_GENERATED } = resolveToken();

// Login-Seite und ihr Stylesheet müssen ohne Token erreichbar sein.
const PUBLIC_PATHS = ['/login', '/login.html', '/style.css', '/api/login'];

fs.mkdirSync(DATA_DIR, { recursive: true });

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.post('/api/login', (req, res) => {
  const presented = (req.body && req.body.token) || '';
  if (!presented || !safeEqual(presented, ACCESS_TOKEN)) {
    res.status(401).json({ error: 'Token ungültig' });
    return;
  }
  res.setHeader('Set-Cookie', buildCookieHeader(ACCESS_TOKEN));
  res.json({ ok: true });
});

app.use(createAuthMiddleware(ACCESS_TOKEN, PUBLIC_PATHS));

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/status', (req, res) => {
  res.json({
    dataDir: DATA_DIR,
    backend: process.env.FOLDER_AGENT_BACKEND || 'ollama',
  });
});

app.post('/api/task', async (req, res) => {
  const prompt = (req.body && req.body.prompt || '').trim();
  if (!prompt) {
    res.status(400).json({ error: 'prompt fehlt' });
    return;
  }

  let backend;
  try {
    backend = getBackend();
  } catch (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  const sendEvent = (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    await runTask({
      prompt,
      dataDir: DATA_DIR,
      dataDirLabel: DATA_DIR,
      backend,
      onStep: sendEvent,
    });
  } catch (error) {
    const message = error instanceof BackendError ? error.message : `Unerwarteter Fehler: ${error.message}`;
    sendEvent({ type: 'error', message });
  } finally {
    res.end();
  }
});

app.listen(PORT, HOST, () => {
  console.log(`folder-agent läuft auf http://localhost:${PORT} (nur lokal erreichbar)`);
  console.log(`Datenordner: ${DATA_DIR}`);
  console.log(`Backend: ${process.env.FOLDER_AGENT_BACKEND || 'ollama'}`);
  if (TOKEN_GENERATED) {
    console.log('');
    console.log('  Kein FOLDER_AGENT_TOKEN gesetzt — dieses Token gilt für diesen Start:');
    console.log(`  ${ACCESS_TOKEN}`);
    console.log('  (dauerhaft: FOLDER_AGENT_TOKEN in .env eintragen)');
    console.log('');
  }
});
