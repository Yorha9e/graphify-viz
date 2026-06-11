/**
 * sphere3dRenderer — Three.js InstancedMesh view of the graph.
 *
 * Receives the sphereLayout output and renders all nodes as a single
 * InstancedMesh (1 draw call for the dots), plus a LineSegments mesh
 * for edges. Color per-instance via setColorAt.
 *
 * Lifecycle:
 *   const r = new Sphere3dRenderer({ container, layout, edges });
 *   r.start();                  // begin animation loop
 *   r.dispose();                // free GPU resources
 */
// Three.js + GSAP are loaded as UMD globals via <script> tag in index.html.
// This keeps the dist/ portable (no node_modules required when shipped
// inside the Python package).
// OrbitControls is bundled as a UMD that attaches to THREE.OrbitControls.
const THREE = window.THREE;
const OrbitControls = THREE && THREE.OrbitControls;
const gsap = window.gsap;
if (!THREE || !OrbitControls || !gsap) {
  throw new Error('sphere3dRenderer requires THREE, OrbitControls, and GSAP to be loaded globally');
}

const _color = new THREE.Color();
const _dummy = new THREE.Object3D();
const _raycaster = new THREE.Raycaster();
const _mouseNDC = new THREE.Vector2();
import { computeSphereLayout } from './sphereLayout.js';

export class Sphere3dRenderer {
  constructor({ container, nodes, links, edges, settings, onHover, onClick, onContext }) {
    this.container = container;
    this.nodes = nodes;
    // Edges fallback: App.js may pass either `links` or `edges` (or both).
    const linkList = links || edges;
    this.links = linkList;
    this.settings = settings || {};
    this.onHover = onHover;
    this.onClick = onClick;
    this.onContext = onContext;

    // Adjacency table: built from raw links, independent of vis-network.
    // Used for neighbors / degree queries so 3D never depends on the
    // (possibly hidden) 2D renderer.
    this._adj = new Map();
    for (const n of nodes) this._adj.set(n.id, new Set());
    for (const l of linkList) {
      if (this._adj.has(l.source)) this._adj.get(l.source).add(l.target);
      if (this._adj.has(l.target)) this._adj.get(l.target).add(l.source);
    }

    // Compute layout (Fibonacci sphere + ellipsoid — see sphereLayout.js)
    this.layout = computeSphereLayout(nodes, linkList, { radius: 1.0 });
    this.idIndex = new Map(this.layout.map((n, i) => [n.id, i]));

    // Per-node persistent state. _flushUpdates reads from here, NOT from
    // the GSAP proxy. The proxy is only used during the entrance tween.
    // Default color is the sentinel RGB(0,0,0) so the custom shader
    // uses the community palette for untouched nodes. highlight / hide /
    // dim set non-zero colors as overrides.
    this._state = new Map();
    for (const n of this.layout) {
      const baseScale = (n.role === 'community_hub' || n.role === 'god') ? 2.0 : 1.0;
      this._state.set(n.id, {
        color: '__palette__',
        colorObj: new THREE.Color(0, 0, 0),
        scale: baseScale,
        baseScale,
        alpha: 1.0,
        hidden: false,
      });
    }

    this._highlightedId = null;
    this._neighborActive = null;

    // Whether to show ALL edges at all times, or only the
    // neighbor-edges of the currently selected node. Default true.
    // Toggle via setShowAllEdges().
    this._showAllEdges = settings?.edges3d !== false;

    // Edges as index pairs (l.relation is unused, drop it)
    this.edges = [];
    for (const l of linkList) {
      const a = this.idIndex.get(l.source);
      const b = this.idIndex.get(l.target);
      if (a != null && b != null) this.edges.push([a, b]);
    }

    this._initThree();
    this._buildMesh();
    this._buildEdges();
    this._bindEvents();
    this._setupEntrance();
  }

  _initThree() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    // Solid dark background — gives fog/bloom something to fade into
    // and makes the colored nodes pop. Slightly lighter than before so
    // the sphere reads as "dim space" rather than "pitch black".
    this.scene.background = new THREE.Color(0x0b0b14);
    // Softer fog so far-side nodes remain visible (was 0.18 → 0.10).
    this.scene.fog = new THREE.FogExp2(0x0b0b14, 0.10);

    this.camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 100);
    this.camera.position.set(0, 0, 3.2);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    // ACES filmic tone mapping — better contrast on saturated palette.
    // Exposure bumped to 1.35 so unlit basic-material nodes pop more.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.35;
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    // Lighting setup. The InstancedMesh uses MeshBasicMaterial which is
    // unlit, so lights don't directly affect its color — but we keep
    // them on the scene for two reasons:
    //   1. Any future mesh additions (e.g. hub halos, fog volumes)
    //      will already see the lighting and "just work".
    //   2. Three.js's scene-wide fog reads its color from the
    //      background, so we don't need lights for the dim effect.
    // We use two soft directional lights to make the depth feel less
    // flat when other (lit) objects are added later.
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 0.7);
    keyLight.position.set(5, 5, 5);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x88aaff, 0.4);
    fillLight.position.set(-5, -3, 2);
    this.scene.add(fillLight);

    // Tiny rim light from the back to separate nodes from the
    // background and give the sphere a soft glow on the dark side.
    const rimLight = new THREE.DirectionalLight(0xffffff, 0.3);
    rimLight.position.set(0, 0, -5);
    this.scene.add(rimLight);

    // Group for the whole thing so we can auto-rotate cleanly
    this.root = new THREE.Group();
    this.scene.add(this.root);

    // OrbitControls — zoom (wheel), pan (right-drag), rotate (left-drag).
    // Replaces the broken mouse-parallax code.
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enableZoom = true;
    this.controls.enablePan = true;
    this.controls.enableRotate = true;
    // No minDistance / maxDistance limits so the user can pull the
    // camera anywhere. The previous fixed range (1.4..12) clipped the
    // auto-rotate orbit and made it feel like the camera was "locked".
    this.controls.minDistance = 0.3;
    this.controls.maxDistance = 50;
    // OrbitControls.autoRotate rotates the camera around the current
    // controls.target — that means focusNode() can move the target
    // and the orbit happens to that point, not to a stale origin. A
    // hand-rolled root.rotation.y would not respect target changes,
    // which is what caused the "camera jumps back" feel when the
    // user picked a near-center node.
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.6;
  }

  _buildMesh() {
    const N = this.layout.length;

    // Pick geometry: bigger node = larger icosahedron. Adjust by node role.
    const baseGeo = new THREE.IcosahedronGeometry(0.012, 0);

    // Per-instance community id + role flag + optional color override,
    // all fed to a custom shader. The community palette gives
    // high-contrast colors per community; the override attribute lets
    // highlight / hide / dim temporarily paint individual nodes
    // without going through setColorAt (which interacts badly with
    // the vColor path in MeshBasicMaterial and was producing a black
    // mesh on this codebase).
    const commArr = new Float32Array(N);
    const roleArr = new Float32Array(N); // 0=member, 1=hub, 2=god
    const overrideArr = new Float32Array(N * 3); // RGB override; (-1,-1,-1) = use palette
    const alphaArr = new Float32Array(N); // per-instance alpha; default 1.0
    for (let i = 0; i < N; i++) {
      const n = this.layout[i];
      commArr[i] = (n.community ?? 0) % 256;
      if (n.role === 'god') roleArr[i] = 2;
      else if (n.role === 'community_hub') roleArr[i] = 1;
      else roleArr[i] = 0;
      // Default: no override, let shader use the community palette.
      overrideArr[i * 3 + 0] = -1;
      overrideArr[i * 3 + 1] = -1;
      overrideArr[i * 3 + 2] = -1;
      alphaArr[i] = 1.0;
    }
    this._overrideAttr = new THREE.InstancedBufferAttribute(overrideArr, 3);
    this._alphaAttr = new THREE.InstancedBufferAttribute(alphaArr, 1);
    baseGeo.setAttribute('aCommunity', new THREE.InstancedBufferAttribute(commArr, 1));
    baseGeo.setAttribute('aRole', new THREE.InstancedBufferAttribute(roleArr, 1));
    baseGeo.setAttribute('aColorOverride', this._overrideAttr);
    baseGeo.setAttribute('aAlpha', this._alphaAttr);

    // 256-slot community palette, sampled with golden-angle HSL so
    // adjacent community IDs land on perceptually distant hues.
    const PALETTE_SIZE = 256;
    const palette = new Float32Array(PALETTE_SIZE * 3);
    for (let i = 0; i < PALETTE_SIZE; i++) {
      const h = (i * 0.6180339887) % 1;   // golden angle
      const s = 0.85;
      const l = 0.62;
      const c = new THREE.Color().setHSL(h, s, l);
      palette[i * 3 + 0] = c.r;
      palette[i * 3 + 1] = c.g;
      palette[i * 3 + 2] = c.b;
    }

    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      // transparent: true so we can drive per-instance opacity via
      // the aAlpha attribute (highlightNeighbors uses it to fade
      // unrelated nodes to 0.15).
      transparent: true,
      depthWrite: true,
    });
    material.fog = true;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uPalette = { value: palette };
      shader.uniforms.uPaletteSize = { value: PALETTE_SIZE };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `
          #include <common>
          attribute float aCommunity;
          attribute float aRole;
          attribute vec3 aColorOverride;
          attribute float aAlpha;
          varying float vCommunity;
          varying float vRole;
          varying vec3 vColorOverride;
          varying float vAlpha;
          `,
        )
        .replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vCommunity = aCommunity;
          vRole = aRole;
          vColorOverride = aColorOverride;
          vAlpha = aAlpha;
          `,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `
          #include <common>
          uniform vec3 uPalette[${PALETTE_SIZE}];
          uniform float uPaletteSize;
          varying float vCommunity;
          varying float vRole;
          varying vec3 vColorOverride;
          varying float vAlpha;
          `,
        )
        .replace(
          'vec4 diffuseColor = vec4( diffuse, opacity );',
          `
          int idx = int(mod(vCommunity + 0.5, uPaletteSize));
          vec3 commColor = uPalette[idx];
          // Role-based brightness: god ~1.5x (nearly white-bright),
          // hub ~1.7x (clearly stands out), member 1.0x baseline.
          float roleBoost = (vRole > 1.5) ? 1.5
                            : (vRole > 0.5) ? 1.7
                            : 1.0;
          // Members get a touch of desaturation so hubs stand out,
          // but not as much as before so the whole sphere stays vivid.
          if (vRole < 0.5) {
            float l = dot(commColor, vec3(0.299, 0.587, 0.114));
            commColor = mix(vec3(l), commColor, 0.92);
          }
          vec3 finalColor = commColor * roleBoost;
          // Per-instance override: any channel > 0 means "use this
          // color" (highlight=white, hide=black, dim=#222233, etc).
          // We deliberately do NOT use vColor (Three.js's
          // instanceColor varying) here — that path interacts with
          // the basic-material color tint and produced an all-black
          // mesh on the previous revision.
          if (vColorOverride.r > 0.0 || vColorOverride.g > 0.0 || vColorOverride.b > 0.0) {
            finalColor = vColorOverride;
          }
          vec4 diffuseColor = vec4(finalColor, opacity * vAlpha);
          `,
        );
      material.userData.shader = shader;
    };

    this.mesh = new THREE.InstancedMesh(baseGeo, material, N);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < N; i++) {
      const n = this.layout[i];
      _dummy.position.set(n.x, n.y, n.z);
      // Hubs / community centers: slightly larger
      const isHub = n.role === 'community_hub' || n.role === 'god';
      const s = isHub ? 2.0 : 1.0;
      _dummy.scale.setScalar(s);
      _dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);

      // Color is fully driven by the aColorOverride attribute (-1,-1,-1
      // = use palette). No setColorAt needed; the per-instance color
      // path interacts badly with MeshBasicMaterial on this stack.
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.mesh);
  }

  _buildEdges() {
    if (!this.edges.length) return;
    // We need per-segment control over opacity and color so that
    // highlightNeighbors can brighten exactly the lines that connect
    // the picked node to its 1-hop neighbors while fading the rest.
    // Three.js's LineBasicMaterial supports per-vertex color, and
    // `transparent: true` + per-vertex alpha isn't directly available
    // — but we can fake alpha by writing colors in pre-multiplied
    // space: blend the line color with the background. We use an
    // approach where the entire line color encodes the per-edge state
    // (default = background-tinted; highlighted = bright blue; dimmed
    // = even more faded).
    const N = this.edges.length;
    const positions = new Float32Array(N * 2 * 3);
    const colors = new Float32Array(N * 2 * 3);
    // Default line color = #ffffff (white) at 0.12 opacity equivalent.
    // LineBasicMaterial.opacity is applied uniformly; per-vertex
    // colors are applied additively with vertexColor, but opacity
    // blends as a final multiplier. The trick: write a dark RGB for
    // a "dim" edge, a slightly bright RGB for an "active" edge, and
    // let material.opacity control the overall transparency.
    for (let i = 0; i < N; i++) {
      const [a, b] = this.edges[i];
      const na = this.layout[a], nb = this.layout[b];
      const p = i * 6;
      positions[p + 0] = na.x; positions[p + 1] = na.y; positions[p + 2] = na.z;
      positions[p + 3] = nb.x; positions[p + 4] = nb.y; positions[p + 5] = nb.z;
      // Default color for all edges = mid-gray (the material's
      // vertexColors mode multiplies by material.color so we use
      // white here; opacity is set in the material).
      colors[p + 0] = 1; colors[p + 1] = 1; colors[p + 2] = 1;
      colors[p + 3] = 1; colors[p + 4] = 1; colors[p + 5] = 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // Per-vertex alpha so we can hide individual edges when in
    // "edges only on select" mode without tinting them a dark color
    // (which would look like "black lines" over the scene).
    const alphaArr = new Float32Array(N * 2);
    const startAlpha = this._showAllEdges ? 1.0 : 0.0;
    for (let i = 0; i < N; i++) {
      alphaArr[i * 2 + 0] = startAlpha;
      alphaArr[i * 2 + 1] = startAlpha;
    }
    this._edgeAlphaAttr = new THREE.BufferAttribute(alphaArr, 1);
    geo.setAttribute('aEdgeAlpha', this._edgeAlphaAttr);
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `
          #include <common>
          attribute float aEdgeAlpha;
          varying float vEdgeAlpha;
        `)
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vEdgeAlpha = aEdgeAlpha;
        `);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `
          #include <common>
          varying float vEdgeAlpha;
        `)
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
          vec4 diffuseColor = vec4( diffuse, opacity * vEdgeAlpha );
        `);
    };
    this.edgeLines = new THREE.LineSegments(geo, mat);
    this.edgeLines.renderOrder = 1; // render after nodes so they don't get z-fought away
    this.root.add(this.edgeLines);
  }

  /**
   * Toggle whether all edges are shown at all times, or only
   * neighbor edges of the currently selected node.
   *
   * Two states:
   *  - showAllEdges = true  → all edges visible (dim white, opacity 0.22)
   *  - showAllEdges = false → only neighbor edges visible (no idle edges)
   *
   * In both states, when a node is selected, the 1-hop edges brighten
   * to cyan. The difference is what idle (unselected) edges look like.
   */
  setShowAllEdges(value) {
    const next = !!value;
    if (this._showAllEdges === next) return;
    this._showAllEdges = next;
    if (!this.edgeLines) return;
    // With an active selection, re-run highlightNeighbors so the
    // per-edge colors reflect the new mode (bright cyan for the
    // selected node's edges, transparent-background for the rest).
    if (this._neighborActive) {
      this.highlightNeighbors(this._neighborActive.nodeId);
    } else {
      // No selection: paint all edges with the mode-appropriate color.
      //  - showAllEdges: white at low opacity
      //  - hide-when-idle: same as scene background so they blend in
      this._paintAllEdgesIdle();
      this.dirty = true;
    }
  }

  /**
   * Paint every edge to its idle state for the current mode.
   * Called when there is no active selection, OR when leaving a
   * selection while staying in the same mode.
   *
   * In "edges only on select" mode, non-neighbor edges are made
   * fully transparent by writing alpha=0.0 per-vertex. We use a
   * per-vertex color buffer where the *color* is white (matching
   * scene background blending) and the *alpha* is the per-edge
   * opacity: 1.0 for visible edges, 0.0 for hidden ones. The
   * material is set transparent and the per-vertex alpha controls
   * what renders.
   *
   * However, LineBasicMaterial only supports per-vertex *color*, not
   * per-vertex alpha. To work around this, we set a per-edge
   * scalar attribute `aEdgeAlpha` and inject it into the fragment
   * shader as the per-segment opacity. If the shader compile fails
   * (e.g. on old WebGL contexts), we fall back to writing the edge
   * color as the scene background and setting material.opacity to
   * 0 so the rest of the page shows through. This avoids the "dark
   * line" problem entirely.
   */
  _paintAllEdgesIdle() {
    if (!this.edgeLines) return;
    const colArr = this.edgeLines.geometry.attributes.color.array;
    const N = this.edges.length;
    const alphaAttr = this._edgeAlphaAttr;
    if (alphaAttr) {
      // Use per-vertex alpha attribute. 0 for hidden, 1 for visible.
      const target = this._showAllEdges ? 1.0 : 0.0;
      for (let i = 0; i < N; i++) {
        const o = i * 6;
        // Color always white — we modulate alpha per vertex.
        colArr[o + 0] = 1; colArr[o + 1] = 1; colArr[o + 2] = 1;
        colArr[o + 3] = 1; colArr[o + 4] = 1; colArr[o + 5] = 1;
        alphaAttr.array[i * 2 + 0] = target;
        alphaAttr.array[i * 2 + 1] = target;
      }
      alphaAttr.needsUpdate = true;
      this.edgeLines.geometry.attributes.color.needsUpdate = true;
      this.edgeLines.material.opacity = 1.0;
      this.edgeLines.material.needsUpdate = true;
    } else {
      // Fallback: paint edges with background color so they
      // visually disappear regardless of opacity.
      const bg = this.scene.background;
      for (let i = 0; i < N; i++) {
        const o = i * 6;
        colArr[o + 0] = bg.r; colArr[o + 1] = bg.g; colArr[o + 2] = bg.b;
        colArr[o + 3] = bg.r; colArr[o + 4] = bg.g; colArr[o + 5] = bg.b;
      }
      this.edgeLines.geometry.attributes.color.needsUpdate = true;
      this.edgeLines.material.opacity = this._showAllEdges ? 0.22 : 0.0;
      this.edgeLines.material.needsUpdate = true;
    }
    this.dirty = true;
  }

  _setupEntrance() {
    // Start with everything scaled to 0; GSAP stagger expand from each
    // node's home position (we use the proxy-object pattern from
    // gsap-performance to keep 1907 instances as ONE tween).
    const proxies = this.layout.map((n) => ({
      x: n.x, y: n.y, z: n.z,
      sx: 0, sy: 0, sz: 0,
    }));
    this._proxies = proxies;

    // Dirty flag — flushUpdates() copies state into the instance
    // matrix ONCE per frame instead of per GSAP onUpdate.
    this.dirty = false;

    // Reduce GSAP's onUpdate frequency so the proxy-to-matrix copy is
    // cheap. With 1907 instances, doing 1907 setMatrixAt calls per RAF
    // tick is wasteful when GSAP itself runs at 60+ Hz.
    if (gsap.ticker && typeof gsap.ticker.lagSmoothing === 'function') {
      gsap.ticker.lagSmoothing(500);
    }

    // Tween target scale is read from _state (so we can re-derive
    // baseScale if the user toggles a hub role / re-tints).
    gsap.to(proxies, {
      sx: (i) => this._state.get(this.layout[i].id).baseScale,
      sy: (i) => this._state.get(this.layout[i].id).baseScale,
      sz: (i) => this._state.get(this.layout[i].id).baseScale,
      duration: 1.4,
      ease: 'power3.out',
      stagger: { amount: 1.0, from: 'random' },
      onUpdate: () => {
        // Mark dirty; flushUpdates() will copy state → matrices
        // once per render frame.
        this.dirty = true;
      },
      onComplete: () => {
        // Entrance finished. Lock each _state.scale at its baseScale
        // (the GSAP tween's final value) so subsequent _flushUpdates
        // calls use state, not the proxy. This prevents highlight /
        // hide / pulse from being clobbered by a stale proxy.
        for (let i = 0; i < this.layout.length; i++) {
          const st = this._state.get(this.layout[i].id);
          if (st) st.scale = st.baseScale;
        }
        this.dirty = true;
      },
    });
  }

  /**
   * Apply dirty state changes to the instance matrix exactly once per
   * render frame. Called from the RAF tick before renderer.render().
   * Reads from this._state (not the GSAP proxy) so post-entrance
   * mutations (highlight, hide, pulse, focus-induced changes) stick.
   */
  _flushUpdates() {
    if (!this.dirty) return;
    const proxies = this._proxies;
    const overrideArr = this._overrideAttr?.array;
    for (let i = 0; i < proxies.length; i++) {
      const p = proxies[i];
      const id = this.layout[i].id;
      const st = this._state.get(id);
      if (!st) continue;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.scale.setScalar(st.hidden ? 0 : st.scale);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      // Per-instance color override is now driven by an
      // InstancedBufferAttribute (aColorOverride), not setColorAt —
      // see _buildMesh. (-1,-1,-1) means "let the shader use the
      // community palette"; any other triple is the override color.
      if (overrideArr) {
        const r = st.color === '__palette__' ? -1 : st.colorObj.r;
        const g = st.color === '__palette__' ? -1 : st.colorObj.g;
        const b = st.color === '__palette__' ? -1 : st.colorObj.b;
        overrideArr[i * 3 + 0] = r;
        overrideArr[i * 3 + 1] = g;
        overrideArr[i * 3 + 2] = b;
      }
      if (this._alphaAttr) {
        this._alphaAttr.array[i] = st.hidden ? 0.0 : st.alpha;
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this._overrideAttr) this._overrideAttr.needsUpdate = true;
    if (this._alphaAttr) this._alphaAttr.needsUpdate = true;
    this.dirty = false;
  }

  _bindEvents() {
    this._onResize = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);

    // Pointer events on the canvas — InstancedMesh raycasting picks
    // the instance (one of 1907 nodes).  We forward to the App's
    // onHover / onClick so 3D mode matches 2D mode UX.
    const dom = this.renderer.domElement;
    this._onPointerMove = (e) => this._handlePointer(e, true);
    this._onPointerDown = (e) => this._handlePointer(e, false);
    dom.addEventListener('pointermove', this._onPointerMove);
    dom.addEventListener('pointerdown', this._onPointerDown);

    // Right-click (context menu) for hub expand/collapse.
    this._onContext = (e) => {
      e.preventDefault();
      const id = this._pickAt(e);
      if (id && this.onContext) this.onContext(id, e.clientX, e.clientY);
    };
    dom.addEventListener('contextmenu', this._onContext);
  }

  /**
   * Convert a pointer event to NDC and raycast against the InstancedMesh.
   * Returns the node id of the closest hit, or null.
   */
  _pickAt(e) {
    if (!this.mesh) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const x = (e.clientX != null ? e.clientX : e.offsetX) - rect.left;
    const y = (e.clientY != null ? e.clientY : e.offsetY) - rect.top;
    // Skip raycast when pointer is outside canvas (defensive)
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
    _mouseNDC.x = (x / rect.width) * 2 - 1;
    _mouseNDC.y = -(y / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_mouseNDC, this.camera);
    // InstancedMesh raycasting returns an array of intersections sorted
    // by distance; we only care about the closest hit.
    const hits = _raycaster.intersectObject(this.mesh, false);
    if (!hits.length) return null;
    const inst = hits[0].instanceId;
    if (inst == null) return null;
    return this.layout[inst].id;
  }

  _handlePointer(e, isHover) {
    const id = this._pickAt(e);
    if (isHover) {
      this.container.style.cursor = id ? 'pointer' : 'default';
      if (this.onHover) this.onHover(id);
    } else if (id && this.onClick) {
      // Only treat as click for primary button or touch; right-button is
      // handled by the contextmenu listener above.
      if (e.button === 0) this.onClick(id);
    }
  }

  // Exposed for testing
  _pickForTest(x, y) {
    return this._pickAt({ clientX: x, clientY: y });
  }

  /**
   * Programmatically highlight a single node (called by App.js after
   * search/legend/external actions). Restores the previous highlight
   * if any. Only mutates _state + sets dirty — _flushUpdates applies
   * the change on the next frame, so the highlight is NOT clobbered
   * by the GSAP entrance proxy.
   */
  highlight(nodeId) {
    if (!this.mesh) return;
    if (this._highlightedId === nodeId) return;
    // Restore the previous one (if any) by resetting its _state entry.
    // Sentinel RGB(0,0,0) means "let the shader use the community
    // palette" — that's the default state. Any non-zero color
    // (highlight=white, hide=black, dim=#222233) overrides.
    if (this._highlightedId != null) {
      const prevSt = this._state.get(this._highlightedId);
      if (prevSt) {
        prevSt.color = '__palette__';
        prevSt.colorObj.setRGB(0, 0, 0);
        prevSt.scale = prevSt.baseScale;
      }
    }
    this._highlightedId = nodeId;
    if (nodeId == null) {
      this.dirty = true;
      return;
    }
    const st = this._state.get(nodeId);
    if (!st) return;
    st.color = '#ffffff';
    st.colorObj.set('#ffffff');
    st.scale = st.baseScale * 1.6;
    this.dirty = true;
  }

  // ─────────────────────────────────────────────────────────────────
  // Public API: graph operations mirror the 2D VisRenderer surface
  // ─────────────────────────────────────────────────────────────────

  /**
   * One-hop neighbor lookup via the adjacency table built at
   * construction time. Returns string[] (may be empty).
   */
  getNeighbors(id) {
    const set = this._adj.get(id);
    return set ? Array.from(set) : [];
  }

  /**
   * Hide a single node (rendered with scale 0 + black color). Idempotent.
   * Hidden nodes can still be picked up by raycast (the mesh is the
   * same InstancedMesh); for a full removal, use setHidden on a Set.
   */
  hide(id) {
    const st = this._state.get(id);
    if (!st || st.hidden) return;
    st.hidden = true;
    st.color = '#000000';
    st.colorObj.set('#000000');
    st.scale = 0;
    this.dirty = true;
  }

  /**
   * Restore a hidden node. Idempotent.
   */
  unhide(id) {
    const st = this._state.get(id);
    if (!st || !st.hidden) return;
    st.hidden = false;
    // Sentinel: shader uses community palette
    st.color = '__palette__';
    st.colorObj.setRGB(0, 0, 0);
    st.scale = st.baseScale;
    this.dirty = true;
  }

  /**
   * Batch hide/unhide from a Set of node ids. Any id not in the set
   * is unhidden (restored to its base color/scale).
   */
  setHidden(idSet) {
    for (const [id, st] of this._state) {
      if (idSet.has(id)) {
        if (!st.hidden) {
          st.hidden = true;
          st.color = '#000000';
          st.colorObj.set('#000000');
          st.scale = 0;
        }
      } else if (st.hidden) {
        st.hidden = false;
        st.color = '__palette__';
        st.colorObj.setRGB(0, 0, 0);
        st.scale = st.baseScale;
      }
    }
    this.dirty = true;
  }

  /**
   * Highlight the 1-hop neighborhood of nodeId.
   *
   * - Selected node + its neighbors: full color, alpha 1.0 (boosted).
   * - Non-neighbor nodes: keep community palette but fade to 0.15 alpha
   *   (translucent, not black) so the highlighted subgraph reads cleanly.
   * - Edges: each edge has its own per-vertex color. We re-color
   *   neighbor edges to bright cyan and fade the rest to nearly black,
   *   so the picked node's connections pop out.
   */
  highlightNeighbors(nodeId) {
    this.resetNeighborHighlight();
    const nbArr = this.getNeighbors(nodeId);
    if (!nbArr.length) return;
    const nbSet = new Set(nbArr);
    const target = new Set([nodeId, ...nbArr]);

    // Dim non-neighbor nodes — keep their community color, only lower
    // alpha so the highlighted set still reads on a colored backdrop.
    for (const [id, st] of this._state) {
      if (target.has(id)) continue;
      st.color = '__palette__';     // keep palette
      st.colorObj.setRGB(0, 0, 0);  // sentinel: shader uses palette
      st.alpha = 0.15;              // but very translucent
    }

    // Make sure the picked node and its neighbors are fully opaque.
    for (const id of target) {
      const st = this._state.get(id);
      if (!st) continue;
      st.color = '__palette__';
      st.colorObj.setRGB(0, 0, 0);
      st.alpha = 1.0;
    }

    // Per-edge coloring: bright cyan for edges incident to the picked
    // node, dark for the rest. We write directly to the color buffer
    // so each line segment can have its own color and alpha-equivalent.
    if (this.edgeLines) {
      const colArr = this.edgeLines.geometry.attributes.color.array;
      const N = this.edges.length;
      const BRIGHT = [0.59, 0.78, 1.0];   // bright cyan
      const DARK   = [0.10, 0.10, 0.13]; // near-bg dark
      const DEFAULT = [1.0, 1.0, 1.0];
      this._neighborActive = {
        nodeId,
        neighborSet: nbSet,
        targetSet: target,
        edgeKeys: new Set(),
        edgeDefaults: new Uint8Array(N),  // 1 = was default, 0 = was bright
      };
      for (let i = 0; i < N; i++) {
        const [a, b] = this.edges[i];
        const idA = this.layout[a].id;
        const idB = this.layout[b].id;
        const key = idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
        const isNeighborEdge = (idA === nodeId && nbSet.has(idB))
                            || (idB === nodeId && nbSet.has(idA));
        const o = i * 6;
        let color;
        let edgeAlpha;
        if (this._showAllEdges) {
          // Default mode: bright neighbor edges, dim the rest.
          color = isNeighborEdge ? BRIGHT : DARK;
          edgeAlpha = 1.0;
        } else {
          // Compact mode: only the picked node's 1-hop edges are
          // visible. Non-neighbor edges get a per-vertex alpha of 0
          // so the shader skips them entirely. We still write a
          // color (so the buffer stays valid) but it will not
          // contribute pixels because the per-vertex alpha is 0.
          color = isNeighborEdge ? BRIGHT : [0, 0, 0];
          edgeAlpha = isNeighborEdge ? 1.0 : 0.0;
        }
        // First endpoint of segment
        colArr[o + 0] = color[0];
        colArr[o + 1] = color[1];
        colArr[o + 2] = color[2];
        // Second endpoint
        colArr[o + 3] = color[0];
        colArr[o + 4] = color[1];
        colArr[o + 5] = color[2];
        // Per-vertex alpha (hides hidden edges; honors material alpha
        // for visible ones, see the shader injection in _buildEdges).
        if (this._edgeAlphaAttr) {
          this._edgeAlphaAttr.array[i * 2 + 0] = edgeAlpha;
          this._edgeAlphaAttr.array[i * 2 + 1] = edgeAlpha;
        }
        if (isNeighborEdge) this._neighborActive.edgeKeys.add(key);
      }
      this.edgeLines.geometry.attributes.color.needsUpdate = true;
      if (this._edgeAlphaAttr) this._edgeAlphaAttr.needsUpdate = true;
      // Material opacity stays at 1.0 — the per-vertex alpha
      // attribute controls per-edge visibility.
      this.edgeLines.material.opacity = 1.0;
      this.edgeLines.material.needsUpdate = true;
    }
    this.dirty = true;
  }

  /**
   * Restore the colors and opacities dimmed by highlightNeighbors().
   * Brings every node back to its community palette and full opacity,
   * and resets the edge lines to their default low-opacity white.
   */
  resetNeighborHighlight() {
    if (!this._neighborActive) return;
    for (const [id, st] of this._state) {
      // Sentinel: shader uses community palette
      st.color = '__palette__';
      st.colorObj.setRGB(0, 0, 0);
      st.alpha = 1.0;
    }
    // Reset all edges to the mode-appropriate idle color (white in
    // "show all" mode, transparent in "edges only on select" mode).
    this._paintAllEdgesIdle();
    this._neighborActive = null;
    this.dirty = true;
  }

  /**
   * Camera fly-to a node. Tween camera.position + controls.target
   * along a straight line with a 900ms ease-in-out. God is at the
   * origin so we fall back to a fixed Z-distance for it.
   */
  focusNode(nodeId) {
    const idx = this.idIndex.get(nodeId);
    if (idx == null) return;
    const n = this.layout[idx];
    if (!n) return;
    const isGod = n.role === 'god' || (n.x === 0 && n.y === 0 && n.z === 0);

    // For OrbitControls.autoRotate to behave correctly, we want the
    // camera to orbit *around* the target, not to sit on top of it.
    // So we keep the camera at a safe distance (>= minDistance) from
    // the picked node, looking at it. Setting controls.target to
    // (n.x, n.y, n.z) means the auto-rotation now happens around the
    // selected node — that fixes the "camera jumps back" issue
    // because root rotation no longer drifts target away.
    const camDistance = isGod
      ? 3.2
      : Math.max(this.controls?.minDistance || 1.4, 1.5);
    // Approach the node along its direction from the origin, then
    // back off by camDistance so we sit OUTSIDE the node.
    const dir = new THREE.Vector3(n.x, n.y, n.z);
    const nodeDistFromOrigin = dir.length();
    let camTarget;
    if (isGod || nodeDistFromOrigin < 1e-3) {
      // God / near-origin node: put camera on +Z at fixed distance.
      camTarget = { x: 0, y: 0, z: camDistance };
    } else {
      dir.normalize();
      camTarget = {
        x: n.x + dir.x * camDistance,
        y: n.y + dir.y * camDistance,
        z: n.z + dir.z * camDistance,
      };
    }
    gsap.to(this.camera.position, {
      x: camTarget.x, y: camTarget.y, z: camTarget.z,
      duration: 0.9, ease: 'power3.inOut',
      onUpdate: () => { if (this.controls) this.controls.update(); },
    });
    gsap.to(this.controls.target, {
      x: n.x, y: n.y, z: n.z,
      duration: 0.9, ease: 'power3.inOut',
      onUpdate: () => { if (this.controls) this.controls.update(); },
    });
  }

  /**
   * Frame a set of nodes by computing their bounding box and
   * positioning the camera to enclose it.
   */
  fitToNodes(ids) {
    if (!this.camera || !this.controls) return;
    const vecs = [];
    for (const id of ids) {
      const idx = this.idIndex.get(id);
      if (idx == null) continue;
      const n = this.layout[idx];
      vecs.push(new THREE.Vector3(n.x, n.y, n.z));
    }
    if (!vecs.length) return;
    const box = new THREE.Box3().setFromPoints(vecs);
    const size = box.getSize(new THREE.Vector3()).length();
    const center = box.getCenter(new THREE.Vector3());
    const dist = Math.max(1.0, size * 1.2);
    // Camera looks at the bbox center from a slight elevation
    const camPos = { x: center.x * 1.2, y: center.y * 1.2, z: center.z + dist };
    gsap.to(this.camera.position, {
      x: camPos.x, y: camPos.y, z: camPos.z,
      duration: 0.8, ease: 'power3.inOut',
      onUpdate: () => { this.controls.update(); },
    });
    gsap.to(this.controls.target, {
      x: center.x, y: center.y, z: center.z,
      duration: 0.8, ease: 'power3.inOut',
      onUpdate: () => { this.controls.update(); },
    });
  }

  /**
   * Expand or collapse a community hub: show or hide all of its
   * member nodes. The hub itself stays visible.
   */
  expandHub(hubId, expand) {
    const hub = this.layout.find(n => n.id === hubId);
    if (!hub || !Array.isArray(hub._members)) return;
    if (expand) {
      for (const mid of hub._members) this.unhide(mid);
    } else {
      for (const mid of hub._members) this.hide(mid);
    }
  }

  /**
   * Brief scale pulse (1.7x and back) using a GSAP proxy. Mirrors
   * the 2D pulseNode() feel so click-on-node feedback is consistent.
   */
  pulseNode(nodeId) {
    const st = this._state.get(nodeId);
    if (!st || st.hidden) return;
    const orig = st.baseScale;
    const proxy = { s: st.scale || orig };
    gsap.killTweensOf(proxy);
    st.scale = proxy.s;
    this.dirty = true;
    gsap.to(proxy, {
      s: orig * 1.7,
      duration: 0.25, ease: 'power2.out',
      onUpdate: () => { st.scale = proxy.s; this.dirty = true; },
      onComplete: () => {
        gsap.to(proxy, {
          s: orig,
          duration: 0.45, ease: 'elastic.out(1, 0.4)',
          onUpdate: () => { st.scale = proxy.s; this.dirty = true; },
          onComplete: () => { st.scale = orig; this.dirty = true; },
        });
      },
    });
  }

  start() {
    let last = performance.now();
    this.lastRender = performance.now();
    const tier = (this.settings && this.settings.tier) || 'high';

    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;

      // OrbitControls.update() handles both damping (zoom/pan/rotate
      // input) AND auto-rotation (autoRotate=true). It orbits around
      // controls.target, so when focusNode() moves the target to a
      // selected node the auto-rotation follows — no more "camera
      // jumps back to the origin" feel for near-center picks.
      if (this.controls) this.controls.update();

      // Frame-rate throttling by tier.
      //   low  / medium → 10 fps (100 ms between renders) when not auto-rotating
      //   high         → 60 fps (every RAF)
      // We always keep the controls' update() above; we just skip
      // renderer.render() between throttle windows.
      const needsRender = this.dirty
        || tier === 'high'
        || (now - this.lastRender) >= 100;

      if (needsRender) {
        this._flushUpdates();
        this.renderer.render(this.scene, this.camera);
        this.lastRender = now;
      }

      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    if (this.controls) {
      this.controls.dispose();
      this.controls = null;
    }
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
    }
    if (this.edgeLines) {
      this.edgeLines.geometry.dispose();
      this.edgeLines.material.dispose();
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
    }
    // Drop references to help GC
    this._state = null;
    this._adj = null;
    this._proxies = null;
    this.layout = null;
    this.idIndex = null;
  }
}
