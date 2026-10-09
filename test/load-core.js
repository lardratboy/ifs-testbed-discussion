/* Loads the pure core of the contact sheet into Node.

   The page is still one HTML file (ifsandwhats.md §6 phase 0, splitting it,
   hasn't happened), so this slices the script between the two marker lines

     /* ================== TOWER CORE (pure) BEGIN ...
     /* ================== TOWER CORE (pure) END ...

   and evaluates it as a function body that returns every top-level name.
   block-showroom did the same before its Phase 2 (see its test/load-core.js).
   The slice must stay free of DOM and gl at load time; the page says so at
   the BEGIN marker. */
import { readFileSync } from 'node:fs';

// TESTBED_PAGE points the tests at another copy of the page (the mutation
// checks in docs/lockstep-verification.md use it).
export const PAGE = new URL(`../${process.env.TESTBED_PAGE || 'sol-v4-tower-contact-sheet.html'}`, import.meta.url);

const BEGIN = '/* ================== TOWER CORE (pure) BEGIN';
const END = '/* ================== TOWER CORE (pure) END';

export function loadCore(page = PAGE){
  const html = readFileSync(page, 'utf8');
  const a = html.indexOf(BEGIN), b = html.indexOf(END);
  if (a < 0 || b < 0 || b < a) throw new Error(`core markers not found in ${page}`);
  const src = html.slice(a, b);
  // Top-level declarations start at column 0; comma-continued consts
  // (`const RADIX = 4, DIGITS = 64`) contribute their later names too.
  const names = new Set();
  for (const m of src.matchAll(/^(?:function\*?|class|const|let)\s+(\w+)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^const\s+[^\n]*?,\s*(\w+)\s*=/gm)) names.add(m[1]);
  return new Function(`"use strict";\n${src}\nreturn { ${[...names].join(', ')} };`)();
}
