// Build smoke test. Run after `npm run generate` (slow), via `npm run test:build`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, '.output/public');
const SPOT_ID = '567554d2f61afaaed2aaef47'; // 朝倉
const NEW_JA = 'なお、雄略天皇の皇居も同じ朝倉宮だが';
const NEW_EN = 'Emperor Yūryaku also had an imperial residence called Asakura Palace';

function read(rel) {
  const f = path.join(OUT, rel);
  assert.ok(fs.existsSync(f), `${rel} is missing in ${OUT}. Run "npm run generate" first.`);
  return fs.readFileSync(f, 'utf8');
}

test('the output directory has the top pages and a sitemap', () => {
  for (const f of ['index.html', 'en/index.html', 'dataset/index.html', 'en/dataset/index.html', 'sitemap_index.xml']) {
    assert.ok(read(f).length > 100, `${f} looks empty`);
  }
});

test('every spot has a generated page in ja and en (no missing spot pages)', () => {
  const spots = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/jsonapi/node/spots.json'), 'utf8')).data;
  const missing = [];
  for (const s of spots) {
    for (const prefix of ['spots', 'en/spots']) {
      const f = path.join(OUT, prefix, s.attributes.field_id, 'index.html');
      if (!fs.existsSync(f)) missing.push(path.relative(OUT, f));
    }
  }
  assert.equal(missing.length, 0, `missing spot pages (${missing.length}):\n  ${missing.join('\n  ')}`);
});

test('spot page 朝倉 exists in ja and en and is not a 404 page', () => {
  for (const [rel, title] of [[`spots/${SPOT_ID}/index.html`, '朝倉'], [`en/spots/${SPOT_ID}/index.html`, null]]) {
    const html = read(rel);
    assert.ok(html.length > 1000, `${rel} is suspiciously small`);
    assert.ok(!/Page not found|404 -|ページが見つかりません/i.test(html), `${rel} looks like a 404 page`);
    if (title) assert.ok(html.includes(title), `${rel} does not mention ${title}`);
  }
});

test('the built site ships the corrected 朝倉 text (the spot page loads it from /data at runtime) and not the old one', () => {
  // Spot text is not inlined in the page HTML; the page fetches the JSON copied into the output.
  const jsonRels = ['data/jsonapi/node/spots.json', 'data/en/jsonapi/node/spots.json'];
  for (const rel of jsonRels) {
    const spot = JSON.parse(read(rel)).data.find((x) => x.id === SPOT_ID);
    assert.ok(spot, `${rel}: spot 朝倉 not found`);
    assert.ok(spot.attributes.field_topography_ja.value.includes(NEW_JA), `${rel}: new Japanese text missing`);
    assert.ok(spot.attributes.field_topography_en.value.includes(NEW_EN), `${rel}: new English text missing`);
  }
  const old = [];
  for (const f of walk(OUT)) {
    if (!/\.(json|html|js|ttl|xml)$/.test(f)) continue;
    const t = fs.readFileSync(f, 'utf8');
    if (t.includes('雄略天皇の皇居があった地') || t.includes('imperial residence of Emperor Y')) old.push(path.relative(OUT, f));
  }
  assert.equal(old.length, 0, `old Asakura sentence still in the build:\n  ${old.join('\n  ')}`);
});

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
