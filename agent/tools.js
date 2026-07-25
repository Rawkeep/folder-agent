const fs = require('fs/promises');
const path = require('path');
const ExcelJS = require('exceljs');
const { readFileContent, isTextFile } = require('./readers');

class PathSafetyError extends Error {}

/**
 * Löst relativePath gegen dataDir auf und lehnt jeden Pfad ab, der den
 * Datenordner verlässt (Path-Traversal-Schutz, z. B. "../../etc/passwd").
 */
function resolveSafePath(dataDir, relativePath) {
  const resolvedDataDir = path.resolve(dataDir);
  const resolved = path.resolve(resolvedDataDir, relativePath || '.');
  const isInside = resolved === resolvedDataDir || resolved.startsWith(resolvedDataDir + path.sep);
  if (!isInside) {
    throw new PathSafetyError(`Pfad "${relativePath}" liegt außerhalb des Datenordners.`);
  }
  return resolved;
}

const TOOL_DEFINITIONS = [
  {
    name: 'list_dir',
    description: 'Listet Dateien und Unterordner in einem Verzeichnis relativ zum Datenordner auf.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relativer Pfad, "." für den Datenordner selbst' },
      },
    },
  },
  {
    name: 'read_file',
    description: 'Liest den Inhalt einer Datei relativ zum Datenordner.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relativer Pfad zur Datei' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description:
      'Erstellt oder überschreibt eine Text-Datei relativ zum Datenordner (z. B. .md, .txt, .csv, .json, aber auch ' +
      'Code wie .html/.css/.js/.py — damit lassen sich einfache Webseiten oder kleine Tools als Dateien anlegen, ' +
      'die der Nutzer selbst ausführt). Legt Zwischenordner bei Bedarf an.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relativer Zielpfad' },
        content: { type: 'string', description: 'Neuer Dateiinhalt (Text)' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'write_spreadsheet',
    description:
      'Erstellt eine echte Excel-Datei (.xlsx) mit einem oder mehreren Tabellenblättern relativ zum Datenordner ' +
      '— für strukturierte Auswertungen/Reports als Tabelle statt reinem Text.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relativer Zielpfad, sollte auf .xlsx enden' },
        sheets: {
          type: 'array',
          description: 'Ein oder mehrere Tabellenblätter',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Blattname' },
              rows: {
                type: 'array',
                description: 'Zeilen; jede Zeile eine Liste von Zellwerten, erste Zeile üblicherweise Kopfzeile',
                items: { type: 'array' },
              },
            },
            required: ['rows'],
          },
        },
      },
      required: ['path', 'sheets'],
    },
  },
  {
    name: 'move_file',
    description: 'Verschiebt oder benennt eine Datei innerhalb des Datenordners um.',
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Aktueller relativer Pfad' },
        to: { type: 'string', description: 'Neuer relativer Pfad' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'search_files',
    description: 'Durchsucht Dateinamen und Textinhalte im Datenordner nach einem Suchbegriff.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Suchbegriff (Groß-/Kleinschreibung wird ignoriert)' },
      },
      required: ['query'],
    },
  },
];

async function walk(dir, relative = '.') {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  let results = [];
  for (const entry of entries) {
    const entryRelative = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(await walk(path.join(dir, entry.name), entryRelative));
    } else {
      results.push(entryRelative);
    }
  }
  return results;
}

async function listDir(dataDir, input) {
  const target = resolveSafePath(dataDir, input.path || '.');
  const entries = await fs.readdir(target, { withFileTypes: true });
  if (entries.length === 0) return '(leer)';
  const lines = await Promise.all(
    entries.map(async (entry) => {
      if (entry.isDirectory()) return `[DIR]  ${entry.name}/`;
      const stat = await fs.stat(path.join(target, entry.name));
      return `[FILE] ${entry.name}  (${stat.size} Bytes)`;
    })
  );
  return lines.join('\n');
}

async function readFile(dataDir, input) {
  const target = resolveSafePath(dataDir, input.path);
  return readFileContent(target, fs);
}

async function writeFile(dataDir, input) {
  const target = resolveSafePath(dataDir, input.path);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, input.content, 'utf-8');
  return `Datei geschrieben: ${input.path}`;
}

async function writeSpreadsheet(dataDir, input) {
  const target = resolveSafePath(dataDir, input.path);
  await fs.mkdir(path.dirname(target), { recursive: true });

  const workbook = new ExcelJS.Workbook();
  const sheets = Array.isArray(input.sheets) && input.sheets.length > 0
    ? input.sheets
    : [{ name: 'Sheet1', rows: [] }];

  sheets.forEach((sheetInput, index) => {
    const sheet = workbook.addWorksheet(sheetInput.name || `Sheet${index + 1}`);
    (sheetInput.rows || []).forEach((row) => sheet.addRow(row));
  });

  await workbook.xlsx.writeFile(target);
  return `Excel-Datei geschrieben: ${input.path} (${sheets.length} Blatt/Blätter)`;
}

async function moveFile(dataDir, input) {
  const from = resolveSafePath(dataDir, input.from);
  const to = resolveSafePath(dataDir, input.to);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.rename(from, to);
  return `Verschoben: ${input.from} -> ${input.to}`;
}

async function searchFiles(dataDir, input) {
  const query = (input.query || '').toLowerCase();
  if (!query) return 'Kein Suchbegriff angegeben.';
  const allFiles = await walk(path.resolve(dataDir));
  const matches = [];
  for (const relativeFile of allFiles) {
    const absolute = path.join(path.resolve(dataDir), relativeFile);
    const nameMatches = relativeFile.toLowerCase().includes(query);
    let snippet = null;
    if (isTextFile(absolute)) {
      const content = await fs.readFile(absolute, 'utf-8').catch(() => '');
      const idx = content.toLowerCase().indexOf(query);
      if (idx !== -1) snippet = content.slice(Math.max(0, idx - 40), idx + 40).replace(/\s+/g, ' ');
    }
    if (nameMatches || snippet) {
      matches.push(`${relativeFile}${snippet ? `  — "…${snippet}…"` : ''}`);
    }
  }
  if (matches.length === 0) return `Keine Treffer für "${input.query}".`;
  return matches.join('\n');
}

const HANDLERS = {
  list_dir: listDir,
  read_file: readFile,
  write_file: writeFile,
  write_spreadsheet: writeSpreadsheet,
  move_file: moveFile,
  search_files: searchFiles,
};

async function executeTool(name, input, dataDir) {
  const handler = HANDLERS[name];
  if (!handler) return `Unbekanntes Tool: ${name}`;
  try {
    return await handler(dataDir, input || {});
  } catch (error) {
    if (error instanceof PathSafetyError) return `Abgelehnt: ${error.message}`;
    return `Fehler bei ${name}: ${error.message}`;
  }
}

module.exports = { TOOL_DEFINITIONS, executeTool, resolveSafePath, PathSafetyError };
