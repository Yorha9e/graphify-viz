import puppeteer from 'puppeteer';

// 3D right-click context menu test.
// Switches to 3D, finds a hoverable node via cursor sweep, right-clicks,
// then asserts the ContextMenu element is visible and has the 4 items.

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('pageerror', e => console.log('[ERR]', e.message));
page.on('console', m => {
  if (m.type() === 'error' && !m.text().includes('Failed to load')) {
    console.log('CONSOLE-ERR:', m.text());
  }
});
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://127.0.0.1:8767/graph.html', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 25000));

// Switch to 3D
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

// Sweep for first hit (use a real mouse so OrbitControls + pointerdown work)
let hitAt = null;
for (let x = 200; x < 800 && !hitAt; x += 20) {
  for (let y = 150; y < 750 && !hitAt; y += 20) {
    await page.mouse.move(x, y);
    await new Promise(r => setTimeout(r, 5));
    const c = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
    if (c === 'pointer') hitAt = { x, y };
  }
}
console.log('Hit at:', hitAt);

if (!hitAt) {
  console.log('FAIL: no hoverable node found');
  await browser.close();
  process.exit(1);
}

// Right-click and check the context menu shows up.
await page.mouse.click(hitAt.x, hitAt.y, { button: 'right' });
await new Promise(r => setTimeout(r, 600));

const result = await page.evaluate(() => {
  const menu = document.querySelector('#context-menu, .context-menu');
  const items = menu ? Array.from(menu.querySelectorAll('.ctx-item, [data-action]')) : [];
  return {
    layout: document.body.dataset.layout,
    menuVisible: !!menu && getComputedStyle(menu).display !== 'none' && getComputedStyle(menu).visibility !== 'hidden',
    actions: items.map(i => i.dataset?.action || i.textContent.trim().slice(0, 20)),
  };
});
console.log('Right-click result:', result);

const ok = result.layout === 'sphere3d'
  && result.menuVisible
  && result.actions.length >= 4
  && ['focus', 'explain', 'neighbors', 'hide'].every(a => result.actions.includes(a));
console.log(ok ? 'PASS: 3D right-click shows context menu with 4 items' : 'FAIL: context menu missing or incomplete');

await page.screenshot({ path: 'D:/vscode/graphify-viz/test-3d-rightclick.png' });
await browser.close();
process.exit(ok ? 0 : 1);
