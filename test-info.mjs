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

// Sweep for a hit
let hitAt = null;
for (let x = 200; x < 800; x += 20) {
  for (let y = 150; y < 750; y += 20) {
    await page.mouse.move(x, y);
    await new Promise(r => setTimeout(r, 10));
    const c = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
    if (c === 'pointer') {
      hitAt = { x, y };
      break;
    }
  }
  if (hitAt) break;
}
console.log('Found hit at:', hitAt);

// Click and inspect App's internal state
if (hitAt) {
  await page.mouse.click(hitAt.x, hitAt.y);
  await new Promise(r => setTimeout(r, 2000));
  const dump = await page.evaluate(() => {
    const infoSection = document.querySelector('#info-section');
    return {
      layout: document.body.dataset.layout,
      infoHtml: infoSection ? infoSection.innerHTML.slice(0, 500) : 'no info-section',
      infoText: document.querySelector('#info-content')?.textContent?.slice(0, 200) || '',
      searchInputValue: document.querySelector('#search-input')?.value,
    };
  });
  console.log('Dump after click:', dump);
}
await browser.close();
