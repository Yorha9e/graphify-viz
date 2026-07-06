# Replace `graphify/export.py::to_html` with `graphify-viz` Frontend

**Date:** 2026-06-11
**Status:** Draft (pending user review)
**Author:** Brainstorming session

## Summary

Replace the hand-rolled vis-network HTML embedded in
`graphify/export.py::to_html` (1328 lines of inline HTML/JS/CSS) with the
existing `graphify-viz` Vite project, vendored as a plain directory
(not a git submodule) inside the parent repo at
`graphify/_viz/`. Python keeps responsibility for everything before
serialization (community detection limits, aggregated community view,
sanitization, `to_json`); the viz project is responsible for
rendering. The viz project gets three small changes to expose
community names.

## Goals

1. **Drop ~1300 lines of bespoke HTML/JS** in `graphify/export.py` that
   duplicate effort already present in `graphify-viz`.
2. **Ship 2D + 3D modes, GSAP animations, and the sphere layout** to
   every `graphify` user, not just `graphify-viz` developers.
3. **Preserve every existing CLI surface** (`--no-viz`,
   `GRAPHIFY_VIZ_NODE_LIMIT`, aggregated community view,
   `community_labels`, `member_counts`, `output_path`).
4. **Keep the Python package free of prebuilt static assets.** Build on
   demand; `pip install graphifyy` does not balloon.
5. **Viz project remains independently versioned** — developed in
   its own git repo (`D:\vscode\graphify-viz`), synced into the parent
   repo as a plain directory via `tools/sync_viz.ps1`. Not a git
   submodule (no `.gitmodules`, no submodule pointer).

## Non-Goals

- Replacing `callflow_html.py` (Mermaid) or `tree_html.py` (tree view).
- Replacing `serve.py` (MCP stdio server).
- Touching `__main__.py` or any other subcommand.
- Optimizing viz bundle size (vis-network + three.js stays heavy; not
  a regression vs. today — current `to_html` also pulls vis-network).
- Auto-detecting `file://` fetch failures (user opens a local server
  themselves; see "File Protocol" below).

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│  graphify (Python, modified repo)                            │
│                                                              │
│  graphify/export.py::to_html(G, communities, output_path)     │
│    ├─ 1. Run existing limit / aggregated logic (UNCHANGED)   │
│    ├─ 2. to_json(G, communities, out_dir/graph.json)         │
│    └─ 3. from graphify.viz import ensure_viz_built           │
│           ensure_viz_built(out_dir)                          │
│             ├─ freshness check → if stale:                   │
│             │     npm ci (if needed) && npm run build        │
│             └─ copy dist/* into out_dir/ (flattened)         │
│                                                              │
│  graphify/viz.py                       (NEW)                 │
│    ├─ _VIZ_REPO = <package>/_viz       (vendored dir)        │
│    ├─ _DIST, _BUILT_STAMP paths                             │
│    ├─ _is_built_fresh()                                      │
│    ├─ _build()           (subprocess npm)                    │
│    └─ ensure_viz_built(out_dir)                              │
│                                                              │
│  graphify/_viz/                       (NEW vendored dir)     │
│    └─ plain copy of D:\vscode\graphify-viz (synced via      │
│       tools/sync_viz.ps1; not a git submodule)              │
└──────────────────────────────────────────────────────────────┘

        npm run build produces
        ────────────────────►  dist/index.html, dist/assets/*
                                                  │
                                                  ▼ copy
        user runs `graphify export ...`
        ────────────────────►  graphify-out/
                                  ├── graph.html        (dist/index.html copy)
                                  ├── index.html        (alias)
                                  ├── graph.json        (to_json output)
                                  ├── assets/           (vis + viz bundle)
                                  └── favicon.svg, ...
```

## Data Contract

`graph.json` schema, written by `to_json` and read by
`graphify-viz/src/lib/graphLoader.js`:

```jsonc
{
  "directed": false,
  "multigraph": false,
  "graph": { "hyperedges": [ /* {id, label, nodes, relation, ...} */ ] },
  "nodes": [
    {
      "id": "string",
      "label": "string",
      "community": 0,            // int
      "communityName": "string", // NEW: filled from community_labels if set
      "memberCount": 0,          // NEW: present only for aggregated view
      "source_file": "...",
      "file_type": "...",
      "norm_label": "...",
      // ... passthrough node attrs
    }
  ],
  "links": [
    {
      "source": "id_a",
      "target": "id_b",
      "relation": "calls|imports|...",
      "confidence": "EXTRACTED|INFERRED|AMBIGUOUS|AGGREGATED",
      "confidence_score": 1.0
    }
  ]
}
```

`adaptGraphData(raw)` in viz already accepts this shape via
`data.nodes`, `data.links || data.edges`, and
`data.graph?.hyperedges`. Two small extensions to viz are needed to
honor `communityName` and `memberCount` (see "Viz Changes").

## Python Changes

### `graphify/viz.py` (NEW, ~80 lines)

```python
"""Bridge between the Python graphify package and the graphify-viz frontend."""
from __future__ import annotations
import shutil
import subprocess
from pathlib import Path

_VIZ_REPO = Path(__file__).parent / "_viz"           # vendored dir
_DIST = _VIZ_REPO / "dist"
_BUILT_STAMP = _DIST / ".built-stamp"
_NODE_MODULES_READY = _VIZ_REPO / "node_modules" / ".package-lock.json"

def _is_built_fresh() -> bool:
    if not _DIST.exists() or not (_DIST / "index.html").exists() \
            or not _BUILT_STAMP.exists():
        return False
    stamp_mtime = _BUILT_STAMP.stat().st_mtime
    src = _VIZ_REPO / "src"
    if not src.exists():
        return False
    src_mtime = max(
        (p.stat().st_mtime for p in src.rglob("*") if p.is_file()),
        default=0,
    )
    return src_mtime <= stamp_mtime

def _build() -> None:
    if not _NODE_MODULES_READY.exists():
        subprocess.run(
            ["npm", "ci", "--no-audit", "--no-fund"],
            cwd=_VIZ_REPO, check=True,
        )
    subprocess.run(["npm", "run", "build"], cwd=_VIZ_REPO, check=True)
    _BUILT_STAMP.touch()

def ensure_viz_built(out_dir: Path) -> None:
    """Make sure the viz dist/ is fresh, then flatten it into out_dir."""
    if not _VIZ_REPO.exists():
        raise RuntimeError(
            "graphify-viz vendored frontend is missing at "
            f"{_VIZ_REPO}. Run tools/sync_viz.ps1 to populate it."
        )
    if not _is_built_fresh():
        if shutil.which("npm") is None:
            raise RuntimeError(
                "graphify-viz frontend requires Node.js 18+ and npm. "
                "Install Node, or pass --no-viz to skip graph.html."
            )
        _build()
    _copy_dist_to(out_dir)

def _copy_dist_to(out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for entry in _DIST.iterdir():
        target = out_dir / entry.name
        if entry.is_dir():
            if target.exists():
                shutil.rmtree(target)
            shutil.copytree(entry, target)
        else:
            shutil.copy2(entry, target)
    # dist/index.html is the viz entry; keep both names for convenience.
    src_html = out_dir / "index.html"
    if src_html.exists():
        shutil.copy2(src_html, out_dir / "graph.html")
```

### `graphify/export.py` (MODIFIED — `to_html` only)

Replace the body of `to_html` (currently ~700 lines, ending around
line 1328) with:

```python
def to_html(
    G: nx.Graph,
    communities: dict[int, list[str]],
    output_path: str,
    community_labels: dict[int, str] | None = None,
    member_counts: dict[int, int] | None = None,
    node_limit: int | None = None,
) -> None:
    """Generate an interactive graph.html using the graphify-viz frontend.

    Backwards-compatible contract: same parameters, same
    `node_limit` semantics, same aggregated-community fallback, same
    `ValueError` on graphs that exceed `GRAPHIFY_VIZ_NODE_LIMIT`.
    """
    output_path = Path(output_path)
    out_dir = output_path.parent
    json_path = out_dir / "graph.json"

    # ---- 1. Existing limit + aggregated logic (UNCHANGED) ----
    limit = node_limit if node_limit is not None else _viz_node_limit()
    if G.number_of_nodes() > limit:
        if node_limit is not None:
            _build_aggregated_and_recursive(
                G, communities, community_labels, member_counts,
                output_path,
            )
            return
        raise ValueError(
            f"Graph has {G.number_of_nodes()} nodes - too large for HTML "
            f"viz (limit: {limit}). Use --no-viz, raise "
            f"GRAPHIFY_VIZ_NODE_LIMIT, or reduce input size."
        )

    # ---- 2. Write graph.json (reuse to_json) ----
    if community_labels:
        G = _inject_community_labels(G, community_labels)  # NEW helper
    to_json(G, communities, str(json_path))

    # ---- 3. Bring up viz + flatten to out_dir ----
    from graphify.viz import ensure_viz_built
    ensure_viz_built(out_dir)

    print(
        f"graph.html written (viz-based, {G.number_of_nodes()} nodes, "
        f"{G.number_of_edges()} edges)"
    )
```

`_inject_community_labels` writes `communityName` onto every node
based on `community_labels`. New helper, ~10 lines.

`_build_aggregated_and_recursive` extracts the existing inline
aggregated-community code (currently in `to_html` around line 650) into
its own function so the new `to_html` can call it without
duplication. Same logic, same output.

### `tests/test_export_html.py` (NEW)

- `test_to_html_writes_graph_json_and_html(monkeypatch, tmp_path)` —
  patches `graphify.viz.ensure_viz_built` to write a stub `graph.html`
  in `tmp_path`, then asserts `graph.json` parses and `graph.html` is
  present.
- `test_to_html_respects_node_limit` — verifies the `ValueError` path
  is unchanged.
- `test_to_html_aggregated_view` — verifies that when `node_limit` is
  set and the graph is too large, the aggregated community path runs
  and ultimately produces a valid `graph.html` + `graph.json`.
- `test_community_labels_serialized` — verifies custom labels appear
  in `graph.json["nodes"][*]["communityName"]`.

### `tests/test_viz.py` (NEW)

- `test_is_built_fresh_returns_false_when_no_dist(fake_viz_repo)`
- `test_is_built_fresh_returns_true_when_stamp_newer_than_src`
- `test_ensure_viz_built_copies_dist_to_out_dir`
- `test_ensure_viz_built_raises_helpful_error_when_vendored_dir_missing`
- `test_ensure_viz_built_raises_helpful_error_when_npm_missing`
  (monkeypatch `shutil.which` to return `None`, monkeypatch
  `_is_built_fresh` to return `False`).

## Viz Changes (graphify-viz repo)

Three lines, all in `src/lib/dataAdapter.js`:

1. **Read `communityName` from raw node if present:**
   ```js
   const communityName =
     n.communityName ?? `Community ${cid}`;
   ```
   Use this everywhere a `Community ${cid}` literal is currently
   hardcoded (god node `title`, member `title`, hub `label`, etc.).

2. **Read `memberCount` from raw node if present:**
   For aggregated views, viz currently uses the node's own `degree`
   to size. When `memberCount` is on the node (aggregated community
   view from Python), use that for size instead.

3. **`sphere3dRenderer.js`:** mirror the same `communityName` lookup
   in the 3D legend / info panel.

All other viz internals stay as-is. The 3D mode, GSAP animations,
hyperedge rendering, and the 2D/3D parity work from the recent
refactor all continue to work.

## Display Modes (flat / progressive / hub-only)

The SettingsBar's mode dropdown offers three rendering strategies:

| Mode | What the user sees | Cross-community edges |
|---|---|---|
| **progressive** (default for tier=high/medium) | All member nodes + 266 community-hub nodes + 1 god node. Edges route: member-to-member within a community, hub-to-hub across communities. | Routed through hubs |
| **hub-only** (tier=low) | Only the 266 community-hub nodes. Member nodes hidden. | Hub-to-hub only |
| **flat** | All member nodes. Hubs are still created in the DataSet (stable ids) but marked `hidden: true` so they don't render, fix position, or accept clicks. Edges are drawn member-to-member directly. | Member-to-member, direct |

Why hubs are still created in flat mode (rather than deleted):
- Gives vis-network stable Node ids across mode changes — toggling
  flat → progressive re-uses the same ids instead of recreating.
- Avoids the "ghost node" behavior vis-network exhibits when an
  Edge references a Node id that is not in the current DataSet:
  vis-network auto-creates a ghost Node to satisfy the endpoint
  and locks it at a fixed position. We saw this in early Puppeteer
  probes (fixed-position unresponsive blue dots in flat mode after
  toggling from progressive).
- Hub nodes are still queryable for the legend/info panel data
  (community name, member count, etc.) even when invisible.

Mode selection is exposed via SettingsBar's mode dropdown (icon: ↻).
A `body[data-hierarchy]` CSS hook is also set so external CSS can
style the UI per mode if needed.

## Build & Distribution

- **No static assets in the wheel.** `pip install graphifyy` does not
  grow. `graphify-viz` source ships as a vendored directory (synced
  via `tools/sync_viz.ps1`), not via
  `package-data`.
- **First export triggers a build.** Subsequent exports on the same
  `graphify-viz` commit skip the build (mtime check on `src/` vs
  `.built-stamp`).
- **CI does NOT need Node.** Tests mock `ensure_viz_built`. The viz
  build is not run in CI.

## File Protocol

`file://graph.html` cannot `fetch('./graph.json')` in most browsers
(CORS restriction on the local filesystem). The viz project will not
work around this. The `graphify` skill prompt will tell the agent:

> If opening `graph.html` directly (double-click) shows a blank page,
> serve the directory with a local HTTP server, e.g.
> `cd graphify-out && python -m http.server 8000` then visit
> `http://localhost:8000/graph.html`.

## Vendoring Setup (manual, one-time)

The viz frontend is **not a git submodule** — it is a vendored
plain directory inside the parent repo. Setup is one-time and
manual; from then on, changes flow through `tools/sync_viz.ps1`.

**One-time setup (already done in the working repo — kept here for
reference when porting to a new clone):**

1. In `D:\vscode\graphify-viz`: `git init`, then commit all viz
   source files. This is the "viz source repo."
2. In `D:\vscode\graphify-more`: `git clone` from `D:\vscode\graphify`
   (or wherever the upstream lives). This is the "parent repo."
3. From `D:\vscode\graphify-more`:
   ```bash
   mkdir -p graphify
   cp -r ../graphify-viz graphify/_viz
   rm -rf graphify/_viz/.git graphify/_viz/node_modules graphify/_viz/dist
   git add graphify/_viz tools/sync_viz.ps1
   git commit -m "chore: vendor graphify-viz frontend into graphify/_viz/"
   ```

**Ongoing sync** (any time the viz source repo has new commits):

```bash
cd D:/vscode/graphify-more
powershell -File tools/sync_viz.ps1     # mirrors D:\vscode\graphify-viz -> graphify\_viz\
git add graphify/_viz
git commit -m "chore: sync graphify-viz (<describe change>)"
```

**CI does not need the viz source repo** — the vendored copy is
already committed in the parent repo. CI just runs `pytest` (which
mocks `ensure_viz_built`, so npm is not required).

## Backwards Compatibility Checklist

| Behavior | Status |
|---|---|
| `--no-viz` skips `graph.html` | ✅ unchanged |
| `GRAPHIFY_VIZ_NODE_LIMIT` raises `ValueError` | ✅ unchanged |
| `node_limit` triggers aggregated community view | ✅ unchanged |
| `community_labels` becomes per-node `communityName` | ✅ preserved (new) |
| `member_counts` becomes per-node `memberCount` | ✅ preserved (new) |
| `output_path` argument respected | ✅ unchanged |
| `to_json()` callable independently | ✅ unchanged |
| `to_svg()`, `to_graphml()`, `to_cypher()` | ✅ unchanged |
| `write_callflow_html()`, `write_tree_html()` | ✅ unchanged |
| `serve_http()` | ✅ unchanged |
| `__main__.py` and all subcommands | ✅ zero changes |

## Decisions (resolved during brainstorming)

- `_inject_community_labels` lives in `graphify/export.py` as a
  private helper, next to `to_html`. (viz.py is responsible for build
  mechanics, not serialization.)
- README is **not** updated in this change. The user considers the
  feature not yet at a publishable state. We will revisit when the
  end-to-end flow is solid and `graphify-viz` is itself ready.

## Open Questions for Implementation Plan

1. The aggregated-community view's `_build_aggregated_and_recursive`
   refactor must preserve the exact community-remapping logic for
   hyperedges. The plan MUST include a regression test using a fixture
   graph that has hyperedges, to lock in the remap behavior.
2. Plan must include a regression test for the case where
   `output_path` has a non-existent parent directory — the existing
   `to_html` creates the parent implicitly via `open(output_path, "w")`.
   The new `to_json` + `ensure_viz_built` flow goes through
   `out_dir.mkdir(parents=True, exist_ok=True)` (in `_copy_dist_to`),
   so this should still work, but a test pins the behavior.

## Risks

| Risk | Mitigation |
|---|---|
| `npm run build` is slow on first run | One-time, mtime-cached. Document in README. |
| Viz upgrade changes field names | Sync via `tools/sync_viz.ps1` after review; PR diff is the contract. |
| `file://` fetch fails | Skill prompt + README instruct to use `http.server`. |
| Node.js missing | `RuntimeError` with actionable message. |
| Vendored frontend missing | `RuntimeError` with `tools/sync_viz.ps1` instruction. |
| Viz and Python schema drift | Schema pinned in this spec; viz changes go through PR. |
