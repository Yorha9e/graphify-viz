/**
 * sphereLayout — god-centered radial layout for 3D rendering.
 *
 * Distribution model:
 *   - God node: at the exact origin (0, 0, 0)
 *   - Hubs:     scattered on a Fibonacci sphere of radius ~ringSpacing,
 *               then squashed along each axis to form an ellipsoid
 *               (default ellipsoid = { x: 1.00, y: 0.90, z: 0.70 }).
 *               Top-K by cross-community reach become "anchor hubs";
 *               remaining hubs cluster in the same neighborhoods.
 *   - Members:  each member is placed inside a small cone (~32°)
 *               around its community hub's direction, with a radius
 *               in [0.55, 0.90] of the hub's radius. This keeps
 *               members visually near their hub while spreading them
 *               through the ellipsoid's volume.
 *
 * Exposed on each output node:
 *   - x, y, z           world-space coordinates (already scaled by ellipsoid)
 *   - theta, phi        spherical coordinates (radians)
 *   - radius            radial distance before ellipsoid scaling
 *   - ring              BFS depth from god (semantic, not used for radius)
 *   - role              'god' | 'community_hub' | 'member'
 *   - community, color, label
 *
 * Pure function — no Three.js dependency at runtime.
 */

const PHI = Math.PI * (3 - Math.sqrt(5)); // golden angle in radians
const RING_SPACING = 0.30;                // base ring spacing
const MAX_RING = 6;

/**
 * @param {Array} nodes  - vis-network node array
 * @param {Array} [links] - raw edge list [{source, target}, ...] (used for
 *                          reach computation; optional — falls back to no-op)
 * @param {Object} [opts] - { ellipsoid = {x,y,z}, anchorHubs = 24, ... }
 * @returns {Array<{ id, x, y, z, theta, phi, radius, ring, role, community, color, label }>}
 */
export function computeSphereLayout(nodes, links, opts = {}) {
  const maxRing = opts.maxRing ?? MAX_RING;
  const ringSpacing = opts.ringSpacing ?? RING_SPACING;
  // Approximate-sphere (near-spherical) distribution. The user
  // explicitly asked for a sphere, not a flat ellipsoid. x:y:z =
  // 1.00 : 1.00 : 0.95 keeps the natural "sphere" feel while giving
  // just a touch of vertical squash so the two hemispheres are
  // visually distinct from a near-edge-on camera angle.
  const ellipsoid = opts.ellipsoid ?? { x: 1.00, y: 1.00, z: 0.95 };
  const anchorHubs = opts.anchorHubs ?? 24;
  const memberConeHalfAngle = opts.memberConeHalfAngle ?? Math.PI * 0.22; // 40°

  // -- 1. Group nodes by community --
  const byComm = new Map();
  for (const n of nodes) {
    const c = n.community ?? 0;
    if (!byComm.has(c)) byComm.set(c, []);
    byComm.set(c, byComm.get(c).concat(n));
  }

  // -- 2. Compute per-community reach (number of distinct neighbor
  //    communities across all edges). Uses raw links passed in; no
  //    hacky side-channel on nodes._edges. --
  const reach = new Map();
  for (const c of byComm.keys()) reach.set(c, new Set());
  if (Array.isArray(links)) {
    const nodeComm = new Map();
    for (const n of nodes) nodeComm.set(n.id, n.community ?? 0);
    for (const e of links) {
      const sc = nodeComm.get(e.source);
      const tc = nodeComm.get(e.target);
      if (sc != null && tc != null && sc !== tc) {
        reach.get(sc)?.add(tc);
        reach.get(tc)?.add(sc);
      }
    }
  }

  // -- 3. God node: at origin --
  const out = [];
  const god = nodes.find(n => n.role === 'god');
  if (god) {
    out.push({
      id: god.id, x: 0, y: 0, z: 0,
      theta: 0, phi: 0, radius: 0,
      ring: 0, role: 'god',
      community: god.community,
      color: god.color?.background || '#fff',
      label: god.label,
    });
  }

  // -- 4. Sort communities by reach (descending) so high-traffic hubs
  //    get the most prominent (early-indexed) Fibonacci positions. --
  const communities = [...byComm.keys()]
    .filter(c => c !== god?.community)
    .sort((a, b) => (reach.get(b)?.size || 0) - (reach.get(a)?.size || 0));

  // -- 5. Place anchor hubs on a Fibonacci sphere at ring 1. With N
  //    anchors at index i in [0, N), polar angle phi = acos(1 - 2(i+0.5)/N)
  //    and azimuth theta = PHI * i, the points are extremely
  //    uniformly distributed on the sphere. Then squash by ellipsoid.
  //    All hubs share the same radius (ring 1), so they form a clean
  //    ring around the origin — the sphere feel comes from members
  //    spreading across ring 1..6. --
  const anchors = communities.slice(0, anchorHubs);
  const anchorMap = new Map(); // cid → hub layout entry
  const hubR = ringSpacing * 1.0; // single radius for all 24 hubs
  anchors.forEach((cIdx, i) => {
    const N = Math.max(1, anchors.length);
    const phi = Math.acos(1 - 2 * (i + 0.5) / N);
    const theta = PHI * i;
    // Light jitter (~3% of golden angle) breaks visible grid.
    const thetaJitter = (Math.random() - 0.5) * 0.03 * PHI;
    const phiJitter = (Math.random() - 0.5) * 0.04;
    const x = hubR * Math.sin(phi + phiJitter) * Math.cos(theta + thetaJitter) * ellipsoid.x;
    const y = hubR * Math.sin(phi + phiJitter) * Math.sin(theta + thetaJitter) * ellipsoid.y;
    const z = hubR * Math.cos(phi + phiJitter) * ellipsoid.z;
    const entry = {
      id: `__hub_${cIdx}`,
      x, y, z,
      theta: theta + thetaJitter, phi: phi + phiJitter, radius: hubR,
      ring: 1,
      role: 'community_hub',
      community: cIdx,
      color: '#888',
      label: `Community ${cIdx}`,
      _members: (byComm.get(cIdx) || []).map(n => n.id),
      _memberCount: (byComm.get(cIdx) || []).length,
      _reach: reach.get(cIdx)?.size || 0,
      _isAnchor: true,
    };
    out.push(entry);
    anchorMap.set(cIdx, entry);
  });

  // -- 6. Non-anchor communities: their members will be placed near the
  //    NEAREST anchor hub's direction (so the visual cluster still
  //    looks organized, but we don't draw a separate hub for every
  //    tiny community — keeps the 3D view readable). --
  // For communities beyond anchorHubs, treat their members as belonging
  // to the nearest anchor (by reach), but still stamp them with their
  // own community so Legend toggles work.

  // -- 7. Assign a "ring" to every member for radial position. --
  //    BFS from god would lump almost everyone into ring 6 because
  //    most real-world graphs aren't directly connected to a single
  //    god node. Instead, we use the member's index inside its
  //    community (mod maxRing) so the population is evenly spread
  //    across the 6 shells. This is the only way to actually fill
  //    the sphere — pure BFS would only populate ring 1 (hubs) and
  //    ring 6 (everything else).
  const ringByNodeId = new Map();
  if (god) ringByNodeId.set(god.id, 0);
  for (const n of nodes) {
    if (n.role === 'god') continue;
    const c = n.community ?? 0;
    const commList = byComm.get(c) || [];
    const idx = commList.indexOf(n);
    // Spread across 1..maxRing: 1 + (idx mod maxRing). For a 50-member
    // community this gives 50/6 ≈ 8 per shell — visually even.
    const ring = maxRing > 0 ? 1 + (idx % maxRing) : 1;
    ringByNodeId.set(n.id, ring);
  }

  // -- 8. Members distribute on concentric spherical shells. --
  //    We use the BFS-assigned `ringByNodeId` to pick a shell radius,
  //    then sample uniformly on that shell. This produces a true
  //    "onion"-like sphere rather than a clustered cone around each
  //    hub. The community an instance belongs to still shows in its
  //    color (via the aCommunity shader attribute), so the cluster
  //    identity isn't lost — it just doesn't dictate position.
  // --
  const memberNodes = nodes.filter(n => n.role !== 'god');
  // Build a per-ring index so we can use a per-ring Fibonacci step
  // for even coverage.
  const byRing = new Map();
  for (const n of memberNodes) {
    const r = ringByNodeId.get(n.id) ?? maxRing;
    if (!byRing.has(r)) byRing.set(r, []);
    byRing.get(r).push(n);
  }
  for (let ring = 1; ring <= maxRing; ring++) {
    const inRing = byRing.get(ring) || [];
    // Logarithmic-ish shell spacing: inner shells are tighter, outer
    // shells expand faster. This keeps the inner region dense (so
    // community clusters are readable) and pushes outer shells out
    // so the sphere feels spacious at the edges.
    //   shellRadius(ring) = hubR + 0.15 + 0.18 * log1p(ring)
    // For ringSpacing=0.30, hubR=0.30:
    //   ring 1 → 0.30 + 0.15 + 0.18*0.69 = 0.57
    //   ring 3 → 0.30 + 0.15 + 0.18*1.39 = 0.70
    //   ring 6 → 0.30 + 0.15 + 0.18*1.95 = 0.80
    // To get a fuller sphere we widen the scale a bit:
    //   shellRadius(ring) = hubR + 0.10 + 0.30 * log1p(ring)
    //   ring 1 → 0.30 + 0.10 + 0.30*0.69 = 0.61
    //   ring 3 → 0.30 + 0.10 + 0.30*1.39 = 0.82
    //   ring 6 → 0.30 + 0.10 + 0.30*1.95 = 0.99
    const shellRadius = hubR + 0.10 + 0.30 * Math.log1p(ring);
    // Small per-instance radial jitter so the shell isn't a perfect sphere.
    inRing.forEach((n, i) => {
      const rJitter = 1 + (Math.random() - 0.5) * 0.10;
      const r = shellRadius * rJitter;
      const N = inRing.length;
      // Fibonacci sphere distribution: each ring uses the same golden
      // angle but with a per-ring offset so different rings don't
      // share grid points.
      const phi = Math.acos(1 - 2 * (i + 0.5) / N);
      const theta = PHI * (i + ring * 7.13);
      const x = r * Math.sin(phi) * Math.cos(theta) * ellipsoid.x;
      const y = r * Math.sin(phi) * Math.sin(theta) * ellipsoid.y;
      const z = r * Math.cos(phi) * ellipsoid.z;
      out.push({
        id: n.id,
        x, y, z,
        theta, phi, radius: r,
        ring,
        role: n.role || 'member',
        community: n.community ?? 0,
        color: n.color?.background || '#888',
        label: n.label,
      });
    });
  }

  return out;
}

/**
 * For non-anchor communities, find the anchor with the smallest
 * |reach.delta| (or, failing that, the first anchor). Returns
 * undefined if there are no anchors.
 */
function nearestAnchor(anchorMap, c, communities) {
  if (anchorMap.size === 0) return undefined;
  // Fallback: communities[0] is the highest-reach; use that.
  const first = communities[0];
  return anchorMap.get(first);
}
