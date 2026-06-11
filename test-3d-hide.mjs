import puppeteer from 'puppeteer';

// 3D hide/unhide test.
// Switches to 3D, picks the first member node, calls sphere3d.hide(),
// asserts the _state entry went to hidden=true / scale=0 / black,
// then calls unhide and asserts restoration.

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
  if (pill) pill.click();
});
await new Promise(r => setTimeout(r, 500));
await page.evaluate(() => {
  const opt = document.querySelector('.setting-option[data-value="sphere3d"]');
  if (opt) opt.click();
});
await new Promise(r => setTimeout(r, 5000));

// Pick first member node, then exercise hide → unhide via the renderer API.
const result = await page.evaluate(async () => {
  const app = window.__app;
  if (!app || !app.sphere3d) return { error: 'app or sphere3d missing' };
  const r = app.sphere3d;
  const member = r.layout.find(n => n.role === 'member');
  if (!member) return { error: 'no member node in layout' };
  const id = member.id;
  const before = {
    hidden: r._state.get(id).hidden,
    scale: r._state.get(id).scale,
    color: r._state.get(id).color,
  };
  r.hide(id);
  // Force a flush so the change is observable immediately
  r.dirty = true;
  if (typeof r._flushUpdates === 'function') r._flushUpdates();
  const mid = {
    hidden: r._state.get(id).hidden,
    scale: r._state.get(id).scale,
    color: r._state.get(id).color,
  };
  r.unhide(id);
  r.dirty = true;
  if (typeof r._flushUpdates === 'function') r._flushUpdates();
  const after = {
    hidden: r._state.get(id).hidden,
    scale: r._state.get(id).scale,
    color: r._state.get(id).color,
  };
  return { id, before, mid, after };
});
console.log('Hide/unhide result:', result);

const ok = result
  && !result.error
  && result.before.hidden === false
  && result.mid.hidden === true
  && result.mid.scale === 0
  && result.mid.color === '#000000'
  && result.after.hidden === false
  && result.after.scale === result.before.scale
  && result.after.color === result.before.color;
console.log(ok ? 'PASS: 3D hide/unhide round-trip works' : 'FAIL: hide/unhide state mismatch');

await browser.close();
process.exit(ok ? 0 : 1);
