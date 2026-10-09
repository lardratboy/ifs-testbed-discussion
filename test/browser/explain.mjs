/* Ad-hoc: run towerSelftest in headless Chrome and print a report, or explain
   its first bad / truncated entries. Not a test; a reading aid.
     node test/browser/explain.mjs '{"kind":"trace","axes":[5],"full":false}'
   TESTBED_PAGE picks the page, as in lockstep.test.js. */
import { findChrome, serveStatic, launchChrome, loadSheet } from './harness.js';

const opts = process.argv[2] || '{}';
const PAGE = process.env.TESTBED_PAGE || 'sol-v4-tower-contact-sheet.html';
const server = await serveStatic(), browser = await launchChrome(findChrome());
try {
  await loadSheet(browser.session, `${server.origin}/${PAGE}`);
  const r = await browser.session.evaluate(`towerSelftest(${opts})`);
  console.log(JSON.stringify({ ...r, classify: { ...r.classify, first: r.classify.first.length },
    trace: { ...r.trace, first: r.trace.first.length, firstTruncated: r.trace.firstTruncated.length } }, null, 1));
  for (const e of [...r.classify.first.slice(0, 2), ...r.trace.first.slice(0, 3), ...(r.trace.firstTruncated || []).slice(0, 2)])
    console.log(JSON.stringify(await browser.session.evaluate(`towerSelftest.explain(${JSON.stringify(e)})`), null, 1));
} finally {
  await browser.close(); await server.close();
}
