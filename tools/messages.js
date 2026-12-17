// Lists the messages of Antigravity's UI message catalog that the locale does
// not translate yet, as sweep work files. Since 2.41 the React bundle looks up
// almost all of its interface text with getMessage("<id>", {...}) in a catalog
// that is served as a separate JSON file (cached by Chromium, so cache-js.js
// extracts it as an f_*.js file that starts with `{"`). Every message reaches
// the screen, so this list is far more precise than extract.js or sweep.js.
//
// Each message is converted to the engine's form:
//   $START_X$...$END_X$  an inline element: `<>` in the sentence, and its own
//                        text becomes a separate item
//   $NAME$               a dynamic value: {1}, {2}, ... (type "template")
//   {N, plural, ...}     one item per branch, `#` becomes a dynamic value
//   {name}               an ICU argument inside a branch: a dynamic value
// It is covered when the engine (in jsdom) changes its rendered text, with the
// values rendered as plain text or as elements.
//
// Antigravity ships translations of the catalog (served at /i18n/<code>.json
// from a zip inside language_server.exe), and the patch points the app at the
// chosen language's catalog. Given language_server.exe instead of a catalog
// file, the catalogs are read from it and a message also counts as covered
// when every --official language translates it (differs from English).
//
// --resolve <out.js> also writes the bundle with every getMessage call replaced
// by its English message, so the literal-based scanners (ui-notes.js, extract.js,
// sweep.js) see the interface text again.
//
// Usage:  node messages.js <language_server.exe|catalog.json> <outDir> [--official <codes>]
//                          [--bundle <main.js>] [--resolve <out.js>] [--size 150] [--locale <code|path>]
// Input:  the English catalog, or language_server.exe; optionally the UI bundle,
//         whose getMessage call sites become the items' context
// Output: <outDir>/sweep-N.json = [{ en, type: "string" | "template", id, numeric?, context }]
//         (numeric: one boolean per {n}, true where the value is a number);
//         translate with translation-prompts/CATALOG-INSTRUCTIONS.md, then
//         merge-sweep.js <outDir> --min-words 1
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { parseArgs } = require('./lib/cli');
const { buildPreloadFragment, loadLocale, DEFAULT_LOCALE } = require('./lib/locale');

const USAGE = 'node messages.js <language_server.exe|catalog.json> <outDir> [--official <codes>] [--bundle <main.js>] [--resolve <out.js>] [--size 150] [--locale <code|path>]';
const PACKS = 'zh-TW,zh-CN,ja,ko,es,fr,de,pt-BR,ru,it,tr';
const { args: [catPath, outDir], opts } = parseArgs(process.argv.slice(2), {
  usage: USAGE, min: 2, max: 2, options: { locale: DEFAULT_LOCALE, bundle: '', resolve: '', size: '150', official: PACKS },
});
if (opts.resolve && !opts.bundle) { console.error('--resolve needs --bundle'); console.error(USAGE); process.exit(1); }
const size = Number(opts.size);
if (!(size > 0)) { console.error(USAGE); process.exit(1); }
const loc = loadLocale(opts.locale);

// The catalogs zipped inside language_server.exe: i18n/<code>.json entries.
function serverCatalogs(file) {
  const zlib = require('zlib');
  const buf = fs.readFileSync(file);
  const sig = Buffer.from([0x50, 0x4b, 3, 4]);
  const out = {};
  for (let i = buf.indexOf(sig); i >= 0; i = buf.indexOf(sig, i + 4)) {
    const nameLen = buf.readUInt16LE(i + 26), extraLen = buf.readUInt16LE(i + 28);
    const name = buf.toString('utf8', i + 30, i + 30 + nameLen);
    const m = /^i18n\/([\w-]+)\.json$/.exec(name);
    if (!m || out[m[1]]) continue;
    const method = buf.readUInt16LE(i + 8), compressed = buf.readUInt32LE(i + 18);
    const start = i + 30 + nameLen + extraLen;
    let data = buf.subarray(start, start + compressed);
    if (method === 8) data = zlib.inflateRawSync(data);
    else if (method !== 0) continue;
    try { out[m[1]] = JSON.parse(data.toString('utf8')); } catch { /* not a catalog */ }
  }
  return out;
}
const fromServer = /\.exe$/i.test(catPath);
const catalogs = fromServer ? serverCatalogs(catPath) : { en: JSON.parse(fs.readFileSync(catPath, 'utf8')) };
const catalog = catalogs.en;
if (!catalog) { console.error(`no English catalog in ${catPath}`); process.exit(1); }
const official = fromServer ? opts.official.split(',').filter(Boolean) : [];
for (const code of official) if (!catalogs[code]) { console.error(`${catPath} has no ${code} catalog`); process.exit(1); }
// A message the official catalogs all translate never reaches the engine in English.
const officiallyTranslated = (id) => official.length > 0
  && official.every((code) => catalogs[code][id] && catalogs[code][id].message !== catalog[id].message);

const START = /^START(_\w+)?$/;
const END = /^END(_\w+)?$/;

// Expand the plural/select blocks into every combination of branches; the ICU
// arguments left in them ({name}) become values like $NAME$.
function expandIcu(s) {
  return expandBlocks(s).map((v) => v.replace(/\{(\w+)\}/g, (_, name) => `$${name}$`));
}
function expandBlocks(s) {
  const m = /\{(\w+), (plural|select|selectordinal),/.exec(s);
  if (!m) return [s];
  let depth = 0, i = m.index;
  for (; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) break;
  }
  const body = s.slice(m.index + m[0].length, i);
  const branches = [];
  for (let j = 0; j < body.length;) {
    const k = /\s*(=?[\w-]+)\s*\{/y; k.lastIndex = j;
    const km = k.exec(body);
    if (!km) break;
    let d = 1, e = k.lastIndex;
    for (; e < body.length && d; e++) { if (body[e] === '{') d++; else if (body[e] === '}') d--; }
    let text = body.slice(k.lastIndex, e - 1);
    if (m[2] !== 'select') text = text.replace(/#/g, '$__COUNT$');
    branches.push(text);
    j = e;
  }
  const out = new Set();
  for (const b of branches) for (const x of expandBlocks(s.slice(0, m.index) + b + s.slice(i + 1))) out.add(x);
  return [...out];
}

// One message variant -> the sentence (with <> and {n}) plus the texts of its
// inline elements, each in the same form.
function convert(variant) {
  const parts = variant.split(/\$(\w+)\$/);
  const items = [];
  const names = [];
  let outer = '', inner = null, depth = 0, n = 0;
  for (let i = 0; i < parts.length; i++) {
    const tok = parts[i];
    if (i % 2 === 0) { if (depth) inner += tok; else outer += tok; continue; }
    if (START.test(tok)) { if (depth++ === 0) { outer += '<>'; inner = ''; } else inner += `$${tok}$`; continue; }
    if (END.test(tok)) { if (--depth === 0) items.push(...convert(inner)); else inner += `$${tok}$`; continue; }
    if (depth) inner += `$${tok}$`; else { outer += `{${++n}}`; names.push(tok); }
  }
  return [{ en: outer, type: n ? 'template' : 'string', names }, ...items.filter((x) => x.en)];
}

// Values that are numbers: the plural `#` and names that say so. merge-sweep.js
// lets their rule slots match only digits, so a short template ("{1} tools")
// stays specific.
const NUMERIC = /COUNT|NUM|HOURS|MINS|MINUTES|SECONDS|DAYS|TOTAL|POSITION|PERCENT|INDEX|AMOUNT|STEPS|^N$/i;
const items = new Map();
for (const [id, { message }] of Object.entries(catalog)) {
  for (const variant of expandIcu(message)) {
    for (const it of convert(variant)) {
      if (!/[A-Za-z]{2,}/.test(it.en.replace(/\{\d+\}|<>/g, ''))) continue;
      if (!items.has(it.en)) items.set(it.en, { en: it.en, type: it.type, ids: [], numeric: it.names.map((v) => NUMERIC.test(v)) });
      items.get(it.en).ids.push(id);
    }
  }
}

// Coverage: render each item and see whether the engine changes it.
const dom = new JSDOM('<!doctype html><html><body><div id=root></div></body></html>', { runScripts: 'outside-only' });
const { window } = dom;
const doc = window.document;
window.eval(buildPreloadFragment(loc));
function render(it, asElement) {
  const p = doc.createElement('p');
  const pieces = it.en.split(/(<>|\{\d+\})/);
  for (const piece of pieces) {
    if (!piece) continue;
    if (piece === '<>') { const b = doc.createElement('b'); b.textContent = 'Foo'; p.appendChild(b); continue; }
    const m = /^\{(\d+)\}$/.exec(piece);
    if (m) {
      const v = it.numeric[Number(m[1]) - 1] ? '3' : 'Foo';
      if (asElement) { const c = doc.createElement('code'); c.textContent = v; p.appendChild(c); } else p.appendChild(doc.createTextNode(v));
      continue;
    }
    p.appendChild(doc.createTextNode(piece));
  }
  p.normalize();
  return p;
}

(async () => {
  const root = doc.getElementById('root');
  const cases = [];
  for (const it of items.values()) {
    for (const asElement of it.type === 'template' ? [false, true] : [false]) {
      const p = render(it, asElement);
      root.appendChild(p);
      cases.push({ it, p, before: p.textContent });
    }
  }
  await new Promise((r) => setTimeout(r, 0));
  for (const c of cases) if (c.p.textContent !== c.before) c.it.covered = true;
  window.close();

  const official_ = [...items.values()].filter((it) => !it.covered && it.ids.every(officiallyTranslated)).length;
  const missing = [...items.values()].filter((it) => !it.covered && !it.ids.every(officiallyTranslated));
  const bundle = opts.bundle ? fs.readFileSync(opts.bundle, 'utf8') : '';
  const contextOf = (id) => {
    if (!bundle) return '';
    const at = bundle.indexOf(`getMessage("${id}"`);
    return at < 0 ? '' : bundle.slice(Math.max(0, at - 160), at + 200).replace(/\s+/g, ' ');
  };
  if (opts.resolve) {
    // getMessage("id") becomes "message"; getMessage("id", values) becomes
    // ("message", values), which still parses and keeps the values' code.
    let n = 0;
    const resolved = bundle.replace(/chrome\.i18n\.getMessage\(\s*(["'])(\w+)\1\s*(\)|,)/g, (whole, _q, id, end) => {
      if (!catalog[id]) return whole;
      n++;
      const literal = JSON.stringify(catalog[id].message);
      return end === ')' ? literal : `(${literal},`;
    });
    fs.writeFileSync(opts.resolve, resolved);
    console.log(`resolved ${n} getMessage call(s) into ${opts.resolve}`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const out = missing.map((it) => ({
    en: it.en, type: it.type, id: it.ids[0],
    ...(it.numeric.some(Boolean) ? { numeric: it.numeric } : {}),
    context: contextOf(it.ids[0]),
  }));
  let files = 0;
  for (let i = 0; i < out.length; i += size) {
    fs.writeFileSync(path.join(outDir, `sweep-${++files}.json`), JSON.stringify(out.slice(i, i + size), null, 2) + '\n');
  }
  const t = out.filter((x) => x.type === 'template').length;
  if (fromServer) console.log(`catalogs ${Object.keys(catalogs).join(' ')}; left to the official translations (${official.join(',')}): ${official_}`);
  console.log(`messages ${Object.keys(catalog).length}, items ${items.size}, not translated ${out.length} (strings ${out.length - t}, templates ${t}); ${files} file(s) in ${outDir}`);
})();
