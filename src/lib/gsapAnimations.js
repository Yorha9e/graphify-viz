// GSAP is loaded as a UMD global via <script> tag in index.html.
// This keeps the dist/ portable (no node_modules required when shipped
// inside the Python package).
const gsap = window.gsap;
if (!gsap) throw new Error('GSAP not loaded — check the <script> tag in index.html');

/* ============================================================
   Graphify Viz — GSAP Animation Design System
   ============================================================ */

/**
 * Fade out loading screen with a gentle blur dissolve.
 */
export function animateLoadingOut(el) {
  return gsap.to(el, {
    opacity: 0,
    filter: 'blur(8px)',
    duration: 0.7,
    ease: 'power2.inOut',
    onComplete: () => el.classList.add('hidden'),
  });
}

/**
 * Staggered node entrance: each node blooms from 0 with an elastic pop.
 * Uses GSAP to tween proxy values, flushing to vis DataSet on each frame.
 */
export function animateNodeEntrance(network, nodesDS, onComplete) {
  const ids = nodesDS.getIds();
  const originals = new Map();

  // Capture original sizes and reset to 0
  ids.forEach((id) => {
    const n = nodesDS.get(id);
    originals.set(id, n.size);
  });
  nodesDS.update(ids.map((id) => ({ id, size: 0 })));

  // Create proxy objects for GSAP to tween
  const proxies = ids.map((id) => ({ id, size: 0, target: originals.get(id) }));

  gsap.to(proxies, {
    size: (i) => proxies[i].target,
    duration: 0.8,
    stagger: {
      each: 0.008,
      from: 'random',
    },
    ease: 'back.out(1.6)',
    onUpdate() {
      // Batch update every 3 frames to keep vis-network performant
      const batch = proxies
        .filter((p) => p.size > 0)
        .map((p) => ({ id: p.id, size: parseFloat(p.size.toFixed(2)) }));
      if (batch.length) nodesDS.update(batch);
    },
    onComplete() {
      // Ensure final sizes are exact
      nodesDS.update(ids.map((id) => ({ id, size: originals.get(id) })));
      if (onComplete) onComplete();
    },
  });
}

/**
 * Hierarchical level-by-level entrance animation.
 *
 * Animates nodes grouped by ring/level — god first, then ring 1, ring 2, etc.
 * Uses proxy batching pattern to avoid hammering vis DataSet.
 *
 * @param {object} network - vis-network instance
 * @param {object} nodesDS - vis DataSet
 * @param {Map<number, Array<{id, role}>>} levelGroups - output of hierarchyBuilder
 * @param {object} [options]
 */
export function animateHierarchicalEntrance(network, nodesDS, levelGroups, options = {}) {
  const {
    perRingStagger = 0.18,
    perNodeStagger = 0.006,
    duration = 0.6,
    ease = 'power3.out',
    onComplete,
  } = options;

  // Capture originals, reset all to 0
  const originals = new Map();
  const ids = nodesDS.getIds().filter((id) => {
    const n = nodesDS.get(id);
    return !n.hidden;
  });
  ids.forEach((id) => originals.set(id, nodesDS.get(id).size));
  nodesDS.update(ids.map((id) => ({ id, size: 0 })));

  // Build sorted ring list
  const rings = [...levelGroups.keys()].sort((a, b) => a - b);

  const tl = gsap.timeline({ onComplete });

  rings.forEach((ring) => {
    const items = levelGroups.get(ring) || [];
    const ringIds = items.map((it) => it.id).filter((id) => originals.has(id));
    if (!ringIds.length) return;

    const proxies = ringIds.map((id) => ({ id, size: 0, target: originals.get(id) }));
    tl.to(
      proxies,
      {
        size: (i) => proxies[i].target,
        duration,
        stagger: { each: perNodeStagger, from: 'center' },
        ease,
        onUpdate() {
          // Batch update only the ring being tweened
          const batch = proxies
            .filter((p) => p.size > 0)
            .map((p) => ({ id: p.id, size: parseFloat(p.size.toFixed(2)) }));
          if (batch.length) nodesDS.update(batch);
        },
      },
      ring === rings[0] ? '<' : `+=${perRingStagger}`,
    );
  });

  return tl;
}

/**
 * Camera fly-to with a cinematic zoom-out-then-in arc.
 */
export function animateFocusNode(network, nodeId) {
  return new Promise((resolve) => {
    // First zoom out slightly to give context
    network.moveTo({
      scale: 0.6,
      animation: { duration: 300, easingFunction: 'easeInQuad' },
    });

    setTimeout(() => {
      network.focus(nodeId, {
        scale: 1.4,
        animation: { duration: 700, easingFunction: 'easeInOutQuint' },
      });
      setTimeout(resolve, 700);
    }, 300);
  });
}

/**
 * Sidebar content block slides in with a subtle 3D tilt.
 */
export function animateSidebarSlide(el, direction = 'in') {
  const from =
    direction === 'in'
      ? { x: 40, opacity: 0, rotateY: -5 }
      : { x: 0, opacity: 1, rotateY: 0 };
  const to =
    direction === 'in'
      ? { x: 0, opacity: 1, rotateY: 0 }
      : { x: 40, opacity: 0, rotateY: -5 };

  return gsap.fromTo(el, from, {
    ...to,
    duration: 0.5,
    ease: 'power3.out',
  });
}

/**
 * Info panel content replacement with staggered field reveals.
 */
export function animateInfoPanelReplace(el) {
  const fields = el.querySelectorAll('.info-field, .info-neighbors');

  gsap.fromTo(
    el,
    { opacity: 0, y: 10 },
    { opacity: 1, y: 0, duration: 0.25, ease: 'power2.out' }
  );

  if (fields.length) {
    gsap.fromTo(
      fields,
      { opacity: 0, x: -12 },
      {
        opacity: 1,
        x: 0,
        duration: 0.35,
        stagger: 0.06,
        ease: 'power2.out',
        delay: 0.1,
      }
    );
  }
}

/**
 * Search results dropdown unfurls with staggered item reveals.
 */
export function animateSearchResults(el) {
  gsap.fromTo(
    el,
    { opacity: 0, y: -8, scaleY: 0.95 },
    { opacity: 1, y: 0, scaleY: 1, duration: 0.25, ease: 'power2.out' }
  );

  const items = el.querySelectorAll('.search-item');
  if (items.length) {
    gsap.fromTo(
      items,
      { opacity: 0, x: -10 },
      {
        opacity: 1,
        x: 0,
        duration: 0.2,
        stagger: 0.03,
        ease: 'power2.out',
        delay: 0.08,
      }
    );
  }
}

/**
 * Smooth node pulse using GSAP timeline for fluid scale breathing.
 */
export function pulseNode(network, nodeId) {
  const node = network.body.data.nodes.get(nodeId);
  if (!node) return;
  const origSize = node.size || 10;
  const color = node.color?.background || '#6366f1';

  // Flash the border color briefly
  const origBorder = node.color?.border || '#6366f1';
  network.body.data.nodes.update({
    id: nodeId,
    borderWidth: 4,
    color: { ...node.color, border: '#ffffff' },
  });

  const tl = gsap.timeline({
    onComplete() {
      network.body.data.nodes.update({
        id: nodeId,
        size: origSize,
        borderWidth: 1.5,
        color: { ...node.color, border: origBorder },
      });
    },
  });

  tl.to(
    { size: origSize },
    {
      size: origSize * 1.5,
      duration: 0.25,
      ease: 'power2.out',
      onUpdate() {
        network.body.data.nodes.update({
          id: nodeId,
          size: parseFloat(this.targets()[0].size.toFixed(2)),
        });
      },
    }
  ).to(
    { size: origSize * 1.5 },
    {
      size: origSize,
      duration: 0.4,
      ease: 'elastic.out(1, 0.4)',
      onUpdate() {
        network.body.data.nodes.update({
          id: nodeId,
          size: parseFloat(this.targets()[0].size.toFixed(2)),
        });
      },
    }
  );
}

/**
 * Legend row items cascade in on first render.
 */
export function animateLegendEntrance(container) {
  const items = container.querySelectorAll('.legend-item');
  gsap.fromTo(
    items,
    { opacity: 0, x: -16 },
    {
      opacity: 1,
      x: 0,
      duration: 0.3,
      stagger: 0.025,
      ease: 'power2.out',
      delay: 0.15,
    }
  );
}

/**
 * Toggle legend rows with a cross-fade scale shift.
 */
export function animateLegendToggle(items, show) {
  gsap.to(items, {
    opacity: show ? 1 : 0.35,
    scale: show ? 1 : 0.98,
    duration: 0.25,
    ease: 'power2.out',
  });
}

/**
 * Neighbor tags in the info panel pop in like bubbles.
 */
export function animateNeighborTags(container) {
  const tags = container.querySelectorAll('.neighbor-tag');
  gsap.fromTo(
    tags,
    { opacity: 0, scale: 0.8, y: 6 },
    {
      opacity: 1,
      scale: 1,
      y: 0,
      duration: 0.25,
      stagger: 0.04,
      ease: 'back.out(1.5)',
      delay: 0.2,
    }
  );
}

/**
 * Stats counter rolls up on load.
 */
export function animateStatsCounter(el) {
  gsap.fromTo(
    el,
    { opacity: 0, y: 6 },
    { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out', delay: 0.6 }
  );
}

/**
 * 3D analog of pulseNode. Delegates to Sphere3dRenderer.pulseNode.
 * Kept here for symmetry with the 2D pulseNode so callers can use
 * either helper without knowing the renderer internals.
 */
export function pulseNode3d(sphere3d, nodeId) {
  if (sphere3d && typeof sphere3d.pulseNode === 'function') {
    sphere3d.pulseNode(nodeId);
  }
}
