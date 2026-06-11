/**
 * Pure data-layer hierarchy builder.
 *
 * Inputs: raw graph (the same shape as `graph.json`: { nodes, links/edges })
 * Outputs: { godIds, hubs, memberLevels, aggregatedEdges, levelGroups, isolatedHubs, maxRing }
 *
 * No vis.js dependency — unit-testable with a hand-built `raw`.
 */

const BUILTIN_NOISE_LABELS = new Set([
  'str', 'int', 'float', 'bool', 'bytes', 'bytearray', 'complex', 'object',
  'True', 'False',
  'MagicMock', 'Mock', 'AsyncMock', 'NonCallableMock',
  'NonCallableMagicMock', 'PropertyMock', 'patch', 'sentinel',
]);

const JSON_NOISE_LABELS = new Set([
  'start', 'end', 'name', 'id', 'type', 'properties',
  'value', 'key', 'data', 'items', 'title', 'description', 'version',
  'dependencies', 'devdependencies', 'peerdependencies',
  'optionaldependencies', 'bundleddependencies', 'bundledependencies',
]);

const MAX_RING = 6;

export function buildHierarchy(raw, opts = {}) {
  const topKGod = opts.topKGod ?? 1;
  const maxRing = opts.maxRing ?? MAX_RING;

  const nodes = raw.nodes || [];
  const edges = raw.links || raw.edges || [];
  const isExcluded = (n) => isExcludedNode(n, nodes.find((nn) => nn.id === n));

  // ---- 1. node_community map ----
  const nodeCid = new Map();
  const membersByCid = new Map();
  for (const n of nodes) {
    const cid = n.community != null ? Number(n.community) : 0;
    nodeCid.set(n.id, cid);
    if (!membersByCid.has(cid)) membersByCid.set(cid, []);
    membersByCid.get(cid).push(n.id);
  }

  // ---- 2. degree computation (single pass) ----
  const degree = new Map();
  for (const e of edges) {
    if (e.source != null) degree.set(e.source, (degree.get(e.source) || 0) + 1);
    if (e.target != null) degree.set(e.target, (degree.get(e.target) || 0) + 1);
  }

  // ---- 3. pick top-K god nodes by degree, excluding noise ----
  const ranked = [...degree.entries()]
    .filter(([id]) => !isExcluded(id))
    .sort((a, b) => b[1] - a[1]);
  const godIds = ranked.slice(0, topKGod).map(([id]) => id);

  // ---- 4. BFS from god nodes to assign member levels ----
  // BFS over original edges (unweighted). memberLevels[id] = 0 for gods, 1+ for neighbors.
  const memberLevels = new Map();
  for (const gid of godIds) memberLevels.set(gid, 0);
  const queue = [...godIds];
  while (queue.length) {
    const cur = queue.shift();
    const curLevel = memberLevels.get(cur);
    if (curLevel >= maxRing) continue;
    for (const e of edges) {
      let neighbor = null;
      if (e.source === cur) neighbor = e.target;
      else if (e.target === cur) neighbor = e.source;
      if (neighbor == null) continue;
      if (memberLevels.has(neighbor)) continue;
      memberLevels.set(neighbor, curLevel + 1);
      queue.push(neighbor);
    }
  }
  // Clamp anything not reached to maxRing
  for (const n of nodes) {
    if (!memberLevels.has(n.id)) memberLevels.set(n.id, maxRing);
  }

  // ---- 5. Build hubs, partition edges ----
  const hubs = [];
  for (const [cid, members] of membersByCid) {
    const internalEdges = [];
    for (const e of edges) {
      const cu = nodeCid.get(e.source);
      const cv = nodeCid.get(e.target);
      if (cu != null && cv != null && cu === cv && cu === cid) {
        internalEdges.push({
          id: e.id ?? `e_${e.source}__${e.target}`,
          from: e.source,
          to: e.target,
          relation: e.relation,
          confidence: e.confidence || 'EXTRACTED',
          _hubCid: cid,
        });
      }
    }
    hubs.push({
      id: `__hub_${cid}`,
      cid: Number(cid),
      members: [...members],
      memberCount: members.length,
      internalEdges,
      reach: countCommunityReach(members, edges, nodeCid, cid),
    });
  }

  // ---- 6. Cross-community edge aggregation ----
  // For each original cross-community edge, contribute to (hubA, hubB) weight.
  const aggregatedMap = new Map();
  for (const e of edges) {
    const cu = nodeCid.get(e.source);
    const cv = nodeCid.get(e.target);
    if (cu == null || cv == null || cu === cv) continue;
    const a = Math.min(cu, cv);
    const b = Math.max(cu, cv);
    const key = `${a}__${b}`;
    if (!aggregatedMap.has(key)) {
      aggregatedMap.set(key, { from: `__hub_${a}`, to: `__hub_${b}`, weight: 0, cids: [a, b] });
    }
    aggregatedMap.get(key).weight += 1;
  }
  const aggregatedEdges = [];
  let aggIdx = 0;
  for (const { from, to, weight, cids } of aggregatedMap.values()) {
    aggregatedEdges.push({
      id: `agg_${cids[0]}_${cids[1]}_${aggIdx++}`,
      from,
      to,
      weight,
      relation: 'cross_community',
      confidence: 'AGGREGATED',
    });
  }

  // ---- 7. Build levelGroups ----
  // ring 0: god node(s)
  // ring 1: hubs with at least one member at memberLevels === 1
  // ring 2: hubs whose members are at level 2
  // ...
  // ring (maxRing+1): isolated hubs (no member reached by BFS)
  const hubLevelByCid = new Map();
  for (const hub of hubs) {
    let minLevel = Infinity;
    for (const m of hub.members) {
      const lvl = memberLevels.get(m);
      if (lvl != null && lvl < minLevel) minLevel = lvl;
    }
    if (!isFinite(minLevel) || minLevel >= maxRing) {
      hubLevelByCid.set(hub.cid, maxRing + 1); // isolated
    } else if (minLevel === 0) {
      // Hub contains a god node
      hubLevelByCid.set(hub.cid, 0);
    } else {
      hubLevelByCid.set(hub.cid, minLevel);
    }
  }

  const levelGroups = new Map();
  const pushLevel = (lvl, item) => {
    if (!levelGroups.has(lvl)) levelGroups.set(lvl, []);
    levelGroups.get(lvl).push(item);
  };
  // ring 0 = god nodes
  for (const gid of godIds) pushLevel(0, { id: gid, role: 'god' });
  // ring 1..maxRing = hubs by level
  for (const hub of hubs) {
    pushLevel(hubLevelByCid.get(hub.cid), { id: hub.id, role: 'community_hub', hub });
  }
  // ring (maxRing+1) member nodes (excluding god nodes)
  for (const n of nodes) {
    if (godIds.includes(n.id)) continue;
    const lvl = memberLevels.get(n.id);
    if (lvl != null && lvl > 0) {
      pushLevel(lvl, { id: n.id, role: 'member' });
    }
  }

  // ---- 8. Collect isolated hubs ----
  const isolatedHubs = [];
  for (const hub of hubs) {
    if (hubLevelByCid.get(hub.cid) >= maxRing + 1) {
      isolatedHubs.push(hub.id);
    }
  }

  return {
    godIds,
    hubs,
    memberLevels,
    aggregatedEdges,
    levelGroups,
    isolatedHubs,
    maxRing,
    stats: {
      totalNodes: nodes.length,
      totalEdges: edges.length,
      totalHubs: hubs.length,
      isolatedHubs: isolatedHubs.length,
      maxRing,
    },
  };
}

/**
 * Compute a polar-coordinate layout from the hierarchy.
 *
 *   - Ring 0: god node(s) at (0, 0)
 *   - Ring 1..maxRing: hub-nodes for that ring, distributed by angle,
 *     with angle position weighted by hub's reach (cross-community links).
 *   - Ring (maxRing+1): isolated hubs (no BFS path from god)
 *   - Members: positioned at distance (ring + 0.5..1.0) * RING_SPACING
 *     on a circle around their own hub's angle, with a small radial
 *     spread so they form a sub-cluster.
 *
 * The function returns a Map<id, {x, y, ring, angle}>.
 * Callers then write {x, y, fixed: true} into the vis.js DataSet.
 *
 * @param {object} hierarchyResult - output of buildHierarchy
 * @param {object} [opts] - { ringSpacing, hubCountForRing, jitter }
 */
export function computePolarLayout(hierarchyResult, opts = {}) {
  const {
    ringSpacing = 220,
    hubExtra = 80,            // hub-node radius bump above the ring baseline
    memberSpread = 100,        // members radiate ±memberSpread within their hub
    memberDistJitter = 0.18,   // 0..1 — random radial spread within memberSpread
  } = opts;

  const result = new Map();
  const { godIds, hubs, memberLevels, levelGroups, maxRing, isolatedHubs } = hierarchyResult;

  // ---- 1. God node at (0,0) ----
  for (const gid of godIds) {
    result.set(gid, { x: 0, y: 0, ring: 0, angle: 0 });
  }

  // ---- 2. Hub nodes: angle distribution by ring ----
  // For each ring 1..maxRing, distribute hubs evenly around the circle.
  // Group hubs by their ring.
  const hubByRing = new Map();
  for (const hub of hubs) {
    let ring = maxRing + 1;
    for (const [lvl, items] of levelGroups) {
      if (items.some((it) => it.id === hub.id)) { ring = lvl; break; }
    }
    if (!hubByRing.has(ring)) hubByRing.set(ring, []);
    hubByRing.get(ring).push(hub);
  }

  // Sort each ring's hubs by reach (descending) so high-traffic hubs
  // are placed prominently (e.g. at 12 o'clock first)
  for (const [, list] of hubByRing) {
    list.sort((a, b) => (b.reach - a.reach) || (a.cid - b.cid));
  }

  // Place each ring's hubs
  for (const [ring, list] of hubByRing) {
    const r = ring * ringSpacing + hubExtra;
    const n = list.length;
    list.forEach((hub, i) => {
      const angle = (i / n) * 2 * Math.PI;
      const x = r * Math.cos(angle);
      const y = r * Math.sin(angle);
      result.set(hub.id, { x, y, ring, angle });
    });
  }

  // ---- 3. Members: cluster around their hub's angle ----
  // Group members by hub. For each hub, distribute members in a small
  // sector around the hub's angle at radius (hub_ring + 0.7..1.0)*RING_SPACING.
  // This makes "I belong to community C" visually obvious.
  const hubAngle = new Map();
  for (const [hubId, pos] of result) {
    if (pos.ring > 0) hubAngle.set(hubId, pos.angle);
  }

  for (const hub of hubs) {
    const centerAngle = hubAngle.get(hub.id) ?? 0;
    const members = hub.members || [];
    const ring = (() => {
      for (const [lvl, items] of levelGroups) {
        if (items.some((it) => it.id === hub.id)) return lvl;
      }
      return maxRing + 1;
    })();
    // Members radiate slightly outward (in front of the hub) for clarity
    const baseR = (ring + 1) * ringSpacing + hubExtra;
    const sector = Math.PI / 4;  // 45° sector for members of a single hub
    const startAngle = centerAngle - sector / 2;
    const m = members.length;
    members.forEach((mid, i) => {
      // Distribute along the sector + a small random radial offset
      const t = m > 1 ? i / (m - 1) : 0.5;
      const angle = startAngle + t * sector;
      const r = baseR + (Math.random() * 2 - 1) * memberSpread * memberDistJitter;
      const x = r * Math.cos(angle);
      const y = r * Math.sin(angle);
      // Don't overwrite the god's position
      if (!result.has(mid)) {
        result.set(mid, { x, y, ring: ring + 1, angle });
      }
    });
  }

  return result;
}

// ---- helpers ----

function isExcludedNode(id, _node) {
  // Look up node attrs (caller provides) — but for efficiency we accept id and a nodeLookup
  return _node && _shouldSkip(_node);
}

function _shouldSkip(attrs) {
  const label = attrs.label || '';
  const sourceFile = attrs.source_file || '';
  const fileType = attrs.file_type || '';

  // builtin noise
  if (BUILTIN_NOISE_LABELS.has(label)) return true;
  // JSON noise
  if (sourceFile.toLowerCase().endsWith('.json') && JSON_NOISE_LABELS.has(label.toLowerCase())) return true;
  // concept nodes
  if (!sourceFile) return true;
  const lastSeg = sourceFile.split(/[\\/]/).pop();
  if (!lastSeg.includes('.')) return true;
  // AST method stubs
  if (label.startsWith('.') && label.endsWith('()')) return true;
  // Isolated stubs: function-like with degree <= 1
  if (label.endsWith('()') && (attrs.degree || 0) <= 1) return true;
  // File-level hub: label matches source filename
  if (label === lastSeg) return true;
  return false;
}

function countCommunityReach(members, edges, nodeCid, ownCid) {
  const reach = new Set();
  for (const e of edges) {
    let otherCid = null;
    if (members.includes(e.source) && !members.includes(e.target)) {
      otherCid = nodeCid.get(e.target);
    } else if (members.includes(e.target) && !members.includes(e.source)) {
      otherCid = nodeCid.get(e.source);
    }
    if (otherCid != null && otherCid !== ownCid) reach.add(otherCid);
  }
  return reach.size;
}
