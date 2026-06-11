import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('pageerror', e => console.log('[ERR]', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://localhost:8767/graph.html', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 25000));

await page.evaluate(() => {
  const pill = document.querySelector('.setting-pill[data-setting="layout"]');
  pill.click();
});
await new Promise(r => setTimeout(r, 500));
await page.evaluate(() => {
  const opt = document.querySelector('.setting-option[data-value="sphere3d"]');
  if (opt) opt.click();
});
await new Promise(r => setTimeout(r, 5000));

// Force highlight from JS and verify it visually changes color
const result = await page.evaluate(() => {
  // Try to find the sphere3d instance via App
  const sidebar = document.getElementById('sidebar');
  // The highlight method is called from App's onNodeClick; let's
  // verify by calling it directly via the global sphere3d if exposed.
  // For now, dispatch a real mousedown/click event at the god position
  // and read the resulting state.

  // Sweep through positions to find one that picks
  const canvas = document.querySelector('#graph-container-3d canvas');
  if (!canvas) return { error: 'no canvas' };
  const rect = canvas.getBoundingClientRect();
  return {
    canvasRect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
  };
});
console.log('Canvas rect:', result);

// Try clicking at many positions to find a hit
let foundHit = false;
for (let x = 100; x < 700; x += 30) {
  for (let y = 100; y < 800; y += 30) {
    await page.mouse.move(x, y);
    await new Promise(r => setTimeout(r, 20));
    const c = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
    if (c === 'pointer') {
      console.log('Hit at:', x, y);
      await page.mouse.click(x, y);
      await new Promise(r => setTimeout(r, 1500));
      const state = await page.evaluate(() => ({
        info: document.querySelector('#info-content')?.textContent?.replace(/\s+/g, ' ').slice(0, 200) || '',
      }));
      console.log('After click hit:', state);
      foundHit = true;
      break;
    }
  }
  if (foundHit) break;
}

if (!foundHit) console.log('No hit found in sweep');

await page.screenshot({ path: 'D:/vscode/graphify-viz/test-debug-pick.png' });
await browser.close();
