/* Ad-hoc: screenshot every axis of a contact-sheet page into docs/images/,
   and read the HUD's fps. A reading aid, not a test.
     node test/browser/shots.mjs sol-v4-tower-contact-sheet.html v4
   Software GL (SwiftShader) fps only compares pages with each other. */
import { writeFileSync } from 'node:fs';
import { findChrome, serveStatic, launchChrome } from './harness.js';

const [page = 'sol-v4-tower-contact-sheet.html', tag = 'v4'] = process.argv.slice(2);
const server = await serveStatic(), browser = await launchChrome(findChrome());
const s = browser.session, sleep = ms => new Promise(r => setTimeout(r, ms));
const key = async k => { for (const type of ['keyDown', 'keyUp']) await s.send('Input.dispatchKeyEvent', { type, key: k, text: type === 'keyDown' ? k : undefined }); };
try {
  await s.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 760, deviceScaleFactor: 1, mobile: false });
  await s.send('Page.navigate', { url: `${server.origin}/${page}` });
  await s.waitFor(`document.getElementById('hud').innerText.includes('fps')`);
  await key(' ');                                   // hold the orbit so shots are comparable
  for (let a = 0; a < 6; a++){
    await sleep(2500);
    const hud = await s.evaluate(`document.getElementById('hud').innerText`);
    const axis = /axis\s+(.+?)\s{2,}/.exec(hud)?.[1], fps = /(\d+) fps/.exec(hud)?.[1];
    const { data } = await s.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(new URL(`../../docs/images/${tag}-axis${a}.png`, import.meta.url), Buffer.from(data, 'base64'));
    console.log(`${tag} axis ${a} (${axis}): ${fps} fps`);
    await key('a');
  }
} finally { await browser.close(); await server.close(); }
