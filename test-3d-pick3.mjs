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

// Use real mouse (not dispatchEvent) and wait for raycaster
await page.mouse.move(400, 400);
await new Promise(r => setTimeout(r, 500));
const c1 = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
console.log('Cursor at (400,400):', c1);

await page.mouse.move(535, 450);  // near center god
await new Promise(r => setTimeout(r, 500));
const c2 = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
console.log('Cursor at (535,450):', c2);

await page.mouse.click(535, 450);
await new Promise(r => setTimeout(r, 1500));
const state = await page.evaluate(() => ({
  info: document.querySelector('#info-content')?.textContent?.replace(/\s+/g, ' ').slice(0, 200) || '',
}));
console.log('Info after click center:', state);

await page.screenshot({ path: 'D:/vscode/graphify-viz/test-3d-pick3.png' });
await browser.close();
