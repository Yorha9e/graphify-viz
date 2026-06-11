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

await page.evaluate(() => document.querySelector('.setting-pill[data-setting="layout"]').click());
await new Promise(r => setTimeout(r, 500));
await page.evaluate(() => document.querySelector('.setting-option[data-value="sphere3d"]').click());
await new Promise(r => setTimeout(r, 5000));

// Find a known-good hit position
let hitAt = null;
for (let x = 50; x < 1050 && !hitAt; x += 15) {
  for (let y = 50; y < 850 && !hitAt; y += 15) {
    await page.mouse.move(x, y);
    await new Promise(r => setTimeout(r, 3));
    const c = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
    if (c === 'pointer') hitAt = { x, y };
  }
}
console.log('Hit at:', hitAt);

if (hitAt) {
  await page.mouse.click(hitAt.x, hitAt.y);
  await new Promise(r => setTimeout(r, 2000));
  const dump = await page.evaluate(() => ({
    info: document.querySelector('#info-content')?.textContent?.replace(/\s+/g, ' ').slice(0, 300) || '',
  }));
  console.log('Info after click:', dump);
  await page.screenshot({ path: 'D:/vscode/graphify-viz/test-click-final.png' });
}
await browser.close();
