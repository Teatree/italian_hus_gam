// Translate the clues ("facts") of one house, or of many, into Italian and Spanish.
//
//   node scripts/translate-hints.mjs src/properties/2026_12/02_12_26     # one house
//   node scripts/translate-hints.mjs --all                               # every house
//   node scripts/translate-hints.mjs --month 2026_11                     # one month folder
//   add --force to redo clues that already have translations
//   add --dry-run to print what would change without writing
//
// Only clues that are still missing a language are touched, so it is safe to run again and
// again. A clue written as plain text ("Private Garden") becomes
//   { "en": "Private Garden", "it": "Giardino privato", "es": "Jardín privado" }
// If you change the English of a clue that is already translated, either write it back as
// plain text or delete its "it"/"es", then run this again (or run it with --force).
//
// The double-click versions are translate-hints.bat (every house) at the repo root and
// 5_translate.bat in a house folder (4_translate.bat in November 2026), that house only. How the words are chosen is in
// scripts/translate.mjs; it needs the local AI server for anything that isn't a standard clue.

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OLLAMA_URL, TRANSLATE_MODEL, serializeConfig, translateFacts } from './translate.mjs';
import { printAiServerHelp } from './ai-server-help.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const force = args.includes('--force');
const dryRun = args.includes('--dry-run');
const all = args.includes('--all');
const month = args.includes('--month') ? args[args.indexOf('--month') + 1] : null;
const folderArg = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--month');

async function propertyFolders(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    if ((await readdir(full)).includes('config.json')) out.push(full);
    else out.push(...(await propertyFolders(full)));
  }
  return out.sort();
}

async function main() {
  let folders;
  if (all) folders = await propertyFolders(join(ROOT, 'src', 'properties'));
  else if (month) folders = await propertyFolders(join(ROOT, 'src', 'properties', month));
  else if (folderArg) folders = [resolve(folderArg.replace(/"/g, '').trim())];
  else {
    console.error('Usage: node scripts/translate-hints.mjs <property-folder> | --all | --month YYYY_MM  [--force] [--dry-run]');
    process.exit(1);
  }
  console.log(`Translating clues into Italian and Spanish (model ${TRANSLATE_MODEL} at ${OLLAMA_URL}).\n`);

  let changed = 0;
  let waiting = 0;
  let failure = null; // the last kind of AI server failure, for the advice at the end
  for (const folder of folders) {
    const path = join(folder, 'config.json');
    const cfg = JSON.parse(await readFile(path, 'utf8'));
    if (!Array.isArray(cfg.facts)) continue;
    const before = JSON.stringify(cfg.facts);
    const result = await translateFacts(cfg.facts, { force });
    if (result.errorKind) failure = result.errorKind;
    const after = JSON.stringify(result.facts);
    const slug = basename(folder);
    if (after === before) {
      if (result.pending) console.log(`  ${slug}  ${result.pending} line(s) still to do${result.error ? ` (${result.error})` : ''}`);
      waiting += result.pending;
      continue;
    }
    changed++;
    waiting += result.pending;
    console.log(`  ${slug}  ${result.filled} line(s) filled${result.fromModel ? `, ${result.fromModel} by the model` : ''}${result.pending ? `, ${result.pending} still to do` : ''}${result.error ? ` (${result.error})` : ''}`);
    for (const f of result.facts) {
      if (typeof f === 'string') console.log(`      ${f}   (English only)`);
      else console.log(`      ${f.en}\n        it: ${f.it ?? '-'}\n        es: ${f.es ?? '-'}`);
    }
    if (!dryRun) await writeFile(path, serializeConfig({ ...cfg, facts: result.facts }));
  }
  console.log(`\n${dryRun ? 'Would change' : 'Changed'} ${changed} house(s).${waiting ? ` ${waiting} line(s) still need a translation.` : ''}`);
  if (failure) {
    printAiServerHelp(failure, { url: OLLAMA_URL, model: TRANSLATE_MODEL });
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
