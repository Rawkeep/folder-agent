const path = require('path');
const pdfParse = require('pdf-parse');
const ExcelJS = require('exceljs');

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.yaml', '.yml', '.xml',
  '.log', '.js', '.ts', '.jsx', '.tsx', '.py', '.html', '.css', '.sh', '.env',
  '.ini', '.toml', '.sql',
]);

const MAX_CHARS = 50_000;

function truncate(text) {
  if (text.length > MAX_CHARS) {
    return `${text.slice(0, MAX_CHARS)}\n\n[... gekürzt, Datei hat ${text.length} Zeichen ...]`;
  }
  return text;
}

async function readText(absPath, fs) {
  const raw = await fs.readFile(absPath, 'utf-8');
  return truncate(raw);
}

async function readPdf(absPath, fs) {
  const buffer = await fs.readFile(absPath);
  const data = await pdfParse(buffer);
  return truncate(data.text.trim() || '(PDF enthält keinen extrahierbaren Text)');
}

async function readExcel(absPath, fs) {
  const buffer = await fs.readFile(absPath);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const parts = [];
  workbook.eachSheet((sheet) => {
    parts.push(`## Blatt: ${sheet.name}`);
    sheet.eachRow((row) => {
      const cells = row.values.slice(1);
      parts.push(cells.map((cell) => (cell === null || cell === undefined ? '' : String(cell))).join(' | '));
    });
  });
  return truncate(parts.join('\n') || '(Leere Arbeitsmappe)');
}

// Erweiterungspunkt: weitere Extension -> Reader-Funktion(absPath, fs) => Promise<string> hinzufügen.
// Noch nicht implementiert: .docx, .xls (altes Binär-Excel-Format).
const BINARY_READERS = {
  '.pdf': readPdf,
  '.xlsx': readExcel,
  '.xlsm': readExcel,
};

async function readFileContent(absPath, fs) {
  const ext = path.extname(absPath).toLowerCase();

  if (TEXT_EXTENSIONS.has(ext) || ext === '') {
    return readText(absPath, fs);
  }

  const reader = BINARY_READERS[ext];
  if (reader) {
    try {
      return await reader(absPath, fs);
    } catch (error) {
      return `[Konnte "${ext}"-Datei nicht lesen: ${error.message}]`;
    }
  }

  return `[Binärformat "${ext}" wird noch nicht unterstützt — nur Metadaten verfügbar. ` +
    'Erweiterung: agent/readers.js um einen Reader für diesen Typ ergänzen.]';
}

function isTextFile(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  return TEXT_EXTENSIONS.has(ext) || ext === '';
}

module.exports = { readFileContent, isTextFile, TEXT_EXTENSIONS };
