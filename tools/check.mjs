// Static checks for the demo, no dependencies: node tools/check.mjs  (exit code 1 on any problem)
// What a broken refactor or a bad data edit would otherwise only show as a blank page in the browser:
//   1. every JS file parses (as an ES module)
//   2. every relative import resolves to a file that exports the imported names; bare imports are covered
//      by the importmap in the HTML pages
//   3. every local file the HTML pages reference exists
//   4. the material data (js/materials.js) is complete: photos exist and map to a category, colours per theme
// It does not run the demo: GPU, interaction and fps are checked in the browser (see AGENTS.md).
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const problems = [];
const fail = (where, what) => problems.push(`${relative(root, where)}: ${what}`);
const walk = dir => readdirSync(dir).flatMap(f => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
});
const files = [...walk(join(root, 'js')), join(root, 'sw.js')];

// the importmap's prefixes (index.html and ledwall.html must agree)
const pages = ['index.html', 'ledwall.html'].map(f => join(root, f));
const maps = pages.map(p => JSON.parse(readFileSync(p, 'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports);
if (JSON.stringify(maps[0]) !== JSON.stringify(maps[1])) fail(pages[1], 'importmap differs from index.html');
const bare = Object.keys(maps[0]);

// names a module exports (declarations and export lists; enough for this codebase's style)
const exportsOf = src => new Set([
  ...[...src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/g)].map(m => m[1]),
  ...[...src.matchAll(/export\s*\{([^}]*)\}/g)].flatMap(m => m[1].split(',').map(s => s.trim().split(/\s+as\s+/).pop()).filter(Boolean)),
]);

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  // 1. syntax
  const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8' });
  if (r.status !== 0) { fail(file, 'syntax error\n' + r.stderr.split('\n').slice(0, 4).join('\n')); continue; }
  // 2. imports: static (import … from '…', import '…') and dynamic (import('…'))
  const imports = [
    ...[...src.matchAll(/import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g)].map(m => ({ names: m[1], spec: m[2] })),
    ...[...src.matchAll(/import\s+['"]([^'"]+)['"]/g)].map(m => ({ names: '', spec: m[1] })),
    ...[...src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => ({ names: '', spec: m[1] })),
  ];
  for (const { names, spec } of imports) {
    if (!spec.startsWith('.')) {
      if (!bare.some(b => spec === b || (b.endsWith('/') && spec.startsWith(b)))) fail(file, `"${spec}" is not in the importmap`);
      continue;
    }
    const target = resolve(dirname(file), spec);
    if (!existsSync(target)) { fail(file, `imports ${spec}: no such file`); continue; }
    const named = names.match(/\{([^}]*)\}/)?.[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean) ?? [];
    const has = exportsOf(readFileSync(target, 'utf8'));
    for (const n of named) if (!has.has(n)) fail(file, `imports { ${n} } from ${spec}, which doesn't export it`);
  }
}

// 3. files the pages load
for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  for (const [, ref] of html.matchAll(/(?:src|href)="([^"#?]+)"/g))
    if (!/^(https?:)?\/\//.test(ref) && !existsSync(join(root, ref))) fail(page, `references ${ref}: no such file`);
}

// 4. material data
const { CATEGORIES, PHOTOS } = await import(pathToFileURL(join(root, 'js/materials.js')));
const themes = ['dark', 'light'];
for (const c of CATEGORIES) {
  if (!c.items?.length) fail(join(root, 'js/materials.js'), `category "${c.name}" has no items`);
  for (const t of themes) if (!/^#[0-9a-f]{6}$/i.test(c.colors?.[t] ?? '')) fail(join(root, 'js/materials.js'), `category "${c.name}" has no ${t} colour`);
  if (!c.bell?.partials?.length) fail(join(root, 'js/materials.js'), `category "${c.name}" has no bell`);
}
for (const p of PHOTOS) {
  if (!existsSync(join(root, p.file))) fail(join(root, 'js/materials.js'), `photo ${p.file}: no such file`);
  if (!(p.cat >= 0)) fail(join(root, 'js/materials.js'), `photo ${p.file} maps to no category`);
}

if (problems.length) { console.error(problems.map(p => '✗ ' + p).join('\n')); process.exit(1); }
console.log(`✓ ${files.length} modules parse and their imports resolve · ${pages.length} pages · ${CATEGORIES.length} categories, ${PHOTOS.length} photos`);
