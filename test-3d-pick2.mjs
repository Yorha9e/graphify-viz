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

// Switch to 3D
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

// Test hover — move mouse over various positions and report which one
// triggers cursor change
const result = await page.evaluate(() => {
  const positions = [
    { name: 'center', x: 535, y: 450 },
    { name: 'slightly-left', x: 480, y: 450 },
    { name: 'slightly-up', x: 535, y: 400 },
    { name: 'upper-left', x: 420, y: 380 },
    { name: 'right-mid', x: 600, y: 450 },
  ];
  return new Promise(async (resolve) => {
    const results = [];
    for (const p of positions) {
      const evt = new PointerEvent('pointermove', {
        bubbles: true,
        clientX: p.x,
        clientY: p.y,
        pointerType: 'mouse',
      });
      document.querySelector('#graph-container-3d canvas').dispatchEvent(evt);
      await new Promise(r => setTimeout(r, 100));
      const cursor = document.querySelector('#graph-container-3d').style.cursor;
      results.push({ ...p, cursor });
    }
    resolve(results);
  });
});
console.log('Hover results:');
result.forEach(r => console.log('  ', r.name, '-> cursor:', r.cursor));

// Click the center
await page.mouse.click(535, 450);
await new Promise(r => setTimeout(r, 1000));

const state = await page.evaluate(() => {
  return {
    info: document.querySelector('#info-content')?.textContent?.replace(/\s+/g, ' ').slice(0, 200) || '',
    legendSelectAll: !!document.querySelector('.setting-pill.is-default'),
  };
});
console.log('After click center:', state);
await page.screenshot({ path: 'D:/vscode/graphify-viz/test-3d-pick2.png' });
await browser.close();
