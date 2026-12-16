import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MASTER_EXCEL_PATH,
  diffWorkbooks,
  formatDiffMarkdown,
  isZipBuffer,
} from '../../scripts/sync-gsheet.mjs';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dlm-sync-test-'));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
}

describe('sync-gsheet', () => {
  test('identical workbook reports no changes', async () => {
    const diff = await diffWorkbooks(MASTER_EXCEL_PATH, MASTER_EXCEL_PATH);
    assert.equal(diff.changed, false);
    assert.equal(diff.totalAdded, 0);
    assert.equal(diff.totalModified, 0);
    assert.equal(diff.totalRemoved, 0);
    assert.equal(formatDiffMarkdown(diff), '変更はありませんでした。');
  });

  test('detects a single-cell edit and summarizes sheet, label, and column', async () => {
    await withTempDir(async (dir) => {
      const modifiedPath = path.join(dir, 'modified.xlsx');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(MASTER_EXCEL_PATH);

      const spots = wb.getWorksheet('Spots (文学名所)');
      assert.ok(spots, 'Spots sheet must exist');

      // Find the column index for 地勢（日本語） or 地名
      let targetCol = 0;
      spots.getRow(1).eachCell((cell, col) => {
        if (String(cell.value || '').trim() === '地勢（日本語）') targetCol = col;
      });
      assert.ok(targetCol > 0, '地勢（日本語） column must exist');

      const originalVal = String(spots.getRow(2).getCell(targetCol).value || '');
      spots.getRow(2).getCell(targetCol).value = `${originalVal}（テスト追記）`;
      await wb.xlsx.writeFile(modifiedPath);

      const diff = await diffWorkbooks(MASTER_EXCEL_PATH, modifiedPath);
      assert.equal(diff.changed, true);
      assert.equal(diff.totalModified, 1);
      assert.equal(diff.totalAdded, 0);
      assert.equal(diff.totalRemoved, 0);
      assert.equal(diff.sheetDiffs.length, 1);
      assert.equal(diff.sheetDiffs[0].sheetName, 'Spots (文学名所)');

      const md = formatDiffMarkdown(diff);
      assert.match(md, /Spots \(文学名所\)/);
      assert.match(md, /「地勢（日本語）」/);
    });
  });

  test('ignores trailing empty rows and re-saved metadata differences', async () => {
    await withTempDir(async (dir) => {
      const resavedPath = path.join(dir, 'resaved.xlsx');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(MASTER_EXCEL_PATH);
      const spots = wb.getWorksheet('Spots (文学名所)');
      spots.addRow(['', '', '']);
      await wb.xlsx.writeFile(resavedPath);

      const diff = await diffWorkbooks(MASTER_EXCEL_PATH, resavedPath);
      assert.equal(diff.changed, false);
    });
  });

  test('rejects non-xlsx HTML content (e.g. private sheet login page)', async () => {
    assert.equal(isZipBuffer(Buffer.from('<!doctype html><html>Login</html>')), false);
    await withTempDir(async (dir) => {
      const htmlPath = path.join(dir, 'login.html');
      fs.writeFileSync(htmlPath, '<!doctype html><html><body>Sign in</body></html>');
      await assert.rejects(
        () => diffWorkbooks(MASTER_EXCEL_PATH, htmlPath),
        /Excel \(\.xlsx\) 形式ではない/
      );
    });
  });

  test('rejects workbook missing required sheets', async () => {
    await withTempDir(async (dir) => {
      const badPath = path.join(dir, 'missing-sheets.xlsx');
      const wb = new ExcelJS.Workbook();
      wb.addWorksheet('Spots (文学名所)').addRow(['NID', 'ID', '地名']);
      await wb.xlsx.writeFile(badPath);

      await assert.rejects(
        () => diffWorkbooks(MASTER_EXCEL_PATH, badPath),
        /必要なシートがスプレッドシートに見つかりません/
      );
    });
  });
});
