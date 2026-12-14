import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, DATA_DIR, SHEETS, PAGES_SHEET, loadNodes, loadWorkbook, walkFiles, assertNoProblems,
} from './helpers.mjs';

const LANGS = ['ja', 'en'];
const SPOT_ID_ASAKURA = '567554d2f61afaaed2aaef47';

// Known data gaps, reported by the humanities side and not fixed here (the data is theirs).
// Each entry is "<type>:<record id>" whose 名所ID (spot) is empty in the Excel master.
// A new empty reference not listed here fails the test.
const KNOWN_EMPTY_SPOT_REFS = new Set([
  'poems:24-11-1',
  'sanbuns:60327a21d063ad58294a6536',
]);

let wb;
before(async () => {
  wb = await loadWorkbook();
});

describe('Excel master and generated counts', () => {
  test('every expected sheet exists in the Excel file', () => {
    const missing = [...Object.keys(SHEETS), PAGES_SHEET].filter((s) => !wb[s]);
    assert.deepEqual(missing, [], `missing sheets: ${missing.join(', ')}`);
  });

  for (const lang of LANGS) {
    test(`[${lang}] record count of each node file equals the Excel row count`, () => {
      const problems = [];
      for (const [sheet, type] of Object.entries(SHEETS)) {
        const out = loadNodes(lang, type).length;
        const xl = wb[sheet].length;
        if (out !== xl) problems.push(`${sheet}: Excel ${xl} rows, ${type}.json ${out} records`);
        if (xl === 0) problems.push(`${sheet}: no rows`);
      }
      assertNoProblems(assert, problems, 'count mismatches');
    });

    test(`[${lang}] page count equals the Excel row count`, () => {
      assert.equal(loadNodes(lang, 'page').length, wb[PAGES_SHEET].length);
    });
  }

  test('dataset-meta.json counts agree with the Excel file and the generated files', () => {
    const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/downloads/dataset-meta.json'), 'utf8'));
    const problems = [];
    for (const s of meta.sheets) {
      const type = SHEETS[s.name];
      if (!type) { problems.push(`unknown sheet in meta: ${s.name}`); continue; }
      if (s.count !== wb[s.name].length) problems.push(`${s.name}: meta ${s.count}, Excel ${wb[s.name].length}`);
      if (s.count !== loadNodes('ja', type).length) problems.push(`${s.name}: meta ${s.count}, output ${loadNodes('ja', type).length}`);
    }
    assert.equal(meta.sheets.length, Object.keys(SHEETS).length, 'sheet count in meta');
    assert.equal(meta.totalRows, meta.sheets.reduce((a, s) => a + s.count, 0), 'totalRows');
    assertNoProblems(assert, problems, 'meta mismatches');
  });

  test('one spot index file exists per spot', () => {
    const spots = loadNodes('ja', 'spots');
    const missing = spots
      .map((s) => s.attributes.field_id)
      .filter((id) => !fs.existsSync(path.join(DATA_DIR, 'jsonapi/index/data', `${id}.json`)));
    assertNoProblems(assert, missing, 'spots without index file');
  });
});

describe('Spots', () => {
  test('required fields are non-empty (ID, NID, 地名, lat/lng numeric inside Japan)', () => {
    const problems = [];
    for (const s of loadNodes('ja', 'spots')) {
      const a = s.attributes;
      const who = `spot ${s.id} (${a.title || 'no title'})`;
      if (!a.field_id) problems.push(`${who}: ID empty`);
      if (!Number.isInteger(a.drupal_internal__nid)) problems.push(`${who}: NID not an integer`);
      if (!a.title) problems.push(`${who}: 地名 empty`);
      const g = a.field_geo;
      if (!g || typeof g.lat !== 'number' || typeof g.lon !== 'number') {
        problems.push(`${who}: lat/lng missing or not numeric`);
        continue;
      }
      if (g.lat < 20 || g.lat > 46) problems.push(`${who}: lat ${g.lat} outside 20-46`);
      if (g.lon < 122 || g.lon > 154) problems.push(`${who}: lng ${g.lon} outside 122-154`);
    }
    assertNoProblems(assert, problems, 'spot problems');
  });

  test('required fields are non-empty for documents, poems, sanbuns, yokyokus, images', () => {
    const problems = [];
    for (const type of ['documents', 'poems', 'poems_translations', 'sanbuns', 'sanbuns_translations', 'yokyokus', 'images']) {
      for (const r of loadNodes('ja', type)) {
        if (!r.attributes.field_id) problems.push(`${type} ${r.id}: ID empty`);
        if (!Number.isInteger(r.attributes.drupal_internal__nid)) problems.push(`${type} ${r.id}: NID not an integer`);
      }
    }
    for (const d of loadNodes('ja', 'documents')) {
      if (!d.attributes.title) problems.push(`documents ${d.id}: 題名 empty`);
    }
    assertNoProblems(assert, problems, 'required-field problems');
  });
});

describe('Identifiers', () => {
  for (const [sheet, type] of Object.entries(SHEETS)) {
    test(`IDs and NIDs are unique: ${type}`, () => {
      const rows = loadNodes('ja', type);
      const seen = new Map();
      const seenNid = new Map();
      const problems = [];
      rows.forEach((r, i) => {
        if (seen.has(r.id)) problems.push(`duplicate ID ${r.id} (${sheet} data rows ${seen.get(r.id) + 1} and ${i + 1})`);
        seen.set(r.id, i);
        const nid = r.attributes.drupal_internal__nid;
        if (seenNid.has(nid)) problems.push(`duplicate NID ${nid} (${sheet} data rows ${seenNid.get(nid) + 1} and ${i + 1})`);
        seenNid.set(nid, i);
      });
      assertNoProblems(assert, problems, 'duplicates');
    });
  }
});

describe('Relations', () => {
  const cache = {};
  const idSet = (type) => (cache[type] ??= new Set(loadNodes('ja', type).map((r) => r.id)));
  const RELS = {
    poems: { field_spot: 'spots', field_document: 'documents' },
    sanbuns: { field_spot: 'spots', field_document: 'documents' },
    yokyokus: { field_spot: 'spots', field_document: 'documents' },
    images: { field_spot: 'spots' },
    poems_translations: { field_poem: 'poems' },
    sanbuns_translations: { field_sanbun: 'sanbuns' },
  };
  const SHEET_OF = Object.fromEntries(Object.entries(SHEETS).map(([s, t]) => [t, s]));

  test('every relation points to an existing record (no dangling references)', () => {
    const problems = [];
    for (const [type, rels] of Object.entries(RELS)) {
      loadNodes('ja', type).forEach((r, i) => {
        for (const [field, target] of Object.entries(rels)) {
          const ref = r.relationships?.[field]?.data;
          if (ref && !idSet(target).has(ref.id)) {
            problems.push(`${SHEET_OF[type]} data row ${i + 1} (ID ${r.id}): ${field} -> ${target} "${ref.id}" does not exist`);
          }
        }
      });
    }
    assertNoProblems(assert, problems, 'dangling references');
  });

  test('required relations are filled, except the known gaps', () => {
    const problems = [];
    const used = new Set();
    for (const [type, rels] of Object.entries(RELS)) {
      loadNodes('ja', type).forEach((r, i) => {
        for (const field of Object.keys(rels)) {
          if (r.relationships?.[field]?.data) continue;
          const key = `${type}:${r.id}`;
          if (field === 'field_spot' && KNOWN_EMPTY_SPOT_REFS.has(key)) { used.add(key); continue; }
          problems.push(`${SHEET_OF[type]} data row ${i + 1} (ID ${r.id}): ${field} is empty`);
        }
      });
    }
    // A listed exception that has been fixed must be removed from the list.
    for (const key of KNOWN_EMPTY_SPOT_REFS) {
      if (!used.has(key)) problems.push(`known exception ${key} is no longer empty: remove it from KNOWN_EMPTY_SPOT_REFS`);
    }
    assertNoProblems(assert, problems, 'empty relations');
  });

  test('api/{poems,sanbuns,yokyokus}.json match the node files', () => {
    for (const type of ['poems', 'sanbuns', 'yokyokus']) {
      const api = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'api', `${type}.json`), 'utf8'));
      assert.equal(api.length, loadNodes('ja', type).length, `${type}: api length`);
    }
  });

  test('every spot index file only lists items that belong to that spot', () => {
    const problems = [];
    for (const s of loadNodes('ja', 'spots')) {
      const f = path.join(DATA_DIR, 'jsonapi/index/data', `${s.attributes.field_id}.json`);
      for (const item of JSON.parse(fs.readFileSync(f, 'utf8')).data) {
        if (item.relationships.field_spot.data.id !== s.id) problems.push(`${f}: item ${item.id} belongs to another spot`);
      }
    }
    assertNoProblems(assert, problems, 'index problems');
  });
});

describe('ja / en consistency', () => {
  for (const type of [...Object.values(SHEETS), 'page']) {
    test(`ja and en have the same record IDs: ${type}`, () => {
      const ja = new Set(loadNodes('ja', type).map((r) => r.id));
      const en = new Set(loadNodes('en', type).map((r) => r.id));
      const onlyJa = [...ja].filter((x) => !en.has(x));
      const onlyEn = [...en].filter((x) => !ja.has(x));
      assert.deepEqual({ onlyJa, onlyEn }, { onlyJa: [], onlyEn: [] });
    });
  }
});

describe('Pages and assets/js/data.js', () => {
  test('every PAGE_IDS entry of prebuild.js resolves to a page (except contact, which is skipped on purpose)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/prebuild.js'), 'utf8');
    const block = src.match(/const PAGE_IDS = \{([\s\S]*?)\n\};/);
    assert.ok(block, 'PAGE_IDS block not found in scripts/prebuild.js');
    const ids = [...block[1].matchAll(/'([^']+)':\s*'([0-9a-f-]{36})'/g)].map((m) => [m[1], m[2]]);
    assert.ok(ids.length >= 10, `expected at least 10 PAGE_IDS, got ${ids.length}`);
    const pageIds = new Set(loadNodes('ja', 'page').map((p) => p.id));
    const problems = ids.filter(([, id]) => !pageIds.has(id)).map(([k, id]) => `PAGE_IDS.${k} = ${id} has no page`);
    assertNoProblems(assert, problems, 'unresolved page IDs');

    // assets/js/data.js must contain every entry except contact, with a non-empty body.
    const js = fs.readFileSync(path.join(ROOT, 'assets/js/data.js'), 'utf8');
    const m = js.match(/^const fetchedData = ([\s\S]*?);\nexport default fetchedData;\s*$/);
    assert.ok(m, 'unexpected format of assets/js/data.js');
    const data = JSON.parse(m[1]);
    const bad = [];
    for (const [k, id] of ids) {
      if (k === 'contact') continue;
      const e = data[k];
      if (!e || e.id !== id) bad.push(`assets/js/data.js lacks "${k}"`);
      else if (!e.value?.attributes?.body?.value) bad.push(`assets/js/data.js "${k}" has an empty body`);
    }
    assertNoProblems(assert, bad, 'data.js problems');
  });

  test('page JSON files exist for every page, in ja and en', () => {
    const problems = [];
    for (const lang of LANGS) {
      for (const p of loadNodes(lang, 'page')) {
        const base = lang === 'en' ? path.join(DATA_DIR, 'en') : DATA_DIR;
        const f = path.join(base, 'jsonapi/node/page', `${p.id}.json`);
        if (!fs.existsSync(f)) problems.push(`missing ${f}`);
      }
    }
    assertNoProblems(assert, problems, 'missing page files');
  });
});

describe('Retired CMS host', () => {
  test('no generated or source file references the retired Drupal CMS (literarymaps.sakura.ne.jp/cms)', () => {
    const files = [
      ...walkFiles(DATA_DIR),
      path.join(ROOT, 'assets/js/data.js'),
      path.join(ROOT, 'public/downloads/dlm-dataset.ttl'),
      path.join(ROOT, 'public/downloads/dataset-meta.json'),
      ...['pages', 'components', 'composables', 'layouts', 'plugins', 'utils', 'stores']
        .map((d) => path.join(ROOT, d)).filter((d) => fs.existsSync(d)).flatMap((d) => walkFiles(d)),
      path.join(ROOT, 'nuxt.config.ts'),
    ].filter((f) => fs.existsSync(f));
    const re = /literarymaps\.sakura\.ne\.jp\/cms/i;
    const hits = files.filter((f) => re.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
    assertNoProblems(assert, hits, 'files still referencing the retired CMS');
  });

  test('the Excel master has no reference to the retired CMS either', () => {
    const re = /literarymaps\.sakura\.ne\.jp\/cms/i;
    const hits = [];
    for (const [sheet, rows] of Object.entries(wb)) {
      for (const r of rows) {
        for (const [col, v] of Object.entries(r)) {
          if (typeof v === 'string' && re.test(v)) hits.push(`${sheet} row ${r.__row} column ${col}`);
        }
      }
    }
    assertNoProblems(assert, hits, 'Excel cells referencing the retired CMS');
  });
});

describe('Regression: Asakura (朝倉) topography text', () => {
  const NEW_JA = 'なお、雄略天皇の皇居も同じ朝倉宮だが、こちらは奈良の「泊瀬朝倉宮」である。';
  const NEW_EN = 'Emperor Yūryaku also had an imperial residence called Asakura Palace, but it was located in Hatsuse, Nara.';
  const OLD = ['また、雄略天皇の皇居があった地としても知られる。', 'The area is also known as the location of the imperial residence of Emperor Yūryaku.'];

  for (const lang of LANGS) {
    test(`[${lang}] spot 朝倉 carries the corrected sentences`, () => {
      const spot = loadNodes(lang, 'spots').find((s) => s.id === SPOT_ID_ASAKURA);
      assert.ok(spot, 'spot 朝倉 not found');
      assert.equal(spot.attributes.title, '朝倉');
      assert.equal(spot.attributes.drupal_internal__nid, 122);
      assert.ok(spot.attributes.field_topography_ja.value.includes(NEW_JA), 'new Japanese sentence missing');
      assert.ok(spot.attributes.field_topography_en.value.includes(NEW_EN), 'new English sentence missing');
    });
  }

  test('the old sentences appear nowhere in public/data, the RDF dump, assets or the Excel master', () => {
    const files = [...walkFiles(DATA_DIR), path.join(ROOT, 'assets/js/data.js'), path.join(ROOT, 'public/downloads/dlm-dataset.ttl')];
    const hits = [];
    for (const f of files) {
      const t = fs.readFileSync(f, 'utf8');
      for (const o of OLD) if (t.includes(o)) hits.push(`${path.relative(ROOT, f)} contains: ${o}`);
    }
    for (const [sheet, rows] of Object.entries(wb)) {
      for (const r of rows) {
        for (const [col, v] of Object.entries(r)) {
          if (typeof v === 'string') for (const o of OLD) if (v.includes(o)) hits.push(`Excel ${sheet} row ${r.__row} column ${col} contains: ${o}`);
        }
      }
    }
    assertNoProblems(assert, hits, 'old Asakura sentences still present');
  });
});
