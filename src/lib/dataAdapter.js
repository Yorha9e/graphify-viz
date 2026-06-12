import { computePolarLayout } from './hierarchyBuilder.js';

const COMMUNITY_COLORS = [
  '#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#8b5cf6',
  '#ef4444', '#10b981', '#3b82f6', '#f97316', '#06b6d4',
  '#d946ef', '#84cc16', '#eab308', '#22c55e', '#a855f7',
  '#f43f5e', '#0ea5e9', '#a3e635', '#fb923c', '#2dd4bf',
];

const DEFAULT_SETTINGS = {
  enableGSAP: true,
  enableShadows: true,
  enableHyperedges: true,
  fontBaseSize: 12,
  edgeWidth: { extracted: 2, inferred: 1 },
};

/**
 * Adapt raw graph to vis.js format with optional hierarchical layering.
 *
 * @param {object} data - raw graph (nodes, links/edges, graph.hyperedges)
 * @param {object} [settings] - tier settings from deviceCapability
 * @param {object} [opts] - { hierarchy, tier, mode, layout }
 *   - hierarchy: output of hierarchyBuilder.buildHierarchy() (optional)
 *   - tier: 'low' | 'medium' | 'high'
 *   - mode: 'progressive' | 'hub-only' (derived from tier if absent)
 *   - layout: 'force' | 'radial' (default 'force') - 'radial' precomputes
 *     polar (x, y) coordinates for god-centered hierarchical rings.
 */
export function adaptGraphData(data, settings = DEFAULT_SETTINGS, opts = {}) {
  const rawNodes = data.nodes || [];
  const rawEdges = data.links || data.edges || [];
  const hyperedges = data.graph?.hyperedges || [];

  const hierarchy = opts.hierarchy || null;
  const tier = opts.tier || 'high';
  const mode = opts.mode || (tier === 'low' ? 'hub-only' : 'progressive');
  const layout = opts.layout || 'force';
  const degreeMap = new Map();
  for (const e of rawEdges) {
    if (e.source != null) degreeMap.set(e.source, (degreeMap.get(e.source) || 0) + 1);
    if (e.target != null) degreeMap.set(e.target, (degreeMap.get(e.target) || 0) + 1);
  }

  let maxDeg = 1;
  for (const d of degreeMap.values()) if (d > maxDeg) maxDeg = d;
  const fontThreshold = maxDeg * 0.15;
  const fontBase = settings.fontBaseSize;

  // ---- Community map ----
  const communityMap = new Map();
  for (const n of rawNodes) {
    const cid = n.community ?? 0;
    if (!communityMap.has(cid)) communityMap.set(cid, []);
    communityMap.get(cid).push(n.id);
  }

  // In flat mode, no hub concept at all — every node is a peer member
  // and no node is "special" (god). Hierarchy is computed but ignored
  // for both display and edge routing. Declared at function scope (not
  // inside the per-node loop) so the edges and hub-creation blocks
  // below can read it.
  const isFlat = (mode === 'flat');

  // ---- Pre-compute level/member lookups if hierarchy provided ----
  const godIdSet = new Set(hierarchy?.godIds || []);
  const memberLevels = hierarchy?.memberLevels || new Map();
  const hubByCid = new Map();
  if (hierarchy) for (const h of hierarchy.hubs) hubByCid.set(h.cid, h);
  const internalEdgeById = new Map();
  if (hierarchy) {
    for (const hub of hierarchy.hubs) {
      for (const e of hub.internalEdges) {
        internalEdgeById.set(`${e.from}__${e.to}`, e);
      }
    }
  }

  // ---- Polar layout (radial mode) ----
  // Computed once at top so we can write x/y/fixed into each node.
  let polarPositions = null;
  if (layout === 'radial' && hierarchy) {
    polarPositions = computePolarLayout(hierarchy);
  }

  // ---- Build member nodes ----
  const nodes = new Array(rawNodes.length);
  for (let i = 0; i < rawNodes.length; i++) {
    const n = rawNodes[i];
    const cid = n.community ?? 0;
    const color = COMMUNITY_COLORS[cid % COMMUNITY_COLORS.length];
    const degree = degreeMap.get(n.id) || 0;
    const ring = memberLevels.get(n.id) ?? 0;
    // isFlat is declared at function scope (above the loop) so the
    // edges and hub blocks below can also read it.
    const isGod = !isFlat && godIdSet.has(n.id);
    const isMemberHidden = (hierarchy && mode === 'hub-only' && !isGod);
    // In flat mode, members remain visible. Hub nodes (if any) are
    // rendered later (see community_hub block) and we hide them
    // here only as a defense in depth — the hub block sets hidden
    // based on mode too. The polar layout also short-circuits.
    const polar = isFlat ? null : polarPositions?.get(n.id);

    if (isGod) {
      // God node: large white halo, special shape
      nodes[i] = {
        id: n.id,
        label: '★ ' + (n.label || n.id),
        color: {
          background: '#ffffff',
          border: color,
          highlight: { background: '#ffffff', border: '#ffffff' },
          hover: { background: '#ffffff', border: color },
        },
        size: 60,
        font: { size: 14, color: '#ffffff', face: 'Inter, sans-serif', weight: 700 },
        title: (n.label || n.id) + ' (god node)',
        community: cid,
        communityName: n.communityName ?? `Community ${cid}`,
        sourceFile: n.source_file || '',
        fileType: n.file_type || '',
        degree,
        role: 'god',
        ring: 0,
        borderWidth: 4,
        borderWidthSelected: 6,
        shape: 'star',
      };
    } else {
      const sizeMetric = n.memberCount ?? degree;
      const size = 10 + 30 * (sizeMetric / maxDeg);
      const fontSize = sizeMetric >= fontThreshold ? fontBase : 0;
      nodes[i] = {
        id: n.id,
        label: n.label || n.id,
        color: {
          background: color,
          border: color,
          highlight: { background: '#ffffff', border: color },
          hover: { background: lighten(color, 20), border: color },
        },
        size: Math.round(size * 10) / 10,
        font: { size: fontSize, color: '#f0f2f5', face: 'Inter, sans-serif' },
        title: n.label || n.id,
        community: cid,
        communityName: n.communityName ?? `Community ${cid}`,
        sourceFile: n.source_file || '',
        fileType: n.file_type || '',
        degree,
        role: 'member',
        ring,
        hidden: isMemberHidden,
      };
      if (settings.enableShadows) {
        nodes[i].shadow = {
          enabled: true,
          color: color + '40',
          size: 8,
          x: 0,
          y: 0,
        };
      }
    }

    // ---- Apply polar layout (radial mode) ----
    if (polar) {
      nodes[i].x = polar.x;
      nodes[i].y = polar.y;
      nodes[i].fixed = { x: true, y: true };
    }
  }

  // ---- Build member edges (retain only intra-community; cross goes through hub edges) ----

  // ---- Build member edges (retain only intra-community; cross goes through hub edges) ----
  const extractedWidth = settings.edgeWidth.extracted;
  const inferredWidth = settings.edgeWidth.inferred;
  const edges = [];
  // In flat mode, bypass the hierarchy: render all original edges as
  // member-to-member. This makes cross-community connections visible
  // directly (instead of being routed through hub nodes).
  if (hierarchy && !isFlat) {
    // In hierarchy mode, only emit intra-community edges; they are kept on the member view
    for (const hub of hierarchy.hubs) {
      for (const e of hub.internalEdges) {
        const isExtracted = e.confidence === 'EXTRACTED';
        edges.push({
          id: `mem_${e.from}_${e.to}`,
          from: e.from,
          to: e.to,
          label: '',
          title: `${e.relation || ''} [${e.confidence || 'EXTRACTED'}]`,
          dashes: !isExtracted,
          width: isExtracted ? extractedWidth : inferredWidth,
          color: {
            color: isExtracted ? 'rgba(160,168,184,0.35)' : 'rgba(160,168,184,0.15)',
            opacity: isExtracted ? 0.7 : 0.35,
            highlight: '#6366f1',
            hover: '#6366f1',
          },
          smooth: { type: 'continuous', roundness: 0.2 },
          arrows: { to: { enabled: true, scaleFactor: 0.5 } },
          confidence: e.confidence || 'EXTRACTED',
          _hubCid: hub.cid,
        });
      }
    }
    // Plus aggregated cross-community edges between hubs
    for (const e of hierarchy.aggregatedEdges) {
      edges.push({
        id: e.id,
        from: e.from,
        to: e.to,
        label: '',
        title: `${e.weight} cross-community edge${e.weight > 1 ? 's' : ''}`,
        width: 1 + Math.log2(e.weight + 1),
        color: { color: 'rgba(99,102,241,0.55)', opacity: 0.7, highlight: '#ffffff', hover: '#ffffff' },
        smooth: { type: 'continuous', roundness: 0.3 },
        dashes: false,
        arrows: '',
        confidence: 'AGGREGATED',
        _agg: true,
      });
    }
  } else {
    // Legacy mode: keep all original edges
    for (let i = 0; i < rawEdges.length; i++) {
      const e = rawEdges[i];
      const isExtracted = e.confidence === 'EXTRACTED' || !e.confidence;
      edges.push({
        id: i,
        from: e.source,
        to: e.target,
        label: '',
        title: `${e.relation || ''} [${e.confidence || 'EXTRACTED'}]`,
        dashes: !isExtracted,
        width: isExtracted ? extractedWidth : inferredWidth,
        color: {
          color: isExtracted ? 'rgba(160,168,184,0.35)' : 'rgba(160,168,184,0.15)',
          opacity: isExtracted ? 0.7 : 0.35,
          highlight: '#6366f1',
          hover: '#6366f1',
        },
        smooth: { type: 'continuous', roundness: 0.2 },
        arrows: { to: { enabled: true, scaleFactor: 0.5 } },
        confidence: e.confidence || 'EXTRACTED',
      });
    }
  }

  // ---- Build community_hub vis-nodes ----
  // We always create hub nodes when a hierarchy is available — even
  // in flat mode — so vis-network's internal Node cache has stable
  // ids across mode changes. In flat mode we mark them hidden and
  // recolor their edges to background so the user sees only member
  // nodes (no "ghost" hubs, no fixed-position unresponsive dots).
  // Skipped only in hub-only mode's inverse case where the user has
  // explicitly opted in to the progressive layout (this branch is
  // taken for both progressive and flat).
  if (hierarchy && mode !== 'hub-only') {
    let maxHubSize = 0;
    for (const hub of hierarchy.hubs) {
      const hubSize = 18 + 4 * Math.log2(hub.memberCount + 1);
      if (hubSize > maxHubSize) maxHubSize = hubSize;
    }
    for (const hub of hierarchy.hubs) {
      const cid = hub.cid;
      const color = COMMUNITY_COLORS[cid % COMMUNITY_COLORS.length];
      const hubSize = 18 + 4 * Math.log2(hub.memberCount + 1);
      const ring = (() => {
        for (const [lvl, items] of hierarchy.levelGroups) {
          if (items.some((it) => it.id === hub.id)) return lvl;
        }
        return hierarchy.maxRing + 1;
      })();
      const hubNode = {
        id: hub.id,
        label: `${(hub && hub.communityName) ?? `Community ${cid}`} (${hub.memberCount})`,
        // In flat mode we want members to occupy the layout but hubs
        // to be invisible (they exist as Node ids for the legend/
        // info panel data, but contribute nothing visually). We hide
        // them outright. Vis-network will not show, click, or fix
        // a hidden node, so we never see "fixed-position unresponsive"
        // ghosts.
        hidden: isFlat,
        color: {
          background: color,
          border: '#ffffff',
          highlight: { background: '#ffffff', border: color },
          hover: { background: lighten(color, 25), border: '#ffffff' },
        },
        size: Math.round(hubSize * 10) / 10,
        font: { size: fontBase + 1, color: '#f0f2f5', face: 'Inter, sans-serif', weight: 600 },
        title: `Community ${cid} — ${hub.memberCount} members, ${hub.reach} cross-community links`,
        community: cid,
        communityName: `Community ${cid}`,
        sourceFile: '',
        fileType: 'community',
        degree: 0,
        role: 'community_hub',
        ring,
        borderWidth: 2,
        borderWidthSelected: 4,
        members: hub.members,
        memberCount: hub.memberCount,
        internalEdgeIds: hub.internalEdges.map((e) => `mem_${e.from}_${e.to}`),
      };
      if (polarPositions) {
        const pos = polarPositions.get(hub.id);
        if (pos) {
          hubNode.x = pos.x;
          hubNode.y = pos.y;
          hubNode.fixed = { x: true, y: true };
        }
      }
      nodes.push(hubNode);
    }
  }

  // ---- Legend ----
  const legend = buildLegend(communityMap);

  return {
    nodes,
    edges,
    communities: Object.fromEntries(communityMap),
    legend,
    hyperedges,
    raw: data,
    hierarchy,
  };
}

function buildLegend(communityMap) {
  const items = [];
  for (const [cid, members] of communityMap) {
    items.push({
      cid: Number(cid),
      color: COMMUNITY_COLORS[Number(cid) % COMMUNITY_COLORS.length],
      label: `Community ${cid}`,
      count: members.length,
    });
  }
  return items.sort((a, b) => a.cid - b.cid);
}

function lighten(hex, percent) {
  const num = parseInt(hex.replace('#', ''), 16);
  const amt = Math.round(2.55 * percent);
  const R = Math.min(255, (num >> 16) + amt);
  const G = Math.min(255, ((num >> 8) & 0x00FF) + amt);
  const B = Math.min(255, (num & 0x0000FF) + amt);
  return '#' + (0x1000000 + R * 0x10000 + G * 0x100 + B).toString(16).slice(1);
}

export { COMMUNITY_COLORS };
