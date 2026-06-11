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
await new Promise(r => setTimeout(r, 600));
await page.evaluate(() => {
  const opt = document.querySelector('.setting-option[data-value="sphere3d"]');
  if (opt) opt.click();
});
await new Promise(r => setTimeout(r, 5000));

await page.mouse.click(550, 450);
await new Promise(r => setTimeout(r, 1000));

const state = await page.evaluate(() => {
  const info = document.querySelector('#info-content')?.textContent || '';
  return {
    layout: document.body.dataset.layout,
    infoPanel: info.replace(/\s+/g, ' ').slice(0, 200),
    canvasExists: !!document.querySelector('#graph-container-3d canvas'),
  };
});
console.log('After click center:', state);
await page.screenshot({ path: 'D:/vscode/graphify-viz/test-3d-pick.png' });
await browser.close();
