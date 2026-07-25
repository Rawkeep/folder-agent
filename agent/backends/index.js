const { BackendError } = require('./base');

const BACKENDS = {
  ollama: () => require('./ollama'),
  anthropic: () => require('./anthropic'),
};

function getBackend() {
  const name = process.env.FOLDER_AGENT_BACKEND || 'ollama';
  const loadBackend = BACKENDS[name];
  if (!loadBackend) {
    throw new BackendError(
      `Unbekanntes FOLDER_AGENT_BACKEND "${name}". Erlaubt: ${Object.keys(BACKENDS).join(', ')}`
    );
  }
  return { name, ...loadBackend() };
}

module.exports = { getBackend, BackendError };
