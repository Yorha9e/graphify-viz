import { loadGraph } from './lib/graphLoader.js';
import { adaptGraphData } from './lib/dataAdapter.js';
import { VisRenderer } from './lib/visRenderer.js';
import { Sphere3dRenderer } from './lib/sphere3dRenderer.js';
import { Search } from './components/Search.js';
import { InfoPanel } from './components/InfoPanel.js';
import { Legend } from './components/Legend.js';
import { ContextMenu } from './components/ContextMenu.js';
import { SettingsBar } from './components/SettingsBar.js';
import { detectCapability, getSettingsForTier, shouldAggregate } from './lib/deviceCapability.js';
import { buildHierarchy } from './lib/hierarchyBuilder.js';
import {
  animateLoadingOut,
  animateNodeEntrance,
  animateHierarchicalEntrance,
  animateLegendEntrance,
  animateStatsCounter,
  animateNeighborTags,
  pulseNode,
  pulseNode3d,
} from './lib/gsapAnimations.js';

export class App {
  constructor() {
    this.data = null;
    this.raw = null;             // Cached raw graph.json (for mode switches)
    this.vis = null;
    this.search = null;
    this.info = null;
    this.legend = null;
    this.contextMenu = null;
    this.settingsBar = null;
    this.hiddenCommunities = new Set();
    this.highlightedNeighbors = new Set();
    this.tier = 'medium';
    this.mode = 'progressive';
    this.layout = 'force';
    this.settings = null;
    this.hierarchy = null;
    this.expandedHubs = new Set();
  }

  async init() {
    try {
      this.raw = await loadGraph('/graph.json');
      this._applyUserOverrides();
      this._rebuild();
      this.setupUI();
      this.setupVis();
      this.hideLoading();
      // Dev / test hook: expose the app for puppeteer-driven checks.
      // Removed in production builds would be a follow-up; harmless
      // for static use.
      if (typeof window !== 'undefined') window.__app = this;
    } catch (err) {
      console.error('Failed to initialize:', err);
      document.querySelector('#loading-screen .loader-text').textContent = 'Error loading graph';
    }
  }

  /**
   * Apply user overrides from SettingsBar to the auto-detected tier/mode.
   * Runs before _rebuild().
   */
  _applyUserOverrides() {
    const nodeCount = (this.raw.nodes || []).length;
    const detectedTier = detectCapability(nodeCount);
    const userTier = this.settingsBar?.get('tier') || 'auto';
    const userMode = this.settingsBar?.get('mode') || 'auto';
    const userLayout = this.settingsBar?.get('layout') || 'auto';
    const userGlass = this.settingsBar?.get('glass') || 'on';
    const userHulls = this.settingsBar?.get('hulls') || 'on';

    this.tier = userTier === 'auto' ? detectedTier : userTier;
    this.mode = userMode === 'auto'
      ? (this.tier === 'low' ? 'hub-only' : 'progressive')
      : userMode;
    this.layout = userLayout === 'auto' ? 'force' : userLayout;

    this.settings = getSettingsForTier(this.tier, nodeCount);
    // User-controlled mode overrides tier-derived mode
    this.settings.hierarchyMode = this.mode;
    // Layout (force | radial)
    this.settings.layout = this.layout;
    if (userTier === 'low') {
      this.settings.expandOnClick = true;
    }
    this.settings.hullsEnabled = userHulls !== 'off';

    document.body.dataset.tier = this.tier;
    document.body.dataset.hierarchy = this.mode;
    document.body.dataset.layout = this.layout;
    document.body.dataset.noGlass = userGlass === 'off' ? 'true' : 'false';

    // Push hyperedge hull setting to renderer
    if (this.vis) {
      this.vis.setHullsEnabled(this.settings.hullsEnabled);
    }
  }

  /**
   * Re-derive data + hierarchy from the cached raw. Called on every mode/tier change.
   * Does NOT re-fetch graph.json.
   */
  _rebuild() {
    const nodeCount = (this.raw.nodes || []).length;
    this.hierarchy = buildHierarchy(this.raw, { topKGod: 1, maxRing: 6 });
    this.data = adaptGraphData(this.raw, this.settings, {
      hierarchy: this.hierarchy,
      tier: this.tier,
      mode: this.mode,
      layout: this.layout,
    });
  }

  /**
   * Apply a setting change without re-fetching. Updates vis-network datasets in place.
   */
  _applySettingChange(name, value) {
    // Avoid touching vis until after first init
    if (!this.raw) return;

    const isModeOrTierOrLayout = name === 'tier' || name === 'mode' || name === 'layout';
    const isHulls = name === 'hulls';
    const isGlass = name === 'glass';

    // --- 3D mode is a full renderer swap, not a vis-network property change ---
    if (name === 'layout' && value === 'sphere3d') {
      this._enter3D();
      return;
    }
    if (this.layout === 'sphere3d' && name === 'layout' && value !== 'sphere3d') {
      // Coming OUT of 3D — back to force/radial
      this._exit3D();
    }

    if (!this.vis) return;

    if (isHulls || isGlass) {
      // Only update body attribute and renderer state
      this._applyUserOverrides();
      if (isHulls) {
        this.vis.setHullsEnabled(this.settings.hullsEnabled !== false);
      }
      // glass toggle: handled by CSS via body[data-no-glass]
      return;
    }

    // Layout change: if going to radial, must re-apply physics settings too
    this._applyUserOverrides();
    this._rebuild();

    // Wipe and replace datasets. We must atomically replace the Network's
    // data, otherwise stale hub nodes from the previous mode can persist
    // (clear() + add() leaves DataSet in an inconsistent transient state).
    // Use the Network-level setData() API which handles replacement cleanly.
    this.vis.setData(this.data.nodes, this.data.edges);

    // Re-apply physics settings (may have changed with tier or layout) and stabilize
    this.vis.applyPhysicsSettings(this.settings);

    // After dataset rebuild, force a fresh stabilization so the new
    // nodes get a real layout pass instead of inheriting the previous
    // frame's positions (which makes hubs collapse into one cluster).
    requestAnimationFrame(() => {
      const isRadial = this.layout === 'radial';
      if (!isRadial) {
        this.vis.restabilize();
        setTimeout(() => {
          if (this.hierarchy?.hubs?.length) {
            this.vis.pinHubsToCentroids(this.hierarchy.hubs);
          }
          try { this.vis.network.fit({ animation: { duration: 600, easingFunction: 'easeInOutQuad' } }); } catch {}
        }, 2000);
      } else {
        // Radial: fit once to show the entire graph
        try { this.vis.network.fit({ animation: { duration: 500 } }); } catch {}
      }
    });

    // Update stats
    this.updateStats();
  }

  setupUI() {
    this.settingsBar = new SettingsBar({
      container: document.getElementById('settings-bar'),
      onChange: (name, value) => this._applySettingChange(name, value),
    });
    // 3D-only toggle: when off, edges only appear around a selected
    // node. Defaults to ON (always show all edges).
    this.edgesOnlyOnSelect3D = this.settings?.edgesOnlyOnSelect3D === true;
    this.settingsBar.addExtraButton({
      id: 'btn-edges-only-select',
      title: '只显示选中节点连线 (3D)',
      icon: '◇',
      label: 'edges only on select',
      active: this.edgesOnlyOnSelect3D,
      onChange: (next) => {
        this.edgesOnlyOnSelect3D = next;
        if (this.sphere3d) this.sphere3d.setShowAllEdges(!next);
      },
      shouldShow: () => this.layout === 'sphere3d' && !!this.sphere3d,
    });

    // First pass to apply persisted settings
    this._applyUserOverrides();
    this._rebuild();

    this.search = new Search({
      container: document.getElementById('search-section'),
      nodes: this.data.nodes,
      debounceMs: this.settings.searchDebounce,
      onSelect: (nodeId) => this.focusNode(nodeId),
    });

    this.info = new InfoPanel({
      container: document.getElementById('info-section'),
      onNeighborClick: (nodeId) => this.focusNode(nodeId),
    });

    this.legend = new Legend({
      container: document.getElementById('legend-section'),
      items: this.data.legend,
      onToggle: (cid, visible) => this.toggleCommunity(cid, visible),
      onToggleAll: (visible) => this.toggleAllCommunities(visible),
    });

    this.contextMenu = new ContextMenu({
      onFocus: (nodeId) => this.focusNode(nodeId),
      onExplain: (nodeId) => this.explainNode(nodeId),
      onHide: (nodeId) => this.hideNode(nodeId),
      onHighlightNeighbors: (nodeId) => this.highlightNeighbors(nodeId),
    });

    this.updateStats();

    // Floating "exit selection" button — only shown in 3D view when
    // a node is currently selected (highlightNeighbors active).
    const exitBtn = document.getElementById('btn-exit-3d-selection');
    if (exitBtn) {
      exitBtn.addEventListener('click', () => {
        // Call onNodeClick(null) so the unified path resets node
        // selection, neighbor highlight, and toggles the button off.
        this.onNodeClick(null);
      });
    }

    if (this.settings.enableGSAP) {
      requestAnimationFrame(() => {
        animateLegendEntrance(document.getElementById('legend-section'));
        animateStatsCounter(document.getElementById('stats'));
      });
    }
  }

  /**
   * Show or hide the floating "exit selection" button based on
   * whether a node is currently selected. The button only appears in
   * 3D mode, and only while _neighborActive is set.
   */
  _updateExitSelectionButton() {
    const btn = document.getElementById('btn-exit-3d-selection');
    if (!btn) return;
    const show = this.layout === 'sphere3d' && this.sphere3d && this.sphere3d._neighborActive;
    if (show) btn.removeAttribute('hidden');
    else btn.setAttribute('hidden', '');
  }

  /**
   * Swap from vis-network (2D) to Three.js sphere (3D).
   * The 2D vis keeps its data; we just hide its canvas and overlay ours.
   * The 3D renderer builds its own adjacency table from raw.links so
   * 3D never depends on the (hidden) 2D vis for neighbor lookups.
   */
  _enter3D() {
    this.layout = 'sphere3d';
    document.body.dataset.layout = 'sphere3d';
    const c2d = document.getElementById('graph-container');
    const c3d = document.getElementById('graph-container-3d');
    if (c2d) c2d.style.display = 'none';
    if (c3d) c3d.style.display = 'block';
    if (this.sphere3d) return; // already running

    // Use raw node list (includes id, community, color, role).
    // onClick routes through the unified onNodeClick so 2D and 3D
    // share the same role-aware code path.
    this.sphere3d = new Sphere3dRenderer({
      container: c3d,
      nodes: this.raw.nodes,
      links: this.raw.links || this.raw.edges,
      settings: { ...this.settings, edges3d: !this.edgesOnlyOnSelect3D },
      onClick: (nodeId) => this.onNodeClick(nodeId),
      onContext: (nodeId, x, y) => {
        if (this.contextMenu) this.contextMenu.show(nodeId, x, y);
      },
    });
    this.sphere3d.start();
    if (this.settingsBar) this.settingsBar.refreshExtras();
    this._updateExitSelectionButton();
  }

  _exit3D() {
    if (this.sphere3d) {
      this.sphere3d.dispose();
      this.sphere3d = null;
    }
    const c2d = document.getElementById('graph-container');
    const c3d = document.getElementById('graph-container-3d');
    if (c2d) c2d.style.display = '';
    if (c3d) c3d.style.display = 'none';
    if (this.settingsBar) this.settingsBar.refreshExtras();
    this._updateExitSelectionButton();
  }

  setupVis() {
    const container = document.getElementById('graph-container');
    this.vis = new VisRenderer({
      container,
      nodes: this.data.nodes,
      edges: this.data.edges,
      settings: this.settings,
      onClick: (nodeId) => this.onNodeClick(nodeId),
      onHover: (nodeId) => this.onNodeHover(nodeId),
      onContext: (nodeId, x, y) => {
        if (nodeId) this.contextMenu.show(nodeId, x, y);
      },
      onStabilized: () => {
        // Pin each community hub at the centroid of its members so the
        // hub visually represents its cluster instead of being pushed to
        // the periphery by the physics engine.
        if (this.hierarchy?.hubs?.length) {
          this.vis.pinHubsToCentroids(this.hierarchy.hubs);
        }
        if (!this.settings.enableGSAP) return;
        if (this.hierarchy?.levelGroups) {
          animateHierarchicalEntrance(this.vis.network, this.vis.nodesDS, this.hierarchy.levelGroups);
        } else {
          animateNodeEntrance(this.vis.network, this.vis.nodesDS);
        }
      },
    });
    if (this.settings.enableHyperedges && this.data.hyperedges?.length) {
      this.vis.setHyperedges(this.data.hyperedges);
      this.vis.setHullsEnabled(this.settings.hullsEnabled !== false);
    }
  }

  onNodeClick(nodeId) {
    if (!nodeId) {
      this.info.clear();
      if (this.sphere3d) {
        this.sphere3d.resetNeighborHighlight();
        this.sphere3d.highlight(null);
      }
      this._updateExitSelectionButton();
      return;
    }
    const node = this.data.nodes.find((n) => n.id === nodeId);
    if (!node) return;

    const in3D = !!this.sphere3d;
    if (in3D) {
      this.sphere3d.highlight(nodeId);
    } else {
      this.vis.selectNode(nodeId);
    }

    // Branch on role
    if (node.role === 'community_hub' && this.settings.expandOnClick) {
      // Low-tier: toggle member visibility (works in both 2D and 3D)
      const wasExpanded = this.expandedHubs.has(nodeId);
      this._expandHub(node, !wasExpanded);
      return;
    }

    if (node.role === 'community_hub') {
      // High/medium: focus the hub + show all its members + frame them
      if (in3D) {
        this.sphere3d.focusNode(nodeId);
        this.sphere3d.expandHub(nodeId, true);
        const memberIds = (node.members || []).slice(0, 200);
        this.sphere3d.fitToNodes([nodeId, ...memberIds]);
      } else {
        this.vis.selectNode(nodeId);
        this._showHubMembers(nodeId, true);
        this.vis.fitToNodes([nodeId, ...(node.members || [])].slice(0, 200));
      }
      this._showInfo(node);
      return;
    }

    // god or member
    if (in3D) {
      this.sphere3d.focusNode(nodeId);
      this.sphere3d.pulseNode(nodeId);
      // Also dim non-neighbors and brighten neighbor edges so the
      // selection reads as a clear "neighborhood" in the 3D view.
      this.sphere3d.highlightNeighbors(nodeId);
    } else if (this.settings.enableGSAP) {
      pulseNode(this.vis.network, nodeId);
    }

    // Show the floating "exit selection" button in 3D mode.
    this._updateExitSelectionButton();

    const neighbors = (in3D
      ? this.sphere3d.getNeighbors(nodeId)
      : this.vis.network.getConnectedNodes(nodeId)
    ).map((id) => {
      const n = this.data.nodes.find((x) => x.id === id);
      return n || { id, label: id, color: { background: '#555' } };
    });
    this._showInfo(node, neighbors);

    if (this.settings.enableGSAP) {
      requestAnimationFrame(() => {
        const panel = document.getElementById('info-section');
        if (panel) animateNeighborTags(panel);
      });
    }
  }

  _showInfo(node, neighbors = []) {
    // god/hub show with special title
    if (node.role === 'god') {
      const godNeighbors = (this.hierarchy?.hubs || []).filter((h) => {
        // hub is a "neighbor" of god if it has a member with an edge to god
        if (this.sphere3d) {
          // 3D: use sphere3d's adjacency table (built from raw links)
          const godAdj = this.sphere3d._adj.get(node.id) || new Set();
          return h.members.some((m) => godAdj.has(m));
        }
        return h.members.some((m) => this.vis.network.getConnectedNodes(m).includes(node.id));
      });
      this.info.show(
        { ...node, label: `★ ${node.label || node.id}` },
        godNeighbors.map((h) => ({
          id: h.id,
          label: `Community ${h.cid} (${h.memberCount})`,
          color: { background: '#888' },
        })),
      );
    } else if (node.role === 'community_hub') {
      this.info.show(node, []);
    } else {
      this.info.show(node, neighbors);
    }
  }

  onNodeHover(nodeId) {
    // Optional
  }

  focusNode(nodeId) {
    if (this.sphere3d) {
      this.sphere3d.focusNode(nodeId);
      this.onNodeClick(nodeId);
      return;
    }
    this.vis.focusNode(nodeId);
    this.onNodeClick(nodeId);
  }

  toggleCommunity(cid, visible) {
    if (visible) {
      this.hiddenCommunities.delete(cid);
    } else {
      this.hiddenCommunities.add(cid);
    }
    // Collect the affected ids (members + hub) once so we can route
    // both 2D (vis DataSet updates) and 3D (sphere3d.hide/unhide).
    const memberIds = this.data.nodes
      .filter((n) => n.community === cid && n.role === 'member')
      .map((n) => n.id);
    const hubId = `__hub_${cid}`;

    if (this.sphere3d) {
      for (const id of memberIds) {
        if (visible) this.sphere3d.unhide(id);
        else this.sphere3d.hide(id);
      }
      if (visible) this.sphere3d.unhide(hubId);
      else this.sphere3d.hide(hubId);
      return;
    }

    // 2D path
    const memberUpdates = memberIds.map((id) => ({ id, hidden: !visible }));
    memberUpdates.push({ id: hubId, hidden: !visible });
    // Hide the aggregated edges incident to this hub
    const aggEdgeUpdates = this.data.edges
      .filter((e) => e._agg && (e.from === hubId || e.to === hubId))
      .map((e) => ({ id: e.id, hidden: !visible }));
    // Hide internal edges
    const internalEdgeUpdates = this.data.edges
      .filter((e) => e._hubCid === cid)
      .map((e) => ({ id: e.id, hidden: !visible }));

    this.vis.updateNodes(memberUpdates);
    this.vis.updateEdges(aggEdgeUpdates);
    this.vis.updateEdges(internalEdgeUpdates);
  }

  toggleAllCommunities(visible) {
    if (visible) {
      this.hiddenCommunities.clear();
    } else {
      this.data.legend.forEach((l) => this.hiddenCommunities.add(l.cid));
    }
    if (this.sphere3d) {
      for (const n of this.data.nodes) {
        if (visible) this.sphere3d.unhide(n.id);
        else this.sphere3d.hide(n.id);
      }
      return;
    }
    this.vis.updateNodes(this.data.nodes.map((n) => ({ id: n.id, hidden: !visible })));
    this.vis.updateEdges(this.data.edges.map((e) => ({ id: e.id, hidden: !visible })));
  }

  _expandHub(hubNode, expand) {
    const hubId = hubNode.id;
    const memberIds = hubNode.members || [];
    const internalEdgeIds = hubNode.internalEdgeIds || [];

    if (expand) {
      this.expandedHubs.add(hubId);
    } else {
      this.expandedHubs.delete(hubId);
    }

    if (this.sphere3d) {
      this.sphere3d.expandHub(hubId, expand);
      if (expand) this.sphere3d.fitToNodes([hubId, ...memberIds].slice(0, 200));
      return;
    }

    this.vis.updateNodes(memberIds.map((id) => ({ id, hidden: !expand })));
    this.vis.updateEdges(internalEdgeIds.map((id) => ({ id, hidden: !expand })));

    if (expand) {
      this.vis.fitToNodes([hubId, ...memberIds].slice(0, 200));
    }
  }

  _showHubMembers(hubId, expand) {
    const hub = this.data.nodes.find((n) => n.id === hubId);
    if (!hub) return;
    if (expand) this.expandedHubs.add(hubId); else this.expandedHubs.delete(hubId);
    if (this.sphere3d) {
      this.sphere3d.expandHub(hubId, expand);
      return;
    }
    this.vis.updateNodes((hub.members || []).map((id) => ({ id, hidden: !expand })));
    this.vis.updateEdges((hub.internalEdgeIds || []).map((id) => ({ id, hidden: !expand })));
  }

  updateStats() {
    const el = document.getElementById('stats');
    const tierLabel = this.tier === 'high' ? '🚀 High' : this.tier === 'medium' ? '⚡ Medium' : '🐢 Low';
    const modeLabel =
      this.settings.hierarchyMode === 'progressive' ? '↻ progressive' :
      this.settings.hierarchyMode === 'flat' ? '◆ flat' :
      '◐ hub-only';
    const layoutLabel = this.layout === 'radial' ? '◎ radial' : '⌬ force';
    el.innerHTML = `
      ${this.data.nodes.length.toLocaleString()} nodes ·
      ${this.data.edges.length.toLocaleString()} edges ·
      ${this.data.legend.length} communities
      <span class="tier-badge tier-${this.tier}">${tierLabel}</span>
      <span class="tier-badge tier-${this.tier}">${modeLabel}</span>
      <span class="tier-badge tier-${this.tier}">${layoutLabel}</span>
    `;
  }

  hideLoading() {
    const el = document.getElementById('#loading-screen') || document.getElementById('loading-screen');
    if (!el) return;
    if (this.settings.enableGSAP) {
      animateLoadingOut(el);
    } else {
      el.style.opacity = '0';
      el.style.display = 'none';
    }
  }

  explainNode(nodeId) {
    const node = this.data.nodes.find((n) => n.id === nodeId);
    if (!node) return;
    const neighbors = this.sphere3d
      ? this.sphere3d.getNeighbors(nodeId)
      : this.vis.network.getConnectedNodes(nodeId);
    const msg = [
      `🔍 **${node.label}**`,
      ``,
      `**Role:** ${node.role || 'member'}`,
      `**Type:** ${node.fileType || 'unknown'}`,
      `**Community:** ${node.communityName || node.community}`,
      `**Degree:** ${node.degree || 0}`,
      `**Neighbors:** ${neighbors.length}`,
      `**Source:** ${node.sourceFile || '-'}`,
    ].join('\n');
    alert(msg);
  }

  hideNode(nodeId) {
    if (this.sphere3d) {
      this.sphere3d.hide(nodeId);
      return;
    }
    this.vis.nodesDS.update({ id: nodeId, hidden: true });
  }

  highlightNeighbors(nodeId) {
    if (this.sphere3d) {
      this.sphere3d.highlightNeighbors(nodeId);
      this.sphere3d.pulseNode(nodeId);
      return;
    }
    const neighbors = this.vis.network.getConnectedNodes(nodeId);
    this.highlightedNeighbors.forEach((id) => {
      const n = this.data.nodes.find((x) => x.id === id);
      if (n) this.vis.nodesDS.update({ id, color: n.color });
    });
    this.highlightedNeighbors.clear();

    const neighborSet = new Set([nodeId, ...neighbors]);
    this.data.nodes.forEach((n) => {
      if (!neighborSet.has(n.id)) {
        const dimmedColor = { ...n.color };
        dimmedColor.background = dimColor(dimmedColor.background, 0.3);
        dimmedColor.border = dimColor(dimmedColor.border, 0.3);
        this.vis.nodesDS.update({ id: n.id, color: dimmedColor });
        this.highlightedNeighbors.add(n.id);
      }
    });

    const target = this.data.nodes.find((n) => n.id === nodeId);
    if (target) {
      this.vis.nodesDS.update({
        id: nodeId,
        borderWidth: 4,
        color: { ...target.color, border: '#ffffff' },
      });
    }

    neighbors.forEach((id) => pulseNode(this.vis.network, id));
  }
}

function dimColor(hex, factor) {
  const num = parseInt(hex.replace('#', ''), 16);
  const R = Math.round(((num >> 16) & 0xff) * factor);
  const G = Math.round(((num >> 8) & 0xff) * factor);
  const B = Math.round((num & 0xff) * factor);
  return '#' + (0x1000000 + R * 0x10000 + G * 0x100 + B).toString(16).slice(1);
}
