/* Loads the pure core of the contact sheet into Node.

   The page is still one HTML file (ifsandwhats.md §6 phase 0, splitting it,
   hasn't happened), so ../testbed-rows.js's sliceCore() cuts the script out
   between the TOWER CORE (pure) BEGIN and END marker lines and evaluates it
   as a function body that returns every top-level name. block-showroom did
   the same before its Phase 2 (see its test/load-core.js). The slice must
   stay free of DOM and gl at load time; the page says so at the BEGIN
   marker. stream-viewer.html does the same over fetch(). */
import { readFileSync } from 'node:fs';
import { sliceCore } from '../testbed-rows.js';

// TESTBED_PAGE points the tests at another copy of the page (the mutation
// checks in docs/lockstep-verification.md use it).
export const PAGE = new URL(`../${process.env.TESTBED_PAGE || 'sol-v4-tower-contact-sheet.html'}`, import.meta.url);

export function loadCore(page = PAGE){
  return sliceCore(readFileSync(page, 'utf8'), String(page));
}
