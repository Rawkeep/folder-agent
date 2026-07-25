const Anthropic = require('@anthropic-ai/sdk');
const { BackendError } = require('./base');

const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-opus-5';
const MAX_TOKENS = 16000;

// Bei einer Sicherheits-Ablehnung lässt die API die Anfrage serverseitig auf einem
// Ausweichmodell laufen, statt uns die Ablehnung zurückzugeben.
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

let client = null;
let fallbacksSupported = true;

function getClient() {
  if (!client) {
    // Ohne Argumente: das SDK löst die Zugangsdaten selbst auf
    // (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN oder ein `ant auth login`-Profil).
    client = new Anthropic();
  }
  return client;
}

function toAnthropicTools(tools) {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.input_schema,
  }));
}

function splitSystemPrompt(messages) {
  const systemMessages = messages.filter((message) => message.role === 'system');
  return {
    system: systemMessages.map((message) => message.content).join('\n\n'),
    rest: messages.filter((message) => message.role !== 'system'),
  };
}

function toAnthropicMessages(messages) {
  const result = [];
  for (const message of messages) {
    if (message.role === 'tool') {
      result.push({
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: message.toolCallId, content: message.content },
        ],
      });
      continue;
    }
    if (message.role === 'assistant') {
      // Bevorzugt die unveränderten Antwort-Blöcke: Thinking-Blöcke tragen Signaturen,
      // die beim Neuaufbau verloren gehen. Liefert der Harness sie nicht mit, wird die
      // Nachricht aus Text + Tool-Calls rekonstruiert (funktioniert, aber ohne Thinking).
      if (message.raw) {
        result.push({ role: 'assistant', content: message.raw });
        continue;
      }
      const blocks = [];
      if (message.content) blocks.push({ type: 'text', text: message.content });
      for (const toolCall of message.toolCalls || []) {
        blocks.push({ type: 'tool_use', id: toolCall.id, name: toolCall.name, input: toolCall.input });
      }
      result.push({ role: 'assistant', content: blocks });
      continue;
    }
    result.push({ role: message.role, content: message.content });
  }
  return result;
}

function isUnsupportedFallbackError(error) {
  const message = String(error && error.message).toLowerCase();
  return message.includes('fallback') || message.includes(FALLBACK_BETA);
}

async function chat(messages, tools) {
  const anthropic = getClient();
  const { system, rest } = splitSystemPrompt(messages);

  const request = {
    model: ANTHROPIC_MODEL,
    max_tokens: MAX_TOKENS,
    system,
    messages: toAnthropicMessages(rest),
    tools: toAnthropicTools(tools),
  };

  let response;
  try {
    response = fallbacksSupported
      ? await anthropic.beta.messages.create({
          ...request,
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
        })
      : await anthropic.messages.create(request);
  } catch (error) {
    // Akzeptiert die API die Fallback-Option nicht, ohne sie weiterarbeiten.
    if (fallbacksSupported && isUnsupportedFallbackError(error)) {
      fallbacksSupported = false;
      return chat(messages, tools);
    }
    throw new BackendError(`Anthropic-API-Fehler: ${error.message}`);
  }

  if (response.stop_reason === 'refusal') {
    throw new BackendError(
      'Die Anfrage wurde aus Sicherheitsgründen abgelehnt. Formuliere den Auftrag anders.'
    );
  }

  const textBlocks = response.content.filter((block) => block.type === 'text');
  const toolUseBlocks = response.content.filter((block) => block.type === 'tool_use');

  return {
    content: textBlocks.map((block) => block.text).join('\n'),
    toolCalls: toolUseBlocks.map((block) => ({
      id: block.id,
      name: block.name,
      input: block.input,
    })),
    raw: response.content,
  };
}

module.exports = { chat };
