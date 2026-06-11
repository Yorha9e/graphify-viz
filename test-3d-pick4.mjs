import puppeteer from 'puppeteer';
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('pageerror', e => console.log('[ERR]', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://127.0.0.1:8767/graph.html', { waitUntil: 'domcontentloaded' });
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

// Sweep for first hit
let hitAt = null;
for (let x = 200; x < 800; x += 20) {
  for (let y = 150; y < 750; y += 20) {
    await page.mouse.move(x, y);
    await new Promise(r => setTimeout(r, 5));
    const c = await page.evaluate(() => document.querySelector('#graph-container-3d').style.cursor);
    if (c === 'pointer') {
      hitAt = { x, y };
      break;
    }
  }
  if (hitAt) break;
}
console.log('Hit at:', hitAt);

if (hitAt) {
  // Inject a tracer that logs all 3D click invocations
  await page.evaluate(() => {
    // Hook the canvas pointerdown to inspect what we get
    const canvas = document.querySelector('#graph-container-3d canvas');
    canvas.addEventListener('pointerdown', (e) => {
      console.log('[3D pointerdown]', e.clientX, e.clientY, e.button);
    }, true);
  });
  await page.mouse.click(hitAt.x, hitAt.y);
  await new Promise(r => setTimeout(r, 2000));
  const dump = await page.evaluate(() => ({
    info: document.querySelector('#info-content')?.textContent?.slice(0, 200) || '',
  }));
  console.log('After click info:', dump);
}
await browser.close();
