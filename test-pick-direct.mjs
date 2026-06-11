import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('pageerror', e => console.log('[ERR]', e.message));
page.on('console', m => {
  if (m.type() === 'error' && !m.text().includes('Failed to load')) console.log('CONSOLE-ERR:', m.text());
});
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

// Inject a hook to log all canvas pointer events
await page.evaluate(() => {
  const canvas = document.querySelector('#graph-container-3d canvas');
  ['pointerdown', 'click', 'pointerup', 'mousedown', 'mouseup'].forEach(ev => {
    canvas.addEventListener(ev, e => {
      console.log(`[trace] ${ev} at (${e.clientX},${e.clientY}) button=${e.button}`);
    }, true);
  });
});

// Now click — check console for trace
await page.mouse.move(300, 270);
await new Promise(r => setTimeout(r, 200));
await page.mouse.click(300, 270);
await new Promise(r => setTimeout(r, 2000));

const dump = await page.evaluate(() => ({
  info: document.querySelector('#info-content')?.textContent?.slice(0, 200) || '',
  legendCount: document.querySelectorAll('.legend-item').length,
}));
console.log('Final:', dump);
await browser.close();
