/**
 * Backend-Interface, das jedes LLM-Backend erfüllen muss.
 *
 * chat(messages, tools) -> Promise<{ content: string, toolCalls: ToolCall[] }>
 *
 * messages: Array von { role: 'system'|'user'|'assistant'|'tool', content: string,
 *   toolCalls?: ToolCall[], toolCallId?: string, name?: string }
 * tools: Array von { name, description, input_schema } (JSON-Schema-Form, siehe agent/tools.js)
 * ToolCall: { id: string, name: string, input: object }
 *
 * Liefert das Backend toolCalls zurück, ruft harness.js die Tools auf und hängt
 * die Ergebnisse als role:'tool'-Nachrichten an, bevor erneut chat() aufgerufen wird.
 * Liefert es keine toolCalls, ist content die finale Antwort und die Schleife endet.
 */

class BackendError extends Error {}

module.exports = { BackendError };
