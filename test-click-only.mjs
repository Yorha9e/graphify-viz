import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('console', m => {
  if (m.text().includes('[3D') || m.text().includes('FAIL')) console.log(`  ${m.text()}`);
});
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://localhost:8767/graph.html', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 25000));

await page.evaluate(() => document.querySelector('.setting-pill[data-setting="layout"]').click());
await new Promise(r => setTimeout(r, 500));
await page.evaluate(() => document.querySelector('.setting-option[data-value="sphere3d"]').click());
await new Promise(r => setTimeout(r, 5000));

// Move to a known hit then click
await page.mouse.move(125, 110);
await new Promise(r => setTimeout(r, 200));
await page.mouse.click(125, 110);
await new Promise(r => setTimeout(r, 2000));
const dump = await page.evaluate(() => ({
  info: document.querySelector('#info-content')?.textContent?.slice(0, 200) || '',
}));
console.log('Info after click:', dump);
await page.screenshot({ path: 'D:/vscode/graphify-viz/test-click-only.png' });
await browser.close();
