const { BackendError } = require('./base');

const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.1';

function toOllamaTools(tools) {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.input_schema,
    },
  }));
}

function toOllamaMessages(messages) {
  return messages.map((message) => {
    if (message.role === 'tool') {
      return { role: 'tool', content: message.content, tool_name: message.name };
    }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return {
        role: 'assistant',
        content: message.content || '',
        tool_calls: message.toolCalls.map((toolCall) => ({
          function: { name: toolCall.name, arguments: toolCall.input },
        })),
      };
    }
    return { role: message.role, content: message.content };
  });
}

async function chat(messages, tools) {
  let response;
  try {
    response = await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages: toOllamaMessages(messages),
        tools: toOllamaTools(tools),
        stream: false,
      }),
    });
  } catch (error) {
    throw new BackendError(`Ollama nicht erreichbar unter ${OLLAMA_HOST}: ${error.message}`);
  }

  if (!response.ok) {
    const body = await response.text();
    throw new BackendError(`Ollama-Fehler (${response.status}): ${body}`);
  }

  const data = await response.json();
  const message = data.message || {};
  const rawToolCalls = message.tool_calls || [];

  return {
    content: message.content || '',
    toolCalls: rawToolCalls.map((toolCall, index) => ({
      id: `${toolCall.function?.name || 'tool'}_${index}`,
      name: toolCall.function?.name,
      input: toolCall.function?.arguments || {},
    })),
  };
}

module.exports = { chat };
