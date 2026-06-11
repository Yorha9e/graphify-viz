import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('console', m => console.log(`[${m.type()}]`, m.text()));
page.on('pageerror', e => console.log('[ERR]', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://localhost:8767/graph.html', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 25000));

await page.evaluate(() => {
  document.querySelector('.setting-pill[data-setting="layout"]').click();
});
await new Promise(r => setTimeout(r, 500));
await page.evaluate(() => {
  document.querySelector('.setting-option[data-value="sphere3d"]').click();
});
await new Promise(r => setTimeout(r, 5000));

// Sweep to find a hit
let hitAt = null;
for (let x = 200; x < 800; x += 20) {
  for (let y = 150; y < 750; y += 20) {
    await page.mouse.move(x, y);
    await new Promise(r => setTimeout(r, 5));
    const c = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
    if (c === 'pointer') { hitAt = { x, y }; break; }
  }
  if (hitAt) break;
}
console.log('>>> Hit at:', hitAt);
await page.mouse.click(hitAt.x, hitAt.y);
await new Promise(r => setTimeout(r, 2000));
const dump = await page.evaluate(() => document.querySelector('#info-content')?.textContent?.slice(0, 200) || '');
console.log('>>> Info:', dump);
await browser.close();
