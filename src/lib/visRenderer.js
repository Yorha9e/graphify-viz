import { Network, DataSet } from 'vis-network/standalone';
import { COMMUNITY_COLORS } from './dataAdapter.js';
import { animateFocusNode } from './gsapAnimations.js';

const DEFAULT_SETTINGS = {
  enableShadows: true,
  enableHyperedges: true,
  physicsIterations: 200,
  stabilization: 'full',
  improveLayout: true,
  fontBaseSize: 12,
};

export class VisRenderer {
  constructor({ container, nodes, edges, settings = DEFAULT_SETTINGS, onClick, onHover, onContext, onStabilized }) {
    this.container = container;
    this.onClick = onClick;
    this.onHover = onHover;
    this.onContext = onContext;
    this.onStabilized = onStabilized;
    this.settings = settings;
    this.hullsEnabled = true;

    this.nodesDS = new DataSet(nodes);
    this.edgesDS = new DataSet(edges);

    // Throttle hover for low-end devices
    this._lastHoverTime = 0;
    this._hoverThrottleMs = settings.hoverDebounce ?? 0;

    const isRadial = settings.layout === 'radial';
    this.isRadial = isRadial;
    const physicsConfig = isRadial
      ? {
          // Static layout for radial: all nodes have (x, y, fixed) precomputed.
          // No physics simulation needed.
          enabled: false,
          stabilization: { enabled: false, fit: false, iterations: 0 },
        }
      : {
          enabled: true,
          solver: 'forceAtlas2Based',
          forceAtlas2Based: {
            gravitationalConstant: -60,
            centralGravity: 0.005,
            springLength: 120,
            springConstant: 0.08,
            damping: 0.4,
            avoidOverlap: 0.8,
          },
          stabilization: {
            iterations: settings.physicsIterations,
            fit: true,
          },
        };
    // Fast stabilization = run fewer iterations, no fitting
    if (!isRadial && settings.stabilization === 'fast') {
      physicsConfig.stabilization = {
        iterations: Math.min(80, settings.physicsIterations),
        fit: false,
      };
    }

    this.network = new Network(container, { nodes: this.nodesDS, edges: this.edgesDS }, {
      physics: physicsConfig,
      interaction: {
        hover: true,
        tooltipDelay: 200, // slightly larger to reduce overhead
        hideEdgesOnDrag: true,
        navigationButtons: false,
        keyboard: false,
        hoverConnectedEdges: !isRadial, // enable in radial to show structure
      },
      nodes: {
        shape: 'dot',
        borderWidth: 1.5,
        borderWidthSelected: 3,
      },
      edges: {
        smooth: { type: 'continuous', roundness: 0.2 },
        selectionWidth: 3,
      },
      // Performance: disable improvedLayout on weak devices
      // In radial mode the layout is precomputed — disable improvedLayout
      // so vis does not try to re-layout on top of our polar coords.
      layout: {
        improvedLayout: !isRadial && settings.improveLayout,
      },
    });

    this.setupEvents();
  }

  setupEvents() {
    let hoveredNodeId = null;
    let lastClickTime = 0;
    const CLICK_DEBOUNCE = 120;

    this.network.on('hoverNode', (params) => {
      const now = Date.now();
      if (this._hoverThrottleMs > 0 && now - this._lastHoverTime < this._hoverThrottleMs) {
        return;
      }
      this._lastHoverTime = now;
      hoveredNodeId = params.node;
      this.container.style.cursor = 'pointer';
      if (this.onHover) this.onHover(params.node);
    });

    this.network.on('blurNode', () => {
      hoveredNodeId = null;
      this.container.style.cursor = 'default';
      if (this.onHover) this.onHover(null);
    });

    const fireClick = (nodeId) => {
      const now = Date.now();
      if (now - lastClickTime < CLICK_DEBOUNCE) return;
      lastClickTime = now;
      this.onClick(nodeId);
    };

    this.network.on('click', (params) => {
      if (params.nodes.length > 0) {
        fireClick(params.nodes[0]);
        this.network.selectNodes([params.nodes[0]]);
      } else if (hoveredNodeId === null) {
        fireClick(null);
      }
    });

    this.container.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nodeId = hoveredNodeId || this._getNodeAtEvent(e);
      if (nodeId && this.onContext) {
        this.onContext(nodeId, e.clientX, e.clientY);
      }
    });

    if (this.isRadial) {
      // Static layout: stabilization event will never fire. Fire immediately
      // so the App.js callback (centroid pinning, animation, fit) runs.
      setTimeout(() => {
        if (this.onStabilized) this.onStabilized();
      }, 0);
    } else {
      this.network.once('stabilizationIterationsDone', () => {
        this.network.setOptions({ physics: { enabled: false } });
        if (this.onStabilized) this.onStabilized();
      });
    }
  }

  addNodes(extraNodes) {
    if (!extraNodes || !extraNodes.length) return;
    this.nodesDS.update(extraNodes);
  }

  addEdges(extraEdges) {
    if (!extraEdges || !extraEdges.length) return;
    this.edgesDS.update(extraEdges);
  }

  updateNodes(updates) {
    if (!updates || !updates.length) return;
    this.nodesDS.update(updates);
  }

  /**
   * Atomically replace the network's data. Use this on mode changes,
   * not clear()+add() — vis-data's two-step replacement can leave
   * stale items in the DataSet's internal index, which then surface
   * as orphan nodes that have no incoming edges and look like
   * "ghost" hubs.
   */
  setData(nodes, edges) {
    // Recreate both DataSets from scratch. This is the only way to
    // guarantee no stale items remain in vis-data's internal index —
    // remove()+update() has subtle interactions with vis-network's
    // ghost-node creation that can leave "fixed-position unresponsive"
    // hub nodes behind in the rendered Network even after the DataSet
    // is logically clean. Fresh DataSet = guaranteed clean state.
    this.nodesDS = new DataSet(nodes || []);
    this.edgesDS = new DataSet(edges || []);
    // Hand the new DataSets to the Network. This also drops any
    // ghost nodes vis-network had auto-created from prior edge refs.
    this.network.setData({ nodes: this.nodesDS, edges: this.edgesDS });
  }

  updateEdges(updates) {
    if (!updates || !updates.length) return;
    this.edgesDS.update(updates);
  }

  fitToNodes(nodeIds) {
    try {
      this.network.fit({ nodes: nodeIds, animation: { duration: 600, easingFunction: 'easeInOutQuad' } });
    } catch {
      this.network.fit({ animation: { duration: 600, easingFunction: 'easeInOutQuad' } });
    }
  }

  /**
   * Re-stabilize the network. Use after a dataset rebuild so the new
   * nodes get a fresh layout pass instead of inheriting the previous
   * physics state (which causes all hubs to collapse into one cluster).
   */
  restabilize() {
    // Stash and disable physics, then re-enable + run stabilization
    try {
      this.network.setOptions({ physics: { enabled: true } });
      this.network.stabilize();
    } catch (e) {
      console.warn('[VisRenderer] restabilize failed:', e);
    }
  }

  /**
   * Re-apply the configured physics options (e.g. when tier changes).
   */
  applyPhysicsSettings(settings) {
    const isRadial = settings.layout === 'radial';
    this.isRadial = isRadial;
    const physicsConfig = isRadial
      ? {
          enabled: false,
          stabilization: { enabled: false, fit: false, iterations: 0 },
        }
      : {
          enabled: true,
          solver: 'forceAtlas2Based',
          forceAtlas2Based: {
            gravitationalConstant: -60,
            centralGravity: 0.005,
            springLength: 120,
            springConstant: 0.08,
            damping: 0.4,
            avoidOverlap: 0.8,
          },
          stabilization: {
            iterations: settings.physicsIterations,
            fit: true,
          },
        };
    if (!isRadial && settings.stabilization === 'fast') {
      physicsConfig.stabilization = {
        iterations: Math.min(80, settings.physicsIterations),
        fit: false,
      };
    }
    this.network.setOptions({ physics: physicsConfig });
  }

  /**
   * Pin each community hub at the centroid of its members' current positions.
   * Use this AFTER physics stabilizes so hubs visually represent their cluster.
   */
  pinHubsToCentroids(hubs) {
    if (!hubs || !hubs.length) return;
    const updates = [];
    for (const hub of hubs) {
      const memberIds = hub.members || [];
      if (memberIds.length === 0) continue;
      let sumX = 0, sumY = 0, n = 0;
      for (const mid of memberIds) {
        try {
          const pos = this.network.getPositions([mid])[mid];
          if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
            sumX += pos.x;
            sumY += pos.y;
            n++;
          }
        } catch {}
      }
      if (n === 0) continue;
      const cx = sumX / n;
      const cy = sumY / n;
      updates.push({ id: hub.id, x: cx, y: cy, fixed: { x: true, y: true } });
    }
    if (updates.length) this.nodesDS.update(updates);
  }

  setupHyperedgeCanvas(nodes, edges) {
    // Hyperedge rendering is simplified for this rewrite;
    // full implementation would read raw.hyperedges and draw polygons on afterDrawing.
  }

  setHyperedges(hyperedges) {
    this.hyperedges = hyperedges || [];
    // Always re-bind so toggling re-attaches the listener
    this.network.off('afterDrawing', this._onAfterDraw);
    this._onAfterDraw = (ctx) => this._drawHyperedges(ctx);
    this.network.on('afterDrawing', this._onAfterDraw);
  }

  setHullsEnabled(enabled) {
    this.hullsEnabled = enabled;
  }

  _drawHyperedges(ctx) {
    if (this.hullsEnabled === false) return;
    if (!this.hyperedges || !this.hyperedges.length) return;

    for (const h of this.hyperedges) {
      const positions = (h.nodes || [])
        .map((nid) => {
          try {
            return this.network.getPositions([nid])[nid];
          } catch {
            return null;
          }
        })
        .filter((p) => p !== undefined && p !== null);

      if (positions.length < 3) continue;

      ctx.save();
      ctx.globalAlpha = 0.10;
      ctx.fillStyle = '#6366f1';
      ctx.strokeStyle = '#6366f1';
      ctx.lineWidth = 1.5;

      // Centroid + expanded hull
      const cx = positions.reduce((s, p) => s + p.x, 0) / positions.length;
      const cy = positions.reduce((s, p) => s + p.y, 0) / positions.length;
      const expanded = positions.map((p) => ({
        x: cx + (p.x - cx) * 1.12,
        y: cy + (p.y - cy) * 1.12,
      }));

      ctx.beginPath();
      ctx.moveTo(expanded[0].x, expanded[0].y);
      for (let i = 1; i < expanded.length; i++) {
        ctx.lineTo(expanded[i].x, expanded[i].y);
      }
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.35;
      ctx.stroke();

      // Label
      if (h.label) {
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = '#a5b4fc';
        ctx.font = '500 10px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(h.label, cx, cy);
      }

      ctx.restore();
    }
  }

  selectNode(nodeId) {
    this.network.selectNodes([nodeId]);
  }

  async focusNode(nodeId) {
    await animateFocusNode(this.network, nodeId);
    this.selectNode(nodeId);
  }

  getConnectedNodes(nodeId) {
    return this.network.getConnectedNodes(nodeId);
  }

  _getNodeAtEvent(e) {
    const rect = this.container.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    return this.network.getNodeAt({ x, y });
  }
}
