import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('console', m => {
  if (m.text().includes('[3D')) console.log(`  ${m.text()}`);
});
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://localhost:8767/graph.html', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 25000));

await page.evaluate(() => document.querySelector('.setting-pill[data-setting="layout"]').click());
await new Promise(r => setTimeout(r, 500));
await page.evaluate(() => document.querySelector('.setting-option[data-value="sphere3d"]').click());
await new Promise(r => setTimeout(r, 5000));

// Aggressive sweep
let found = [];
for (let x = 50; x < 1050 && found.length < 3; x += 15) {
  for (let y = 50; y < 850 && found.length < 3; y += 15) {
    await page.mouse.move(x, y);
    await new Promise(r => setTimeout(r, 3));
    const c = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
    if (c === 'pointer') {
      found.push({ x, y });
      // Click one
      if (found.length === 1) {
        await page.mouse.click(x, y);
        await new Promise(r => setTimeout(r, 1500));
      }
    }
  }
}
console.log('Found hits:', found);
const final = await page.evaluate(() => ({
  info: document.querySelector('#info-content')?.textContent?.slice(0, 200) || '',
}));
console.log('Info:', final);
await browser.close();
