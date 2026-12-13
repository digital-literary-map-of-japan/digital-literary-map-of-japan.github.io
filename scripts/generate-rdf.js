/**
 * Build the dataset as RDF (Turtle) from the Excel master.
 *
 *   node scripts/generate-rdf.js      (also run by `npm run prebuild`)
 *
 * Reads  public/downloads/dlm-dataset.xlsx
 * Writes public/downloads/dlm-dataset.ttl
 *
 * URIs
 * - A spot or a poem is its page: <ORIGIN/spots/{ID}/>, <ORIGIN/poems/{ID}/>. The pages are built from the
 *   same Excel, so every URI opens.
 * - Records without a page (documents, prose, noh, images, translations) are fragments of the dump:
 *   <ORIGIN/downloads/dlm-dataset.ttl#document-{ID}>. Opening one gives the file that describes it.
 * - Terms that schema.org does not have are in the dataset's own vocabulary, <ORIGIN/downloads/dlm-dataset.ttl#…>
 *   (prefix dlmv:), defined at the top of the file.
 */
const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');

const ORIGIN = (process.env.ORIGIN || 'https://digital-literary-map-of-japan.github.io').replace(/\/$/, '');
const EXCEL_PATH = path.resolve(__dirname, '../public/downloads/dlm-dataset.xlsx');
const OUT_PATH = path.resolve(__dirname, '../public/downloads/dlm-dataset.ttl');
const DUMP = `${ORIGIN}/downloads/dlm-dataset.ttl`;

function cellToStr(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (Array.isArray(val.richText)) return val.richText.map(r => r.text || '').join('');
    if (val.text !== undefined) return String(val.text);
    if (val.result !== undefined) return String(val.result);
  }
  return String(val);
}

function sheetRows(wb, name) {
  const ws = wb.getWorksheet(name);
  if (!ws) throw new Error(`sheet not found: ${name}`);
  const headers = {};
  ws.getRow(1).eachCell((cell, col) => {
    const h = cellToStr(cell.value).trim();
    if (h) headers[h] = col;
  });
  const rows = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    if (!row || !row.hasValues) continue;
    const obj = {};
    for (const [h, col] of Object.entries(headers)) obj[h] = cellToStr(row.getCell(col).value).trim();
    rows.push(obj);
  }
  return rows;
}

const stripHtml = s => s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*<p[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

function lit(value, lang) {
  const s = stripHtml(String(value)).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n').replace(/\r/g, '');
  return lang ? `"${s}"@${lang}` : `"${s}"`;
}
const iri = u => `<${encodeURI(decodeURI(u)).replace(/[<>"{}|\\^`]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())}>`;
const links = s => (s || '').split(',').map(u => u.trim()).filter(u => /^https?:\/\//.test(u));

const uri = {
  spot: id => iri(`${ORIGIN}/spots/${id}/`),
  poem: id => iri(`${ORIGIN}/poems/${id}/`),
  frag: (kind, id) => iri(`${DUMP}#${kind}-${id}`),
};

/** One resource: subject, then [predicate, object] pairs; empty objects are dropped. */
function block(subject, pairs) {
  const ps = pairs.filter(([, o]) => o !== null && o !== undefined && o !== '' && !(Array.isArray(o) && !o.length));
  if (!ps.length) return '';
  const lines = ps.map(([p, o]) => `  ${p} ${Array.isArray(o) ? o.join(', ') : o}`);
  return `${subject}\n${lines.join(' ;\n')} .\n`;
}
const L = (v, lang) => (v ? lit(v, lang) : null);
const LS = (v, lang) => (v ? v.split(/\n+/).map(x => x.trim()).filter(Boolean).map(x => lit(x, lang)) : null);

async function main() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(EXCEL_PATH);
  const spots = sheetRows(wb, 'Spots (文学名所)');
  const docs = sheetRows(wb, 'Documents (資料)');
  const poems = sheetRows(wb, 'Poems (和歌)');
  const poemsTr = sheetRows(wb, 'Poems Translations (和歌翻訳)');
  const sanbuns = sheetRows(wb, 'Sanbuns (物語・説話)');
  const sanbunsTr = sheetRows(wb, 'Sanbuns Translations (物語翻訳)');
  const yokyokus = sheetRows(wb, 'Yokyokus (謡曲)');
  const images = sheetRows(wb, 'Images (絵図等)');

  const spotIds = new Set(spots.map(r => r['ID']).filter(Boolean));
  const docIds = new Set(docs.map(r => r['ID']).filter(Boolean));
  const spotRef = id => (id && spotIds.has(id) ? uri.spot(id) : null);
  const docRef = id => (id && docIds.has(id) ? uri.frag('document', id) : null);
  const yes = v => (v === 'Yes' ? '"true"^^xsd:boolean' : v === 'No' ? '"false"^^xsd:boolean' : null);

  const out = [];
  const count = {};
  const add = (kind, text) => { if (text) { out.push(text); count[kind] = (count[kind] || 0) + 1; } };

  out.push(`@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix schema: <http://schema.org/> .
@prefix geo: <http://www.w3.org/2003/01/geo/wgs84_pos#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix dlmv: <${DUMP}#> .

<${DUMP}> a schema:Dataset ;
  schema:name "日本のデジタル文学地図"@ja, "Digital Literary Map of Japan"@en ;
  schema:url <${ORIGIN}/> ;
  schema:license <https://creativecommons.org/licenses/by/4.0/> ;
  schema:isBasedOn <${ORIGIN}/downloads/dlm-dataset.xlsx> ;
  schema:dateModified "${new Date().toISOString().slice(0, 10)}"^^xsd:date .

# Vocabulary for what schema.org does not cover
dlmv:Poem a rdfs:Class ; rdfs:subClassOf schema:CreativeWork ; rdfs:label "和歌"@ja, "Poem"@en .
dlmv:Prose a rdfs:Class ; rdfs:subClassOf schema:CreativeWork ; rdfs:label "物語・説話"@ja, "Prose"@en .
dlmv:Noh a rdfs:Class ; rdfs:subClassOf schema:CreativeWork ; rdfs:label "謡曲"@ja, "Noh play passage"@en .
dlmv:Spot a rdfs:Class ; rdfs:subClassOf schema:Place ; rdfs:label "文学名所"@ja, "Literary place"@en .
dlmv:utamakura a rdf:Property ; rdfs:label "歌枕"@ja, "is an utamakura"@en .
dlmv:meisho a rdf:Property ; rdfs:label "名所"@ja, "is a meisho"@en .
dlmv:utamakuraMeaning a rdf:Property ; rdfs:label "歌枕としての意味"@ja .
dlmv:utamakuraFeatures a rdf:Property ; rdfs:label "歌枕としての特徴"@ja .
dlmv:utamakuraAssociations a rdf:Property ; rdfs:label "歌枕としての連想"@ja .
dlmv:province a rdf:Property ; rdfs:label "旧国名"@ja, "province (pre-modern)"@en .
dlmv:topography a rdf:Property ; rdfs:label "地勢"@ja, "topography"@en .
dlmv:history a rdf:Property ; rdfs:label "沿革"@ja, "history"@en .
dlmv:noExamples a rdf:Property ; rdfs:label "用例なし"@ja, "no examples"@en .
dlmv:documentNumbering a rdf:Property ; rdfs:label "資料番号（国歌大観番号など）"@ja, "number in the source (e.g. Kokka taikan)"@en .
dlmv:volume a rdf:Property ; rdfs:label "巻・部立"@ja .
dlmv:kotobagaki a rdf:Property ; rdfs:label "詞書"@ja, "headnote"@en .
dlmv:placeForm a rdf:Property ; rdfs:label "地名の形"@ja, "form of the place name in the text"@en ;
  rdfs:comment "How the place is written in this text."@en .
dlmv:chapter a rdf:Property ; rdfs:label "章段"@ja .
dlmv:pageInEdition a rdf:Property ; rdfs:label "活字本頁"@ja .
dlmv:context a rdf:Property ; rdfs:label "コンテクスト"@ja .
dlmv:sceneDescription a rdf:Property ; rdfs:label "場面説明"@ja .
dlmv:discussion a rdf:Property ; rdfs:label "考察"@ja .
dlmv:lineNumber a rdf:Property ; rdfs:label "セリフ別番号"@ja .
dlmv:sourceText a rdf:Property ; rdfs:label "依拠本文"@ja .
dlmv:referenceText a rdf:Property ; rdfs:label "参照テキスト"@ja .
dlmv:iiifManifest a rdf:Property ; rdfs:label "IIIF マニフェスト"@ja .
dlmv:canvasPosition a rdf:Property ; rdfs:label "コマ"@ja .
`);

  for (const r of spots) {
    if (!r['ID']) continue;
    const lat = Number(r['緯度']); const lon = Number(r['経度']);
    const hasGeo = r['緯度'] && r['経度'] && !Number.isNaN(lat) && !Number.isNaN(lon);
    add('spots', block(uri.spot(r['ID']), [
      ['a', 'dlmv:Spot, schema:Place'],
      ['schema:identifier', L(r['ID'])],
      ['schema:name', [L(r['地名'], 'ja'), L(r['地名（ふりがな）'], 'ja-Hira'), L(r['地名（ローマ字）'], 'ja-Latn')].filter(Boolean)],
      ['schema:position', r['番号'] ? `${Number(r['番号'])}` : null],
      ['dlmv:province', L(r['旧国名'], 'ja')],
      ['schema:address', r['都道府県'] ? `[ a schema:PostalAddress ; schema:addressRegion ${lit(r['都道府県'], 'ja')} ; schema:addressCountry "JP" ]` : null],
      ['schema:geo', hasGeo ? `[ a schema:GeoCoordinates ; schema:latitude "${lat}"^^xsd:decimal ; schema:longitude "${lon}"^^xsd:decimal ]` : null],
      ['geo:lat', hasGeo ? `"${lat}"^^xsd:decimal` : null],
      ['geo:long', hasGeo ? `"${lon}"^^xsd:decimal` : null],
      ['dlmv:utamakura', yes(r['歌枕'])],
      ['dlmv:meisho', yes(r['名所'])],
      ['dlmv:utamakuraMeaning', L(r['歌枕としての意味'], 'ja')],
      ['dlmv:utamakuraFeatures', L(r['歌枕としての特徴'], 'ja')],
      ['dlmv:utamakuraAssociations', L(r['歌枕としての連想'], 'ja')],
      ['dlmv:topography', [L(r['地勢（日本語）'], 'ja'), L(r['地勢（英語）'], 'en')].filter(Boolean)],
      ['dlmv:history', [L(r['沿革（日本語）'], 'ja'), L(r['沿革（英語）'], 'en')].filter(Boolean)],
      ['dlmv:noExamples', r['No examples'] === 'Yes' ? '"true"^^xsd:boolean' : null],
      ['schema:url', iri(`${ORIGIN}/spots/${r['ID']}/`)],
    ]));
  }

  for (const r of docs) {
    if (!r['ID']) continue;
    add('documents', block(uri.frag('document', r['ID']), [
      ['a', 'schema:CreativeWork'],
      ['schema:identifier', L(r['ID'])],
      ['schema:name', [L(r['題名'], 'ja'), L(r['題名（ふりがな）'], 'ja-Hira'), L(r['題名（ローマ字）'], 'ja-Latn')].filter(Boolean)],
      ['schema:author', r['著者'] ? `[ a schema:Person ; schema:name ${[L(r['著者'], 'ja'), L(r['著者（ふりがな）'], 'ja-Hira'), L(r['著者（ローマ字）'], 'ja-Latn')].filter(Boolean).join(', ')} ]` : null],
      ['schema:genre', L(r['ジャンル'], 'ja')],
      ['schema:temporalCoverage', L(r['年'])],
      ['dlmv:sourceText', L(r['依拠本文'], 'ja')],
      ['dlmv:referenceText', L(r['参照テキスト'], 'ja')],
      ['schema:publisher', L(r['出版社'], 'ja')],
      ['schema:locationCreated', L(r['出版地'] || r['出版場所'], 'ja')],
      ['schema:sameAs', links(r['リンク']).map(iri)],
    ]));
  }

  const poemIds = new Set();
  for (const r of poems) {
    if (!r['ID']) continue;
    poemIds.add(r['ID']);
    const m = (r['資料番号'] || '').match(/[（(](\d+)[)）]/);
    add('poems', block(uri.poem(r['ID']), [
      ['a', 'dlmv:Poem, schema:CreativeWork'],
      ['schema:identifier', L(r['ID'])],
      ['schema:name', L(r['資料番号'], 'ja')],
      ['dlmv:documentNumbering', L(r['資料番号'], 'ja')],
      ['schema:position', m ? `${Number(m[1])}` : null],
      ['schema:isPartOf', docRef(r['資料ID'])],
      ['dlmv:volume', L(r['巻・部立'], 'ja')],
      ['dlmv:kotobagaki', L(r['詞書（長）'] || r['詞書'], 'ja')],
      ['schema:text', [L(r['テクスト'], 'ja'), L(r['テクスト（ローマ字・長）'] || r['テクスト（ローマ字）'], 'ja-Latn')].filter(Boolean)],
      ['schema:author', r['著者'] ? `[ a schema:Person ; schema:name ${[L(r['著者'], 'ja'), L(r['著者（ローマ字）'], 'ja-Latn')].filter(Boolean).join(', ')} ]` : null],
      ['schema:contentLocation', spotRef(r['名所ID'])],
      ['dlmv:placeForm', L(r['地名の形'], 'ja')],
      ['schema:url', iri(`${ORIGIN}/poems/${r['ID']}/`)],
      ['schema:workExample', links(r['リンク']).map(iri)],
    ]));
  }

  for (const r of poemsTr) {
    if (!r['ID'] || !poemIds.has(r['和歌ID'])) continue;
    add('poemTranslations', block(uri.frag('poem-translation', r['ID']), [
      ['a', 'schema:CreativeWork'],
      ['schema:translationOfWork', uri.poem(r['和歌ID'])],
      ['schema:inLanguage', '"en"'],
      ['schema:text', L(r['テクスト'], 'en')],
      ['schema:citation', L(r['出典'])],
    ]));
  }

  const sanbunIds = new Set();
  for (const r of sanbuns) {
    if (!r['ID']) continue;
    sanbunIds.add(r['ID']);
    add('sanbuns', block(uri.frag('sanbun', r['ID']), [
      ['a', 'dlmv:Prose, schema:CreativeWork'],
      ['schema:identifier', L(r['ID'])],
      ['schema:isPartOf', docRef(r['資料ID'])],
      ['dlmv:chapter', L(r['章段'], 'ja')],
      ['schema:text', L(r['テクスト'], 'ja')],
      ['dlmv:pageInEdition', L(r['活字本頁'], 'ja')],
      ['schema:contentLocation', spotRef(r['名所ID'])],
      ['dlmv:placeForm', L(r['地名の形'], 'ja')],
      ['schema:workExample', links(r['リンク']).map(iri)],
    ]));
  }
  for (const r of sanbunsTr) {
    if (!r['ID'] || !sanbunIds.has(r['物語ID'])) continue;
    add('sanbunTranslations', block(uri.frag('sanbun-translation', r['ID']), [
      ['a', 'schema:CreativeWork'],
      ['schema:translationOfWork', uri.frag('sanbun', r['物語ID'])],
      ['schema:inLanguage', '"en"'],
      ['schema:text', L(r['テクスト'], 'en')],
      ['schema:citation', L(r['出典'])],
    ]));
  }

  for (const r of yokyokus) {
    if (!r['ID']) continue;
    add('yokyokus', block(uri.frag('yokyoku', r['ID']), [
      ['a', 'dlmv:Noh, schema:CreativeWork'],
      ['schema:identifier', L(r['ID'])],
      ['schema:name', L(r['資料番号'], 'ja')],
      ['schema:isPartOf', docRef(r['資料ID'])],
      ['schema:text', L(r['テクスト'], 'ja')],
      ['dlmv:context', L(r['コンテクスト'], 'ja')],
      ['dlmv:sceneDescription', [L(r['場面説明'], 'ja'), L(r['場面説明（英語）'], 'en')].filter(Boolean)],
      ['dlmv:discussion', [L(r['考察'], 'ja'), L(r['考察（英語）'], 'en')].filter(Boolean)],
      ['dlmv:lineNumber', L(r['セリフ別番号'])],
      ['dlmv:noExamples', r['No examples'] === 'Yes' ? '"true"^^xsd:boolean' : null],
      ['schema:contentLocation', spotRef(r['名所ID'])],
      ['dlmv:placeForm', L(r['地名の形'], 'ja')],
      ['schema:workExample', links(r['リンク']).map(iri)],
    ]));
  }

  for (const r of images) {
    if (!r['ID']) continue;
    const manifest = links(r['IIIFマニフェスト']);
    add('images', block(uri.frag('image', r['ID']), [
      ['a', 'schema:VisualArtwork'],
      ['schema:name', L(r['題名'], 'ja')],
      ['schema:position', r['順番'] && !Number.isNaN(Number(r['順番'])) ? `${Number(r['順番'])}` : null],
      ['schema:about', spotRef(r['名所ID'])],
      ['dlmv:iiifManifest', manifest.map(iri)],
      ['dlmv:canvasPosition', L(r['コマ'])],
      ['schema:url', links(r['リンク']).map(iri)],
    ]));
  }

  fs.writeFileSync(OUT_PATH, out.join('\n'));
  console.log(`RDF: ${path.relative(process.cwd(), OUT_PATH)}`, count);
}

main().catch(e => { console.error(e); process.exit(1); });
