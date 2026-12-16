#!/usr/bin/env node
/**
 * Download the DLM dataset from a shared Google Spreadsheet (xlsx export),
 * compare logical cell contents against public/downloads/dlm-dataset.xlsx,
 * and overwrite the Excel master only when actual data changes exist.
 *
 * Usage:
 *   GSHEET_ID=<id> node scripts/sync-gsheet.mjs
 *   node scripts/sync-gsheet.mjs --id <id> [--dry-run] [--summary-file <path>]
 *   node scripts/sync-gsheet.mjs --from-file <local.xlsx> [--dry-run]
 */

import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const MASTER_EXCEL_PATH = path.join(ROOT, 'public/downloads/dlm-dataset.xlsx');

export const EXPECTED_SHEETS = [
  'Spots (文学名所)',
  'Documents (資料)',
  'Poems (和歌)',
  'Poems Translations (和歌翻訳)',
  'Sanbuns (物語・説話)',
  'Sanbuns Translations (物語翻訳)',
  'Yokyokus (謡曲)',
  'Images (絵図等)',
  'Pages (固定ページ)',
];

const LABEL_COLUMNS = ['地名', '題名', '題名（日本語）', '番号', '資料番号'];

export function cellToStr(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('');
    }
    if (val.text !== undefined) return String(val.text);
    if (val.result !== undefined) return String(val.result);
  }
  return String(val);
}

function normalizeText(str) {
  return str.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function isZipBuffer(buf) {
  return (
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04
  );
}

export async function downloadGoogleSheetXlsx(sheetId, destPath) {
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=xlsx`;
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'dlm-gsheet-sync/1.0' },
  });

  if (!res.ok) {
    throw new Error(
      `Google スプレッドシートの取得に失敗しました (HTTP ${res.status})。` +
        'シート ID と共有設定（「リンクを知っている全員が閲覧可」）を確認してください。'
    );
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (!isZipBuffer(buf)) {
    throw new Error(
      '取得したデータが Excel (.xlsx) 形式ではありません。' +
        'スプレッドシートが非公開のまま（ログイン画面が返っている）の可能性があります。' +
        '共有設定を「リンクを知っている全員（閲覧者）」にしてください。'
    );
  }

  fs.writeFileSync(destPath, buf);
  return buf.length;
}

export async function readWorkbookData(filePath) {
  const buf = fs.readFileSync(filePath);
  if (!isZipBuffer(buf)) {
    throw new Error(`Excel (.xlsx) 形式ではないファイルです: ${filePath}`);
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);

  const sheets = {};
  for (const ws of wb.worksheets) {
    const headerRow = ws.getRow(1);
    const headers = [];
    const headerCols = {};
    headerRow.eachCell((cell, colNumber) => {
      const h = normalizeText(cellToStr(cell.value)).trim();
      if (h) {
        headers.push(h);
        headerCols[h] = colNumber;
      }
    });

    const rows = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      if (!row || !row.hasValues) continue;
      const record = {};
      let hasAnyText = false;
      for (const h of headers) {
        const val = normalizeText(cellToStr(row.getCell(headerCols[h]).value));
        if (val.trim() !== '') hasAnyText = true;
        record[h] = val;
      }
      if (!hasAnyText) continue;
      rows.push({ __row: r, data: record });
    }

    sheets[ws.name] = { headers, rows };
  }

  return sheets;
}

function rowKey(row, index) {
  const d = row.data;
  if (d.ID && d.ID.trim()) return `ID:${d.ID.trim()}`;
  if (d.UUID && d.UUID.trim()) return `UUID:${d.UUID.trim()}`;
  if (d.NID && d.NID.trim()) return `NID:${d.NID.trim()}`;
  return `ROW:${index + 1}`;
}

function rowLabel(row) {
  for (const col of LABEL_COLUMNS) {
    const v = (row.data[col] || '').trim();
    if (v) return v.slice(0, 30);
  }
  return (row.data.ID || row.data.NID || `行${row.__row}`).slice(0, 30);
}

function indexRows(rows) {
  const map = new Map();
  const counts = new Map();
  rows.forEach((row, idx) => {
    const base = rowKey(row, idx);
    const n = counts.get(base) || 0;
    counts.set(base, n + 1);
    const uniqueKey = n === 0 ? base : `${base}#${n + 1}`;
    map.set(uniqueKey, row);
  });
  return map;
}

export async function diffWorkbooks(currentPath, nextPath) {
  const current = await readWorkbookData(currentPath);
  const next = await readWorkbookData(nextPath);

  const missingSheets = EXPECTED_SHEETS.filter((name) => !next[name]);
  if (missingSheets.length > 0) {
    throw new Error(
      `必要なシートがスプレッドシートに見つかりません: ${missingSheets.join(', ')}`
    );
  }

  const sheetDiffs = [];
  let totalAdded = 0;
  let totalRemoved = 0;
  let totalModified = 0;

  for (const sheetName of EXPECTED_SHEETS) {
    const curSheet = current[sheetName] || { headers: [], rows: [] };
    const nxtSheet = next[sheetName];

    const curMap = indexRows(curSheet.rows);
    const nxtMap = indexRows(nxtSheet.rows);

    const added = [];
    const removed = [];
    const modified = [];

    const allHeaders = Array.from(new Set([...curSheet.headers, ...nxtSheet.headers]));

    for (const [key, nxtRow] of nxtMap.entries()) {
      if (!curMap.has(key)) {
        added.push({ key, label: rowLabel(nxtRow), row: nxtRow.__row });
        continue;
      }
      const curRow = curMap.get(key);
      const changedCols = [];
      for (const h of allHeaders) {
        const before = curRow.data[h] ?? '';
        const after = nxtRow.data[h] ?? '';
        if (before !== after) {
          changedCols.push({ column: h, before, after });
        }
      }
      if (changedCols.length > 0) {
        modified.push({
          key,
          label: rowLabel(nxtRow),
          row: nxtRow.__row,
          changedCols,
        });
      }
    }

    for (const [key, curRow] of curMap.entries()) {
      if (!nxtMap.has(key)) {
        removed.push({ key, label: rowLabel(curRow), row: curRow.__row });
      }
    }

    if (added.length > 0 || removed.length > 0 || modified.length > 0) {
      totalAdded += added.length;
      totalRemoved += removed.length;
      totalModified += modified.length;
      sheetDiffs.push({
        sheetName,
        added,
        removed,
        modified,
      });
    }
  }

  const changed = sheetDiffs.length > 0;
  return {
    changed,
    totalAdded,
    totalRemoved,
    totalModified,
    sheetDiffs,
  };
}

function truncate(str, max = 60) {
  const flat = str.replace(/\n/g, '↵');
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

export function formatDiffMarkdown(diff, maxDetails = 30) {
  if (!diff.changed) {
    return '変更はありませんでした。';
  }

  const lines = [];
  lines.push('### 変更の概要');
  lines.push('');
  lines.push('| シート | 追加 | 変更 | 削除 |');
  lines.push('| --- | ---: | ---: | ---: |');
  for (const s of diff.sheetDiffs) {
    lines.push(
      `| ${s.sheetName} | ${s.added.length} | ${s.modified.length} | ${s.removed.length} |`
    );
  }
  lines.push('');

  lines.push('### 主な変更箇所');
  lines.push('');
  let shown = 0;
  let omitted = 0;

  for (const s of diff.sheetDiffs) {
    for (const item of s.added) {
      if (shown < maxDetails) {
        lines.push(`- **[追加]** ${s.sheetName} 行${item.row}: ${item.label} (\`${item.key}\`)`);
        shown++;
      } else {
        omitted++;
      }
    }
    for (const item of s.modified) {
      if (shown < maxDetails) {
        const cols = item.changedCols.map((c) => `「${c.column}」`).join('・');
        lines.push(`- **[変更]** ${s.sheetName} 行${item.row}: ${item.label} — ${cols}`);
        for (const c of item.changedCols.slice(0, 5)) {
          lines.push(`  - ${c.column}: \`${truncate(c.before, 80)}\` → \`${truncate(c.after, 80)}\``);
        }
        if (item.changedCols.length > 5) {
          lines.push(`  - （ほか ${item.changedCols.length - 5} 列に変更あり）`);
        }
        shown++;
      } else {
        omitted++;
      }
    }
    for (const item of s.removed) {
      if (shown < maxDetails) {
        lines.push(`- **[削除]** ${s.sheetName} 元行${item.row}: ${item.label} (\`${item.key}\`)`);
        shown++;
      } else {
        omitted++;
      }
    }
  }

  if (omitted > 0) {
    lines.push(`- （ほか ${omitted} 件の行に変更あり）`);
  }

  return lines.join('\n');
}

function parseArgs(argv) {
  const args = {
    id: process.env.GSHEET_ID || '',
    fromFile: '',
    dryRun: false,
    summaryFile: '',
    githubOutput: process.env.GITHUB_OUTPUT || '',
    target: MASTER_EXCEL_PATH,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--id') args.id = argv[++i] || '';
    else if (a === '--from-file') args.fromFile = argv[++i] || '';
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--summary-file') args.summaryFile = argv[++i] || '';
    else if (a === '--github-output') args.githubOutput = argv[++i] || '';
    else if (a === '--target') args.target = path.resolve(argv[++i] || '');
    else if (a === '-h' || a === '--help') {
      console.log(
        'Usage: node scripts/sync-gsheet.mjs [--id <GSHEET_ID> | --from-file <path>] [--dry-run] [--summary-file <path>]'
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.fromFile && !args.id) {
    throw new Error(
      'GSHEET_ID 環境変数、--id <ID>、または --from-file <path> のいずれかを指定してください。'
    );
  }

  let tmpDir = '';
  let candidatePath = args.fromFile ? path.resolve(args.fromFile) : '';

  try {
    if (!candidatePath) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dlm-gsheet-'));
      candidatePath = path.join(tmpDir, 'dlm-dataset.xlsx');
      const bytes = await downloadGoogleSheetXlsx(args.id, candidatePath);
      console.log(`Downloaded Google Spreadsheet (${bytes.toLocaleString()} bytes).`);
    } else {
      console.log(`Using local file: ${candidatePath}`);
    }

    const diff = await diffWorkbooks(args.target, candidatePath);
    const markdown = formatDiffMarkdown(diff);

    console.log('');
    console.log(markdown);
    console.log('');

    if (args.summaryFile) {
      fs.writeFileSync(args.summaryFile, `${markdown}\n`, 'utf8');
    }

    if (args.githubOutput) {
      fs.appendFileSync(
        args.githubOutput,
        `changed=${diff.changed ? 'true' : 'false'}\n` +
          `added=${diff.totalAdded}\n` +
          `modified=${diff.totalModified}\n` +
          `removed=${diff.totalRemoved}\n`,
        'utf8'
      );
    }

    if (!diff.changed) {
      console.log('No logical data changes detected. Excel master was not modified.');
      return;
    }

    if (args.dryRun) {
      console.log('[dry-run] Changes detected, but Excel master was not overwritten.');
      return;
    }

    fs.copyFileSync(candidatePath, args.target);
    console.log(`Updated Excel master: ${args.target}`);
  } finally {
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}
