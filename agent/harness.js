const { TOOL_DEFINITIONS, executeTool } = require('./tools');

const MAX_ITERATIONS = 25;

function buildSystemPrompt(dataDirLabel, initialListing) {
  return [
    'Du bist ein Harness-Agent, der ausschließlich an einen lokalen Datenordner gebunden ist.',
    `Datenordner: ${dataDirLabel}`,
    'Du kannst Dateien lesen (auch PDF und Excel), Text-/Code-Dateien schreiben (z. B. .md/.txt/.json/.csv, ' +
      'aber auch .html/.css/.js/.py — so lassen sich einfache Webseiten oder kleine Tools als mehrere Dateien bauen), ' +
      'echte Excel-Dateien erzeugen und Dateien verschieben/umbenennen.',
    'Grenzen: niemals außerhalb dieses Ordners zugreifen (technisch unterbunden), niemals löschen, ' +
      'und du kannst keine Befehle/Skripte ausführen — du erzeugst nur Dateien, der Nutzer führt sie selbst aus.',
    'Bei größeren Aufträgen (z. B. eine kleine Webseite oder ein Tool aus mehreren Dateien) plane kurz, ' +
      'welche Dateien nötig sind, und lege sie nacheinander mit write_file an.',
    'Nutze die verfügbaren Tools, um dir bei Bedarf einen Überblick zu verschaffen, bevor du antwortest.',
    'Aktueller Inhalt des Datenordners (Top-Level):',
    initialListing,
  ].join('\n');
}

/**
 * Führt den Agentic Loop aus: Prompt -> Backend -> ggf. Tool-Calls -> Tools ausführen -> erneut Backend, ...
 * bis eine finale Antwort ohne weitere Tool-Calls kommt oder MAX_ITERATIONS erreicht ist.
 *
 * onStep(event) wird für jeden Zwischenschritt aufgerufen:
 *   { type: 'tool_call', name, input }
 *   { type: 'tool_result', name, result }
 *   { type: 'final', content }
 *   { type: 'error', message }
 */
async function runTask({ prompt, dataDir, dataDirLabel, backend, onStep }) {
  let initialListing;
  try {
    initialListing = await executeTool('list_dir', { path: '.' }, dataDir);
  } catch (error) {
    initialListing = `(Konnte Ordner nicht listen: ${error.message})`;
  }

  const messages = [
    { role: 'system', content: buildSystemPrompt(dataDirLabel, initialListing) },
    { role: 'user', content: prompt },
  ];

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
    let response;
    try {
      response = await backend.chat(messages, TOOL_DEFINITIONS);
    } catch (error) {
      onStep({ type: 'error', message: error.message });
      return;
    }

    if (!response.toolCalls || response.toolCalls.length === 0) {
      onStep({ type: 'final', content: response.content });
      return;
    }

    messages.push({ role: 'assistant', content: response.content, toolCalls: response.toolCalls });

    for (const toolCall of response.toolCalls) {
      onStep({ type: 'tool_call', name: toolCall.name, input: toolCall.input });
      const result = await executeTool(toolCall.name, toolCall.input, dataDir);
      onStep({ type: 'tool_result', name: toolCall.name, result });
      messages.push({ role: 'tool', name: toolCall.name, toolCallId: toolCall.id, content: result });
    }
  }

  onStep({
    type: 'final',
    content: `Maximale Anzahl an Arbeitsschritten (${MAX_ITERATIONS}) erreicht — Aufgabe möglicherweise unvollständig.`,
  });
}

module.exports = { runTask };
