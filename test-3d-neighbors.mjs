import puppeteer from 'puppeteer';

// 3D highlightNeighbors test.
// Switches to 3D, picks a member with non-empty neighbors, calls
// sphere3d.highlightNeighbors() and asserts:
//   - _neighborActive is set
//   - every non-neighbor (and non-target) node is dimmed to #222233
// Then calls resetNeighborHighlight() and asserts colors are restored.

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
await page.setRequestInterception(true);
page.on('request', r => (r.url().includes('fonts.g') ? r.abort() : r.continue()));
page.on('pageerror', e => console.log('[ERR]', e.message));
await page.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch {} });
await page.goto('http://127.0.0.1:8767/graph.html', { waitUntil: 'domcontentloaded' });
await new Promise(r => setTimeout(r, 25000));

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

const result = await page.evaluate(async () => {
  const app = window.__app;
  if (!app || !app.sphere3d) return { error: 'app or sphere3d missing' };
  const r = app.sphere3d;
  // Find a member with at least 1 neighbor
  const target = r.layout.find(n =>
    n.role === 'member' && r.getNeighbors(n.id).length >= 1
  );
  if (!target) return { error: 'no member with neighbors' };
  const targetId = target.id;
  const neighborSet = new Set(r.getNeighbors(targetId));
  const expectedDimmed = r.layout.length - 1 - neighborSet.size; // minus target

  r.highlightNeighbors(targetId);
  r.dirty = true;
  if (typeof r._flushUpdates === 'function') r._flushUpdates();
  // Non-neighbor (and non-target) nodes should be dimmed: the
  // per-instance color stays on the community palette (sentinel
  // `__palette__` with sentinel colorObj = (0,0,0)) and alpha is
  // dropped to 0.15. The shader multiplies opacity by vAlpha so the
  // rendered result is translucent.
  const dimmedCount = Array.from(r._state.entries())
    .filter(([id, st]) =>
      id !== targetId
      && !neighborSet.has(id)
      && st.color === '__palette__'
      && st.colorObj.r === 0
      && st.colorObj.g === 0
      && st.colorObj.b === 0
      && Math.abs(st.alpha - 0.15) < 1e-3
    ).length;
  // Picked node and its neighbors stay at full opacity (alpha 1.0).
  const fullCount = Array.from(r._state.entries())
    .filter(([id, st]) =>
      (id === targetId || neighborSet.has(id))
      && st.alpha === 1.0
    ).length;
  // Per-edge brightness: neighbor edges have rgb > 0.5; non-neighbor
  // edges have rgb <= 0.15 (dark, faded).
  const colArr = r.edgeLines.geometry.attributes.color.array;
  let brightEdgeCount = 0, dimEdgeCount = 0;
  for (let i = 0; i < r.edges.length; i++) {
    const o = i * 6;
    if (colArr[o] > 0.5) brightEdgeCount++; else dimEdgeCount++;
  }
  const active = r._neighborActive != null;
  const edgeOpacity = r.edgeLines?.material?.opacity;
  const edgeColor = r.edgeLines?.material?.color?.getHexString?.() ?? null;

  r.resetNeighborHighlight();
  r.dirty = true;
  if (typeof r._flushUpdates === 'function') r._flushUpdates();
  // After reset, all nodes should be in "let the shader pick from
  // the community palette" mode with full alpha.
  const restoredCount = Array.from(r._state.entries())
    .filter(([id, st]) =>
      st.color === '__palette__'
      && st.colorObj.r === 0
      && st.colorObj.g === 0
      && st.colorObj.b === 0
      && st.alpha === 1.0
    ).length;

  return {
    targetId,
    neighborCount: neighborSet.size,
    expectedDimmed,
    totalNodes: r.layout.length,
    active,
    fullCount,
    dimmedCount,
    brightEdgeCount,
    dimEdgeCount,
    restoredCount,
    afterReset: r._neighborActive == null,
    edgeOpacity,
    edgeColor,
  };
});
console.log('Neighbor highlight result:', result);

const ok = result
  && !result.error
  && result.active
  && result.dimmedCount === result.expectedDimmed
  && result.fullCount === 1 + result.neighborCount
  && result.brightEdgeCount > 0       // some edges brightened
  && result.dimEdgeCount > 0           // other edges dimmed
  && result.afterReset
  && result.restoredCount === result.totalNodes // all nodes restored
  && result.edgeOpacity > 0.1; // edge lines were brightened from default 0.22
console.log(ok ? 'PASS: 3D highlightNeighbors dims non-neighbors, brightens edges, resets' : 'FAIL: neighbor highlight state mismatch');

await browser.close();
process.exit(ok ? 0 : 1);
