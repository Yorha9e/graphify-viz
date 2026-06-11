import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('pageerror', e => console.log('[ERR]', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://localhost:8767/graph.html', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 15000));

// Click in 2D (in main canvas area)
let found = null;
for (let x = 200; x < 800 && !found; x += 20) {
  for (let y = 200; y < 800 && !found; y += 20) {
    await page.mouse.move(x, y);
    await new Promise(r => setTimeout(r, 5));
    const c = await page.evaluate(() => document.querySelector('#graph-container canvas')?.style?.cursor || getComputedStyle(document.querySelector('#graph-container canvas')).cursor);
    if (c === 'pointer') found = { x, y };
  }
}
console.log('2D hit:', found);
if (found) {
  await page.mouse.click(found.x, found.y);
  await new Promise(r => setTimeout(r, 1500));
  const dump = await page.evaluate(() => document.querySelector('#info-content')?.textContent?.slice(0, 200) || '');
  console.log('2D info:', dump);
}
await browser.close();
