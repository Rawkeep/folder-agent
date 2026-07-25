const logEl = document.getElementById('log');
const formEl = document.getElementById('task-form');
const promptEl = document.getElementById('prompt');
const submitBtn = document.getElementById('submit-btn');
const pillDir = document.getElementById('pill-dir');
const pillBackend = document.getElementById('pill-backend');

async function loadStatus() {
  try {
    const res = await fetch('/api/status');
    const data = await res.json();
    pillDir.textContent = `Ordner: ${data.dataDir}`;
    pillBackend.textContent = `Backend: ${data.backend}`;
  } catch {
    pillDir.textContent = 'Ordner: unbekannt';
    pillBackend.textContent = 'Backend: unbekannt';
  }
}

function clearEmptyState() {
  const empty = logEl.querySelector('.log-empty');
  if (empty) empty.remove();
}

function appendMessage(role, text) {
  clearEmptyState();
  const wrapper = document.createElement('div');
  wrapper.className = `msg msg-${role}`;
  const label = document.createElement('div');
  label.className = 'msg-label';
  label.textContent = role === 'user' ? 'Du' : role === 'error' ? 'Fehler' : 'Agent';
  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.textContent = text;
  wrapper.append(label, bubble);
  logEl.appendChild(wrapper);
  logEl.scrollTop = logEl.scrollHeight;
  return bubble;
}

function appendToolStep(name, input) {
  clearEmptyState();
  const details = document.createElement('details');
  details.className = 'tool-step';
  const summary = document.createElement('summary');
  summary.textContent = `→ ${name}(${JSON.stringify(input)})`;
  const pre = document.createElement('pre');
  pre.textContent = 'läuft …';
  details.append(summary, pre);
  logEl.appendChild(details);
  logEl.scrollTop = logEl.scrollHeight;
  return pre;
}

async function submitTask(prompt) {
  appendMessage('user', prompt);
  submitBtn.disabled = true;

  let pendingToolResult = null;

  try {
    const res = await fetch('/api/task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
    });

    if (!res.body) throw new Error('Streaming wird vom Browser nicht unterstützt.');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split('\n\n');
      buffer = parts.pop();

      for (const part of parts) {
        const line = part.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        const event = JSON.parse(line.slice('data: '.length));

        if (event.type === 'tool_call') {
          pendingToolResult = appendToolStep(event.name, event.input);
        } else if (event.type === 'tool_result') {
          if (pendingToolResult) pendingToolResult.textContent = event.result;
        } else if (event.type === 'final') {
          appendMessage('agent', event.content);
        } else if (event.type === 'error') {
          appendMessage('error', event.message);
        }
      }
    }
  } catch (error) {
    appendMessage('error', error.message);
  } finally {
    submitBtn.disabled = false;
  }
}

formEl.addEventListener('submit', (e) => {
  e.preventDefault();
  const prompt = promptEl.value.trim();
  if (!prompt) return;
  promptEl.value = '';
  promptEl.style.height = 'auto';
  submitTask(prompt);
});

promptEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    formEl.requestSubmit();
  }
});

promptEl.addEventListener('input', () => {
  promptEl.style.height = 'auto';
  promptEl.style.height = `${promptEl.scrollHeight}px`;
});

loadStatus();
