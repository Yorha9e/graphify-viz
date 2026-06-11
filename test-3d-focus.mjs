import puppeteer from 'puppeteer';

// 3D focusNode test.
// Switches to 3D, captures initial camera.position, calls focusNode()
// on a non-god hub (or a member with non-zero position), waits for the
// GSAP tween to settle, then asserts camera.position and
// controls.target have moved toward the node.

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('pageerror', e => console.log('[ERR]', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://127.0.0.1:8767/graph.html', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 25000));

await page.evaluate(() => {
  const pill = document.querySelector('.setting-pill[data-setting="layout"]');
  if (pill) pill.click();
});
await new Promise(r => setTimeout(r, 500));
await page.evaluate(() => {
  const opt = document.querySelector('.setting-option[data-value="sphere3d"]');
  if (opt) opt.click();
});
await new Promise(r => setTimeout(r, 5000));

// Initial camera state
const before = await page.evaluate(() => {
  const app = window.__app;
  const r = app.sphere3d;
  return {
    cam: { x: r.camera.position.x, y: r.camera.position.y, z: r.camera.position.z },
    target: { x: r.controls.target.x, y: r.controls.target.y, z: r.controls.target.z },
  };
});
console.log('Camera before focus:', before);

// Pick a hub node with non-trivial position
const target = await page.evaluate(() => {
  const app = window.__app;
  const r = app.sphere3d;
  const hub = r.layout.find(n => n.role === 'community_hub' && (n.x !== 0 || n.y !== 0 || n.z !== 0));
  if (!hub) return null;
  r.focusNode(hub.id);
  return { id: hub.id, x: hub.x, y: hub.y, z: hub.z };
});
console.log('Focus target node:', target);

// Wait for the 0.9s tween to finish (with a bit of buffer)
await new Promise(r => setTimeout(r, 1500));

const after = await page.evaluate(() => {
  const app = window.__app;
  const r = app.sphere3d;
  return {
    cam: { x: r.camera.position.x, y: r.camera.position.y, z: r.camera.position.z },
    target: { x: r.controls.target.x, y: r.controls.target.y, z: r.controls.target.z },
  };
});
console.log('Camera after focus:', after);

const dist = Math.hypot(after.cam.x - before.cam.x, after.cam.y - before.cam.y, after.cam.z - before.cam.z);
const targetDist = Math.hypot(after.target.x - target.x, after.target.y - target.y, after.target.z - target.z);
const ok = target
  && dist > 0.1
  && targetDist < 0.1; // controls.target snapped onto the node
console.log(`camera moved ${dist.toFixed(3)} units, target offset from node = ${targetDist.toFixed(3)}`);
console.log(ok ? 'PASS: 3D focusNode moves camera and target to node' : 'FAIL: focusNode did not move camera as expected');

await page.screenshot({ path: 'D:/vscode/graphify-viz/test-3d-focus.png' });
await browser.close();
process.exit(ok ? 0 : 1);
