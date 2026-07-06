# Replace `graphify/export.py::to_html` with `graphify-viz` Frontend — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the bespoke vis-network HTML embedded in `graphify/export.py::to_html` with the `graphify-viz` Vite frontend (vendored as a plain directory, not a git submodule), preserving every existing CLI surface and adding community-name support.

**Architecture:** `to_html` becomes a thin orchestrator: write `graph.json` via existing `to_json`, then call `graphify.viz.ensure_viz_built(out_dir)` which on-demand `npm run build`s the vendored `graphify/_viz/` directory and flattens its `dist/` into the output directory. The viz project (developed in `D:\vscode\graphify-viz`) gets ~3 lines of changes to honor `communityName` and `memberCount` fields; after each viz change we `cp` the result into `D:\vscode\graphify-more/graphify/_viz/`.

**Tech Stack:** Python 3.10+, NetworkX, npm/Vite, three.js, vis-network, pytest, monkeypatch for build isolation.

**Spec:** `docs/superpowers/specs/2026-06-11-graphify-viz-integration-design.md`

**Working Directories (HARD):**
- **Parent repo (where everything ends up):** `D:\vscode\graphify-more` — a local `git clone` of the upstream `D:\vscode\graphify`. All Python changes, tests, and `graphify/_viz/` vendoring live here.
- **Viz source repo (where viz changes are authored):** `D:\vscode\graphify-viz` — separate git repo, independent. After each viz change is committed here, it is `cp`-synced into `D:\vscode\graphify-more/graphify/_viz/`.
- After every viz-side commit, the implementer MUST `cp -r` the changed files from `D:\vscode\graphify-viz/src/...` into `D:\vscode\graphify-more/graphify/_viz/src/...` (or use a sync script in Task 1).

**Remotes:** Neither repo has a configured remote. All commits stay local. Push to any remote happens only after the user reviews the work.

---

## File Structure

| Path | Repo | Status | Responsibility |
|---|---|---|---|
| `graphify/viz.py` | graphify-more | Create | Vendored-dir resolution, freshness check, `npm run build`, dist flatten |
| `graphify/export.py` | graphify-more | Modify | `to_html` rewrite; `_inject_community_labels` private helper; `_build_aggregated_and_recursive` extracted |
| `graphify/_viz/` | graphify-more | Create | Vendored copy of `D:\vscode\graphify-viz` (plain directory, no git linkage) |
| `tools/sync_viz.sh` (or `.ps1`) | graphify-more | Create | One-shot script to `cp` from `D:\vscode\graphify-viz` into `graphify/_viz/` |
| `graphify-viz/src/lib/dataAdapter.js` | graphify-viz | Modify | Read `communityName`, `memberCount` from raw nodes (2-3 spots) |
| `graphify-viz/src/lib/sphere3dRenderer.js` | graphify-viz | Modify | 3D legend / info reads `communityName` |
| `tests/test_viz.py` | graphify-more | Create | `viz.py` paths: vendored dir missing, npm missing, freshness, copy |
| `tests/test_export_html.py` | graphify-more | Create | `to_html` new flow: writes graph.json + graph.html, parent dir, aggregated, hyperedges, community_labels |
| `tests/fixtures/graph_with_hyperedges.json` | graphify-more | Create | Aggregated view hyperedge remap regression test |

**Boundaries:**
- `viz.py` knows nothing about graph format — only about files and npm.
- `to_html` knows nothing about npm — only calls `ensure_viz_built(out_dir)`.
- Test files mock `ensure_viz_built` to avoid npm dependency in CI.
- The vendored `graphify/_viz/` is plain files in the parent repo. No `.gitmodules`, no submodule pointer.

---

## Task 1: Vendor `graphify-viz` into `graphify/_viz/`

**Files:**
- Create: `graphify/_viz/` (full copy of `D:\vscode\graphify-viz`)
- Create: `tools/sync_viz.ps1` (PowerShell sync script — Windows env)

**Repo note:** All commands run from `D:\vscode\graphify-more` (the parent repo working tree).

- [ ] **Step 1: Verify the viz repo exists and has a commit**

```bash
cd D:/vscode/graphify-viz
git log --oneline -1
```

Expected: at least one commit (the `chore: initial commit` you or setup created). If the repo has no commits, stop and ask the user to commit first.

- [ ] **Step 2: Copy viz source into the parent repo (excluding `.git` and `node_modules`)**

```bash
cd D:/vscode/graphify-more
mkdir -p graphify
cp -r ../graphify-viz graphify/_viz
rm -rf graphify/_viz/.git
rm -rf graphify/_viz/node_modules
rm -rf graphify/_viz/dist
```

Expected: `graphify/_viz/` contains `package.json`, `src/`, `public/`, `docs/`, `vite.config.js`, etc. but no `.git`, `node_modules`, or `dist`.

- [ ] **Step 3: Create the sync script `tools/sync_viz.ps1`**

`tools/sync_viz.ps1`:

```powershell
# Sync D:\vscode\graphify-viz into graphify\_viz\
# Usage: from D:\vscode\graphify-more, run: powershell -File tools/sync_viz.ps1
$ErrorActionPreference = 'Stop'
$SRC = 'D:\vscode\graphify-viz'
$DST = Join-Path $PSScriptRoot '..\graphify\_viz'

if (-not (Test-Path $SRC)) { throw "viz source not found: $SRC" }

# Wipe and re-copy (cheap, file count is small)
Remove-Item -Recurse -Force $DST
New-Item -ItemType Directory -Force -Path $DST | Out-Null

# robocopy returns 0..7 as success codes; 8+ is failure
$rc = robocopy $SRC $DST /MIR /XD .git node_modules dist /NFL /NDL /NJH /NJS /NC /NS
if ($rc -ge 8) { throw "robocopy failed: $rc" }

Write-Host "Synced $SRC -> $DST"
```

- [ ] **Step 4: Verify the vendored copy is in place**

```bash
ls D:/vscode/graphify-more/graphify/_viz/package.json D:/vscode/graphify-more/graphify/_viz/src/main.js D:/vscode/graphify-more/graphify/_viz/src/lib/dataAdapter.js
```

Expected: all three paths exist.

- [ ] **Step 5: Verify a clean build works in the vendored copy**

```bash
cd D:/vscode/graphify-more/graphify/_viz
npm ci
npm run build
ls dist/index.html dist/assets/
```

Expected: `dist/index.html` and a populated `dist/assets/` directory.

```bash
# Leave vendored copy clean for next task (build artifacts will be regenerated)
rm -rf D:/vscode/graphify-more/graphify/_viz/dist D:/vscode/graphify-more/graphify/_viz/node_modules
```

- [ ] **Step 6: Commit the vendoring + sync script**

```bash
cd D:/vscode/graphify-more
git add graphify/_viz tools/sync_viz.ps1
git commit -m "chore: vendor graphify-viz frontend into graphify/_viz/"
```

**Known follow-up (apply at Task 10, not Task 1):** the initial
vendoring includes 38 PNG screenshots (27 MB) and 17 `test-*.mjs`
driver files that are development artifacts, not runtime viz. Code
review flagged this. The fix is to expand the sync script's
`robocopy /XF` and `/XD` excludes (PNGs, `test-*.mjs`,
`public/graph.json`, `.claude`, `docs`, `MASTER_PLAN.md`) and drop
the redundant `Remove-Item` / `New-Item` pair. Task 10's Step 7
("Sync the change into the parent repo") is the natural place to
amend `tools/sync_viz.ps1` and re-vendor.

**Two additional findings from the Task 10 + Task 12 execution that
should be reflected in this plan (out of order, but worth recording
so the plan tells the full story):**

1. **`robocopy /XF` does NOT match path components** — it only matches
   the filename portion. So `/XF 'public\graph.json'` silently fails to
   exclude `public/graph.json`. The fix used in the implementation
   (Task 10's sync script update) is to add an explicit
   `Remove-Item -Force "$DST\public\graph.json"` step after the
   `robocopy /MIR` call. Future maintainers reading the sync script
   should know this is intentional, not a bug.

2. **Windows + Python `subprocess.run(['npm', ...])` does not resolve
   PATHEXT.** On Windows, `npm` is a `.cmd` shim, but Python 3.14
   (and earlier) do not append `.cmd` when looking up the executable
   in a list-form command. The fix is to use
   `shutil.which("npm")` to resolve the actual path (e.g.
   `C:\Program Files\nodejs\npm.cmd`) and pass that to
   `subprocess.run`. This was caught by the Task 12 smoke test
   (which surfaced `WinError 2` from `subprocess.run(['npm', ...])`)
   and fixed in commit `541a7db`. The unit tests in
   `test_build_*` had to be updated to assert on the resolved path
   rather than the literal string `"npm"`.

---

## Task 2: Scaffold `graphify/viz.py` with path constants and vendored-dir-missing error

**Files:**
- Create: `graphify/viz.py`
- Create: `tests/test_viz.py`

- [ ] **Step 1: Write the failing test for vendored-dir-missing error**

`tests/test_viz.py`:

```python
"""Tests for graphify.viz vendored-frontend bridge.

These tests use a fake _VIZ_REPO directory created in tmp_path.
To do that, we monkeypatch graphify.viz._VIZ_REPO before importing
the module under test.
"""
from __future__ import annotations
import subprocess
import pytest
from pathlib import Path


@pytest.fixture
def fake_viz_module(monkeypatch, tmp_path):
    """Re-import graphify.viz with _VIZ_REPO pointing at tmp_path.

    Returns the reloaded module and the fake repo path.
    """
    import importlib
    import graphify.viz as viz_mod
    monkeypatch.setattr(viz_mod, "_VIZ_REPO", tmp_path)
    return viz_mod, tmp_path


def test_ensure_viz_built_raises_when_vendored_dir_missing(fake_viz_module, tmp_path):
    """If _VIZ_REPO doesn't have a package.json, raise a clear error."""
    viz_mod, fake_repo = fake_viz_module
    # tmp_path exists but has no package.json / src
    out_dir = tmp_path / "out"
    with pytest.raises(RuntimeError, match="vendored frontend is missing"):
        viz_mod.ensure_viz_built(out_dir)
```

- [ ] **Step 2: Run the test to confirm it fails**

Run: `pytest tests/test_viz.py::test_ensure_viz_built_raises_when_vendored_dir_missing -v`

Expected: FAIL with `ModuleNotFoundError: No module named 'graphify.viz'`
(or `ImportError` if the module exists but is empty).

- [ ] **Step 3: Create the minimal `graphify/viz.py` skeleton**

`graphify/viz.py`:

```python
"""Bridge between the Python graphify package and the graphify-viz frontend.

This module is responsible for:
  - Locating the vendored graphify-viz frontend on disk.
  - Building the frontend (npm ci + npm run build) on demand.
  - Copying the resulting dist/ into an output directory next to graph.json.

It knows nothing about graph data formats — only about files and npm.
"""
from __future__ import annotations
import shutil
import subprocess
from pathlib import Path

# Vendored frontend path; created by `tools/sync_viz.ps1` or Task 1
# (a plain directory inside the parent repo, NOT a git submodule).
_VIZ_REPO: Path = Path(__file__).parent / "_viz"
_DIST: Path = _VIZ_REPO / "dist"
_BUILT_STAMP: Path = _DIST / ".built-stamp"
_NODE_MODULES_READY: Path = _VIZ_REPO / "node_modules" / ".package-lock.json"


def ensure_viz_built(out_dir: Path) -> None:
    """Make sure the viz dist/ is fresh, then flatten it into out_dir."""
    if not (_VIZ_REPO / "package.json").exists():
        raise RuntimeError(
            "graphify-viz vendored frontend is missing at "
            f"{_VIZ_REPO}. Run tools/sync_viz.ps1 to populate it."
        )
    raise NotImplementedError("freshness + build + copy coming in later tasks")
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `pytest tests/test_viz.py::test_ensure_viz_built_raises_when_vendored_dir_missing -v`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add graphify/viz.py tests/test_viz.py
git commit -m "feat(viz): scaffold graphify.viz bridge with vendored-dir-missing check"
```

---

## Task 3: Implement `_is_built_fresh()`

**Files:**
- Modify: `graphify/viz.py`
- Modify: `tests/test_viz.py`

- [ ] **Step 1: Write the failing tests for `_is_built_fresh`**

Append to `tests/test_viz.py`:

```python
def _populate_fake_repo(fake_repo: Path, *, with_src: bool, with_dist: bool,
                        stamp_age_seconds: int = 0) -> None:
    """Set up a fake _VIZ_REPO with controlled state."""
    import os
    import time
    (fake_repo / "package.json").write_text('{"name":"viz","version":"0.0.0"}')
    if with_src:
        (fake_repo / "src" / "lib").mkdir(parents=True)
        (fake_repo / "src" / "lib" / "main.js").write_text("//")
    if with_dist:
        (fake_repo / "dist").mkdir()
        (fake_repo / "dist" / "index.html").write_text("<html/>")
        stamp = fake_repo / "dist" / ".built-stamp"
        stamp.touch()
        # Make the stamp either newer or older than src
        if stamp_age_seconds:
            old = time.time() - stamp_age_seconds
            os.utime(stamp, (old, old))


def test_is_built_fresh_false_when_no_dist(fake_viz_module):
    viz_mod, fake_repo = fake_viz_module
    _populate_fake_repo(fake_repo, with_src=True, with_dist=False)
    assert viz_mod._is_built_fresh() is False


def test_is_built_fresh_false_when_no_src(fake_viz_module):
    viz_mod, fake_repo = fake_viz_module
    _populate_fake_repo(fake_repo, with_src=False, with_dist=True)
    assert viz_mod._is_built_fresh() is False


def test_is_built_fresh_true_when_stamp_newer_than_src(fake_viz_module):
    viz_mod, fake_repo = fake_viz_module
    _populate_fake_repo(fake_repo, with_src=True, with_dist=True,
                        stamp_age_seconds=0)
    # Stamp is just-created, so newer than src files
    assert viz_mod._is_built_fresh() is True


def test_is_built_fresh_false_when_src_newer_than_stamp(fake_viz_module):
    viz_mod, fake_repo = fake_viz_module
    _populate_fake_repo(fake_repo, with_src=True, with_dist=True,
                        stamp_age_seconds=0)
    # Touch a src file to make it newer than the stamp
    import os
    import time
    src_file = fake_repo / "src" / "lib" / "main.js"
    new = time.time() + 5
    os.utime(src_file, (new, new))
    assert viz_mod._is_built_fresh() is False
```

- [ ] **Step 2: Run the new tests to confirm they fail**

Run: `pytest tests/test_viz.py -k "is_built_fresh" -v`

Expected: all 4 fail with `AttributeError: module 'graphify.viz' has no attribute '_is_built_fresh'`.

- [ ] **Step 3: Implement `_is_built_fresh`**

In `graphify/viz.py`, add the function (above `ensure_viz_built`):

```python
def _is_built_fresh() -> bool:
    """True if dist/ exists, has a stamp, and src/ has no newer files."""
    if not _DIST.exists():
        return False
    if not (_DIST / "index.html").exists() or not _BUILT_STAMP.exists():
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
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `pytest tests/test_viz.py -k "is_built_fresh" -v`

Expected: 4 passed.

- [ ] **Step 5: Commit**

```bash
git add graphify/viz.py tests/test_viz.py
git commit -m "feat(viz): _is_built_fresh mtime-based freshness check"
```

---

## Task 4: Implement `_build()` and `_copy_dist_to()`

**Files:**
- Modify: `graphify/viz.py`
- Modify: `tests/test_viz.py`

- [ ] **Step 1: Write the failing test for `_copy_dist_to`**

Append to `tests/test_viz.py`:

```python
def test_copy_dist_to_flattens_dist_into_out_dir(fake_viz_module, tmp_path):
    viz_mod, fake_repo = fake_viz_module
    # Set up a fake dist with a subdir and a top-level file
    dist = fake_repo / "dist"
    dist.mkdir(exist_ok=True)
    (dist / "index.html").write_text("<html/>")
    (dist / "favicon.svg").write_text("<svg/>")
    (dist / "assets").mkdir()
    (dist / "assets" / "main.js").write_text("console.log(1)")

    out_dir = tmp_path / "graphify-out"
    viz_mod._copy_dist_to(out_dir)

    assert (out_dir / "index.html").read_text() == "<html/>"
    assert (out_dir / "favicon.svg").read_text() == "<svg/>"
    assert (out_dir / "assets" / "main.js").read_text() == "console.log(1)"
    # The dist/index.html is also copied to graph.html for CLI convention
    assert (out_dir / "graph.html").read_text() == "<html/>"


def test_copy_dist_to_overwrites_existing_out_dir(fake_viz_module, tmp_path):
    viz_mod, fake_repo = fake_viz_module
    dist = fake_repo / "dist"
    dist.mkdir(exist_ok=True)
    (dist / "index.html").write_text("new")

    out_dir = tmp_path / "graphify-out"
    out_dir.mkdir()
    (out_dir / "stale.txt").write_text("old")

    viz_mod._copy_dist_to(out_dir)

    assert (out_dir / "index.html").read_text() == "new"
    # Stale file from a previous export is still there — we only flatten
    # dist, not purge out_dir. (The caller writes graph.json fresh.)
    assert (out_dir / "stale.txt").exists()
```

- [ ] **Step 2: Run the new tests to confirm they fail**

Run: `pytest tests/test_viz.py -k "copy_dist" -v`

Expected: both fail with `AttributeError`.

- [ ] **Step 3: Implement `_copy_dist_to`**

In `graphify/viz.py`, add the function:

```python
def _copy_dist_to(out_dir: Path) -> None:
    """Flatten _DIST into out_dir, creating out_dir if needed.

    The viz dist/index.html is also copied as graph.html to keep the
    existing CLI convention that the entry point is named graph.html.
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    for entry in _DIST.iterdir():
        target = out_dir / entry.name
        if entry.is_dir():
            if target.exists():
                shutil.rmtree(target)
            shutil.copytree(entry, target)
        else:
            shutil.copy2(entry, target)
    # Alias: dist/index.html is the viz entry; keep both names.
    src_html = out_dir / "index.html"
    if src_html.exists():
        shutil.copy2(src_html, out_dir / "graph.html")
```

- [ ] **Step 4: Run the tests to confirm they pass**

Run: `pytest tests/test_viz.py -k "copy_dist" -v`

Expected: 2 passed.

- [ ] **Step 5: Write the failing test for `_build` (no real npm)**

Append to `tests/test_viz.py`:

```python
def test_build_runs_npm_ci_then_npm_run_build(fake_viz_module, monkeypatch):
    viz_mod, fake_repo = fake_viz_module
    # Force the "needs install" branch by ensuring the marker is missing
    (fake_repo / "node_modules").mkdir()
    # Don't create .package-lock.json so npm ci path is taken
    calls: list[list[str]] = []

    def fake_run(cmd, cwd, check):
        calls.append(cmd)
        # Simulate a successful build by creating the stamp
        (fake_repo / "dist").mkdir(exist_ok=True)
        (fake_repo / "dist" / "index.html").write_text("<html/>")
        (fake_repo / "dist" / ".built-stamp").touch()
        # Also fake-install the marker so the second branch is skipped
        (fake_repo / "node_modules" / ".package-lock.json").write_text("{}")
        from unittest.mock import MagicMock
        return MagicMock(returncode=0)

    monkeypatch.setattr(viz_mod.subprocess, "run", fake_run)
    viz_mod._build()
    assert calls[0] == ["npm", "ci", "--no-audit", "--no-fund"]
    assert calls[1] == ["npm", "run", "build"]


def test_build_skips_npm_ci_when_already_installed(fake_viz_module, monkeypatch):
    viz_mod, fake_repo = fake_viz_module
    (fake_repo / "node_modules" / ".package-lock.json").write_text("{}")
    calls: list[list[str]] = []

    def fake_run(cmd, cwd, check):
        calls.append(cmd)
        (fake_repo / "dist").mkdir(exist_ok=True)
        (fake_repo / "dist" / "index.html").write_text("<html/>")
        (fake_repo / "dist" / ".built-stamp").touch()
        from unittest.mock import MagicMock
        return MagicMock(returncode=0)

    monkeypatch.setattr(viz_mod.subprocess, "run", fake_run)
    viz_mod._build()
    assert calls == [["npm", "run", "build"]]


def test_build_raises_on_npm_failure(fake_viz_module, monkeypatch):
    viz_mod, fake_repo = fake_viz_module
    (fake_repo / "node_modules" / ".package-lock.json").write_text("{}")

    def fake_run(cmd, cwd, check):
        from unittest.mock import MagicMock
        err = MagicMock(returncode=1)
        raise subprocess.CalledProcessError(returncode=1, cmd=cmd)

    monkeypatch.setattr(viz_mod.subprocess, "run", fake_run)
    with pytest.raises(subprocess.CalledProcessError):
        viz_mod._build()
```

- [ ] **Step 6: Run the build tests to confirm they fail**

Run: `pytest tests/test_viz.py -k "build" -v`

Expected: all fail with `AttributeError: module 'graphify.viz' has no attribute '_build'`.

- [ ] **Step 7: Implement `_build`**

In `graphify/viz.py`, add the function (above `ensure_viz_built`):

```python
def _build() -> None:
    """Run `npm ci` (if needed) then `npm run build`. Raises on failure."""
    if not _NODE_MODULES_READY.exists():
        subprocess.run(
            ["npm", "ci", "--no-audit", "--no-fund"],
            cwd=_VIZ_REPO, check=True,
        )
    subprocess.run(["npm", "run", "build"], cwd=_VIZ_REPO, check=True)
    _BUILT_STAMP.touch()
```

- [ ] **Step 8: Run the build tests to confirm they pass**

Run: `pytest tests/test_viz.py -k "build" -v`

Expected: 3 passed.

- [ ] **Step 9: Commit**

```bash
git add graphify/viz.py tests/test_viz.py
git commit -m "feat(viz): _build (npm ci + npm run build) and _copy_dist_to"
```

---

## Task 5: Wire `ensure_viz_built` together with npm-missing error

**Files:**
- Modify: `graphify/viz.py`
- Modify: `tests/test_viz.py`

- [ ] **Step 1: Write the failing test for npm-missing error**

Append to `tests/test_viz.py`:

```python
def test_ensure_viz_built_raises_when_npm_missing_and_stale(
    fake_viz_module, monkeypatch, tmp_path
):
    """If dist is stale and npm is not on PATH, raise a clear error."""
    viz_mod, fake_repo = fake_viz_module
    _populate_fake_repo(fake_repo, with_src=True, with_dist=False)
    monkeypatch.setattr(viz_mod.shutil, "which", lambda _: None)
    with pytest.raises(RuntimeError, match="Node.js 18"):
        viz_mod.ensure_viz_built(tmp_path / "out")


def test_ensure_viz_built_uses_cached_dist_when_fresh(
    fake_viz_module, monkeypatch, tmp_path
):
    """If dist is fresh, do NOT call npm."""
    viz_mod, fake_repo = fake_viz_module
    _populate_fake_repo(fake_repo, with_src=True, with_dist=True,
                        stamp_age_seconds=0)
    calls: list[list[str]] = []
    monkeypatch.setattr(
        viz_mod.subprocess, "run",
        lambda *a, **kw: calls.append(a[0]) or None,
    )
    out_dir = tmp_path / "out"
    viz_mod.ensure_viz_built(out_dir)
    # No npm calls were made
    assert calls == []
    # And dist was copied in
    assert (out_dir / "index.html").exists()
    assert (out_dir / "graph.html").exists()
```

- [ ] **Step 2: Run the new tests to confirm they fail**

Run: `pytest tests/test_viz.py::test_ensure_viz_built_raises_when_npm_missing_and_stale tests/test_viz.py::test_ensure_viz_built_uses_cached_dist_when_fresh -v`

Expected: both fail (the first because the error message check fails; the second because `ensure_viz_built` still raises `NotImplementedError`).

- [ ] **Step 3: Replace the `ensure_viz_built` placeholder**

In `graphify/viz.py`, replace the existing `ensure_viz_built` body:

```python
def ensure_viz_built(out_dir: Path) -> None:
    """Make sure the viz dist/ is fresh, then flatten it into out_dir."""
    if not (_VIZ_REPO / "package.json").exists():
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
```

- [ ] **Step 4: Run the new tests to confirm they pass**

Run: `pytest tests/test_viz.py -v`

Expected: all tests pass (vendored-dir-missing, is_built_fresh×4, copy_dist×2, build×3, npm-missing, fresh-cache).

- [ ] **Step 5: Run the full viz test suite**

Run: `pytest tests/test_viz.py -v`

Expected: all green.

- [ ] **Step 6: Commit**

```bash
git add graphify/viz.py tests/test_viz.py
git commit -m "feat(viz): ensure_viz_built wires freshness + build + copy"
```

---

## Task 6: Extract `_build_aggregated_and_recursive` from `to_html`

**Files:**
- Modify: `graphify/export.py`
- Create: `tests/test_export_html.py` (skeleton only — full test in Task 9)

- [ ] **Step 1: Read the existing aggregated code in `to_html`**

Open `graphify/export.py` and locate the block that runs when
`G.number_of_nodes() > limit` and `node_limit is not None`. It builds
a `meta = nx.Graph()`, populates aggregated community nodes/edges,
remaps `graph["hyperedges"]`, and recursively calls
`to_html(meta, meta_communities, output_path, community_labels, member_counts=mc)`.

The block runs from roughly the `if G.number_of_nodes() > limit:` line
to the `print(f"graph.html written (aggregated: ..."` line.

- [ ] **Step 2: Add a regression test for the hyperedge remap**

`tests/fixtures/graph_with_hyperedges.json` — JSON fixture with a
`graph.hyperedges` block whose `nodes` reference per-community
node IDs:

```json
{
  "directed": false,
  "multigraph": false,
  "graph": {
    "hyperedges": [
      {
        "id": "h1",
        "label": "Cross-community topic",
        "nodes": ["node_a_in_c0", "node_b_in_c1", "node_c_in_c0"],
        "relation": "participate_in",
        "confidence": "INFERRED"
      }
    ]
  },
  "nodes": [
    {"id": "node_a_in_c0", "community": 0},
    {"id": "node_b_in_c1", "community": 1},
    {"id": "node_c_in_c0", "community": 0}
  ],
  "links": [
    {"source": "node_a_in_c0", "target": "node_b_in_c1", "confidence": "EXTRACTED"},
    {"source": "node_b_in_c1", "target": "node_c_in_c0", "confidence": "EXTRACTED"}
  ]
}
```

`tests/test_export_aggregated.py` (separate file to keep the
aggregated concerns isolated):

```python
"""Regression tests for the aggregated-community view hyperedge remap.

The aggregated view collapses per-node IDs to per-community IDs.
Hyperedges reference node IDs and must be remapped to community IDs
so the viz layer can render them on the meta-graph.
"""
from __future__ import annotations
import json
from pathlib import Path
import networkx as nx
import pytest

FIXTURE = Path(__file__).parent / "fixtures" / "graph_with_hyperedges.json"


def _build_graph_from_fixture() -> tuple[nx.Graph, dict[int, list[str]]]:
    data = json.loads(FIXTURE.read_text())
    G = nx.Graph()
    communities: dict[int, list[str]] = {}
    for n in data["nodes"]:
        G.add_node(n["id"], label=n["id"])
        communities.setdefault(n["community"], []).append(n["id"])
    for e in data["links"]:
        G.add_edge(e["source"], e["target"], confidence=e["confidence"])
    G.graph["hyperedges"] = data["graph"]["hyperedges"]
    return G, communities


def test_aggregated_view_remaps_hyperedge_node_ids(monkeypatch, tmp_path):
    """Hyperedge node IDs must collapse to their community IDs in aggregated view."""
    from graphify.export import _build_aggregated_and_recursive

    G, communities = _build_graph_from_fixture()
    out_path = tmp_path / "graph.html"

    # Stub: do NOT actually call the real to_html recursion or viz build
    captured: dict = {}

    def fake_to_html(meta, meta_comm, out, **kwargs):
        captured["hyperedges"] = meta.graph.get("hyperedges", [])
        # Write a stub so downstream code finds the file
        out.write_text("<html/>")

    monkeypatch.setattr(
        "graphify.export.to_html", fake_to_html
    )
    # Also stub ensure_viz_built to a no-op (Task 9 will replace this)
    monkeypatch.setattr(
        "graphify.viz.ensure_viz_built", lambda *a, **kw: None
    )

    _build_aggregated_and_recursive(
        G, communities, community_labels=None, member_counts=None,
        output_path=out_path,
    )

    # The hyperedge in the meta-graph should reference community IDs
    # "0" and "1" only (deduped, sorted/insertion order may vary)
    remapped = captured["hyperedges"]
    assert len(remapped) == 1
    nodes_in_hyperedge = set(remapped[0]["nodes"])
    assert nodes_in_hyperedge == {"0", "1"}, (
        f"expected deduped community IDs, got {nodes_in_hyperedge}"
    )
```

- [ ] **Step 3: Run the test to confirm it fails**

Run: `pytest tests/test_export_aggregated.py -v`

Expected: FAIL with `ImportError: cannot import name '_build_aggregated_and_recursive' from 'graphify.export'`.

- [ ] **Step 4: Extract the function**

In `graphify/export.py`, BEFORE the existing `to_html` definition, add
a new helper:

```python
def _build_aggregated_and_recursive(
    G: "nx.Graph",
    communities: dict[int, list[str]],
    community_labels: dict[int, str] | None,
    member_counts: dict[int, int] | None,
    output_path: "Path",
) -> None:
    """Build an aggregated community meta-graph, then recurse into to_html.

    Preserves the original behavior of the inline aggregated code path:
    one node per community (labeled with community_labels if provided),
    edge weight = number of cross-community edges, hyperedges remapped
    from per-node IDs to per-community IDs (deduped, dropping edges
    that don't span >= 2 communities).
    """
    from collections import Counter as _Counter
    import networkx as _nx

    node_to_community = {nid: cid for cid, members in communities.items() for nid in members}
    meta = _nx.Graph()
    for cid, members in communities.items():
        meta.add_node(str(cid), label=(community_labels or {}).get(cid, f"Community {cid}"))
    edge_counts: _Counter = _Counter()
    for u, v in G.edges():
        cu, cv = node_to_community.get(u), node_to_community.get(v)
        if cu is not None and cv is not None and cu != cv:
            edge_counts[(min(cu, cv), max(cu, cv))] += 1
    for (cu, cv), w in edge_counts.items():
        meta.add_edge(str(cu), str(cv), weight=w,
                      relation=f"{w} cross-community edges", confidence="AGGREGATED")
    if meta.number_of_nodes() <= 1:
        print("Single community - aggregated view not useful. Skipping graph.html.")
        return
    meta_communities = {cid: [str(cid)] for cid in communities}
    mc = {cid: len(members) for cid, members in communities.items()}

    # Remap hyperedges from semantic node IDs to community IDs
    raw_hyperedges = G.graph.get("hyperedges", [])
    if raw_hyperedges:
        remapped = []
        for he in raw_hyperedges:
            he_members = he.get("nodes") or he.get("members") or []
            comm_ids, seen = [], set()
            for nid in he_members:
                c = node_to_community.get(nid)
                if c is None:
                    continue
                s = str(c)
                if s in seen:
                    continue
                seen.add(s)
                comm_ids.append(s)
            if len(comm_ids) < 2:
                continue
            remapped.append({
                "id": he.get("id", ""),
                "label": he.get("label") or he.get("relation", "").replace("_", " "),
                "nodes": comm_ids,
            })
        meta.graph["hyperedges"] = remapped

    to_html(meta, meta_communities, output_path,
            community_labels=community_labels, member_counts=mc)
    print(f"graph.html written (aggregated: {meta.number_of_nodes()} community nodes, {meta.number_of_edges()} cross-community edges)")
    print("Tip: run with --obsidian for full node-level detail.")
```

- [ ] **Step 5: Run the test to confirm it passes**

Run: `pytest tests/test_export_aggregated.py -v`

Expected: PASS.

- [ ] **Step 6: Replace the inline aggregated block in `to_html` with a call to the new function**

In `graphify/export.py::to_html`, find the block that begins with:

```python
    if G.number_of_nodes() > limit:
        if node_limit is not None:
            # Build aggregated community meta-graph
            from collections import Counter as _Counter
            import networkx as _nx
            print(f"Graph has {G.number_of_nodes()} nodes (above {limit} limit). Building aggregated community view...")
            ...
            return
        raise ValueError(...)
```

Replace the entire `if node_limit is not None:` branch (the body
that builds `meta` and recursively calls `to_html`) with:

```python
    if G.number_of_nodes() > limit:
        if node_limit is not None:
            print(f"Graph has {G.number_of_nodes()} nodes (above {limit} limit). Building aggregated community view...")
            _build_aggregated_and_recursive(
                G, communities, community_labels, member_counts, output_path,
            )
            return
        raise ValueError(...)
```

Keep the `raise ValueError(...)` line below it unchanged.

- [ ] **Step 7: Run the aggregated test again to confirm the refactor preserves behavior**

Run: `pytest tests/test_export_aggregated.py -v`

Expected: PASS.

- [ ] **Step 8: Run the full graphify test suite to confirm no regression**

Run: `pytest tests/ -q --ignore=tests/test_export_html.py`

Expected: all existing tests pass (we changed nothing else, but check
to be sure — especially anything that mocks or asserts on the inline
aggregated block).

- [ ] **Step 9: Commit**

```bash
git add graphify/export.py tests/test_export_aggregated.py tests/fixtures/graph_with_hyperedges.json
git commit -m "refactor(export): extract _build_aggregated_and_recursive helper"
```

---

## Task 7: Add `_inject_community_labels` helper in `export.py`

**Files:**
- Modify: `graphify/export.py`
- Create: `tests/test_export_community_labels.py`

- [ ] **Step 1: Write the failing test**

`tests/test_export_community_labels.py`:

```python
"""Tests for the _inject_community_labels helper."""
from __future__ import annotations
import networkx as nx
from graphify.export import _inject_community_labels


def test_injects_community_name_attr_on_every_node():
    G = nx.Graph()
    G.add_node("a", label="alpha")
    G.add_node("b", label="beta")
    G.add_node("c", label="gamma")
    communities = {0: ["a", "b"], 1: ["c"]}
    labels = {0: "core", 1: "ui"}

    out = _inject_community_labels(G, communities, labels)

    assert out.nodes["a"]["communityName"] == "core"
    assert out.nodes["b"]["communityName"] == "core"
    assert out.nodes["c"]["communityName"] == "ui"


def test_falls_back_to_default_label_when_not_in_labels_dict():
    G = nx.Graph()
    G.add_node("a")
    G.add_node("b")
    communities = {0: ["a"], 1: ["b"]}
    labels = {0: "core"}  # community 1 not in labels

    out = _inject_community_labels(G, communities, labels)

    assert out.nodes["a"]["communityName"] == "core"
    assert out.nodes["b"]["communityName"] == "Community 1"


def test_no_op_when_labels_is_none():
    G = nx.Graph()
    G.add_node("a")
    communities = {0: ["a"]}
    out = _inject_community_labels(G, communities, None)
    # No communityName injected
    assert "communityName" not in out.nodes["a"]
```

- [ ] **Step 2: Run the test to confirm it fails**

Run: `pytest tests/test_export_community_labels.py -v`

Expected: FAIL with `ImportError: cannot import name '_inject_community_labels'`.

- [ ] **Step 3: Implement the helper**

In `graphify/export.py`, add the function (anywhere near the other
private helpers — place it BEFORE `to_html`):

```python
def _inject_community_labels(
    G: "nx.Graph",
    communities: dict[int, list[str]],
    community_labels: dict[int, str] | None,
) -> "nx.Graph":
    """Add a `communityName` attribute to every node, derived from
    community_labels (or a default like "Community N" if absent).

    Returns a new graph; the input is not mutated.
    """
    if not community_labels:
        return G
    out = G.copy()
    for cid, members in communities.items():
        name = community_labels.get(cid) or f"Community {cid}"
        for nid in members:
            if out.has_node(nid):
                out.nodes[nid]["communityName"] = name
    return out
```

- [ ] **Step 4: Run the test to confirm it passes**

Run: `pytest tests/test_export_community_labels.py -v`

Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git add graphify/export.py tests/test_export_community_labels.py
git commit -m "feat(export): _inject_community_labels adds communityName attr"
```

---

## Task 8: Add `memberCount` injection for aggregated view

**Files:**
- Modify: `graphify/export.py`
- Create: `tests/test_export_member_count.py`

- [ ] **Step 1: Write the failing test**

`tests/test_export_member_count.py`:

```python
"""Tests that the aggregated meta-graph nodes carry memberCount."""
from __future__ import annotations
import json
from pathlib import Path
import networkx as nx

FIXTURE = Path(__file__).parent / "fixtures" / "graph_with_hyperedges.json"


def test_aggregated_meta_nodes_have_member_count(monkeypatch, tmp_path):
    from graphify.export import _build_aggregated_and_recursive

    data = json.loads(FIXTURE.read_text())
    G = nx.Graph()
    communities: dict[int, list[str]] = {}
    for n in data["nodes"]:
        G.add_node(n["id"])
        communities.setdefault(n["community"], []).append(n["id"])
    G.graph["hyperedges"] = data["graph"]["hyperedges"]

    captured: dict = {}

    def fake_to_html(meta, meta_comm, out, **kwargs):
        captured["meta"] = meta
        out.write_text("<html/>")

    monkeypatch.setattr("graphify.export.to_html", fake_to_html)
    monkeypatch.setattr("graphify.viz.ensure_viz_built", lambda *a, **kw: None)

    out_path = tmp_path / "graph.html"
    _build_aggregated_and_recursive(
        G, communities, community_labels=None, member_counts=None,
        output_path=out_path,
    )

    meta = captured["meta"]
    # Two communities in the fixture: 0 (2 members) and 1 (1 member)
    assert meta.nodes["0"]["memberCount"] == 2
    assert meta.nodes["1"]["memberCount"] == 1
```

- [ ] **Step 2: Run the test to confirm it fails**

Run: `pytest tests/test_export_member_count.py -v`

Expected: FAIL with `KeyError: 'memberCount'` (or `AttributeError`).

- [ ] **Step 3: Update `_build_aggregated_and_recursive` to inject `memberCount`**

In `graphify/export.py`, find the line in `_build_aggregated_and_recursive` that adds the community nodes to `meta`:

```python
    for cid, members in communities.items():
        meta.add_node(str(cid), label=(community_labels or {}).get(cid, f"Community {cid}"))
```

Replace it with:

```python
    for cid, members in communities.items():
        meta.add_node(
            str(cid),
            label=(community_labels or {}).get(cid, f"Community {cid}"),
            memberCount=len(members),
            communityName=(community_labels or {}).get(cid) or f"Community {cid}",
        )
```

(The `communityName` is also injected here for the aggregated case
where the helper from Task 7 isn't on the call path.)

- [ ] **Step 4: Run the test to confirm it passes**

Run: `pytest tests/test_export_member_count.py -v`

Expected: PASS.

- [ ] **Step 5: Re-run the hyperedge test to confirm no regression**

Run: `pytest tests/test_export_aggregated.py tests/test_export_community_labels.py -v`

Expected: all green.

- [ ] **Step 6: Commit**

```bash
git add graphify/export.py tests/test_export_member_count.py
git commit -m "feat(export): aggregated meta nodes carry memberCount + communityName"
```

---

## Task 9: Rewrite `to_html` to delegate to `ensure_viz_built`

**Files:**
- Modify: `graphify/export.py`
- Create: `tests/test_export_html.py`

- [ ] **Step 1: Write the failing test — happy path**

`tests/test_export_html.py`:

```python
"""Tests for the new graphify.export.to_html flow.

These tests monkeypatch graphify.viz.ensure_viz_built so they can run
in CI without npm. They verify the orchestration: writing graph.json,
copying the dist, and creating graph.html.
"""
from __future__ import annotations
import json
from pathlib import Path
import networkx as nx
import pytest


@pytest.fixture
def small_graph() -> tuple[nx.Graph, dict[int, list[str]]]:
    G = nx.Graph()
    G.add_node("alpha", label="alpha")
    G.add_node("beta", label="beta")
    G.add_node("gamma", label="gamma")
    G.add_edge("alpha", "beta", relation="calls", confidence="EXTRACTED")
    G.add_edge("beta", "gamma", relation="imports", confidence="INFERRED")
    return G, {0: ["alpha", "beta"], 1: ["gamma"]}


def test_to_html_writes_graph_json_and_html(monkeypatch, tmp_path, small_graph):
    G, communities = small_graph
    out_path = tmp_path / "graph.html"
    calls: list = []

    def fake_ensure(out_dir: Path) -> None:
        calls.append(out_dir)
        (out_dir / "index.html").write_text("<html><body>viz-stub</body></html>")
        (out_dir / "graph.html").write_text("<html><body>viz-stub</body></html>")
        (out_dir / "assets").mkdir()
        (out_dir / "assets" / "main.js").write_text("// bundle")

    monkeypatch.setattr("graphify.viz.ensure_viz_built", fake_ensure)

    from graphify.export import to_html
    to_html(G, communities, str(out_path))

    json_path = tmp_path / "graph.json"
    assert json_path.exists()
    data = json.loads(json_path.read_text())
    assert "nodes" in data and "links" in data
    assert {n["id"] for n in data["nodes"]} == {"alpha", "beta", "gamma"}
    assert {e["source"] for e in data["links"]} | {e["target"] for e in data["links"]} == {"alpha", "beta", "gamma"}
    assert out_path.exists()
    assert calls == [tmp_path]


def test_to_html_creates_parent_directory_if_missing(
    monkeypatch, tmp_path, small_graph
):
    """to_html must work when output_path's parent doesn't exist yet."""
    G, communities = small_graph
    out_path = tmp_path / "nested" / "deep" / "graph.html"

    monkeypatch.setattr(
        "graphify.viz.ensure_viz_built",
        lambda out_dir: (out_dir / "graph.html").write_text("x"),
    )

    from graphify.export import to_html
    to_html(G, communities, str(out_path))

    assert out_path.exists()
    assert (tmp_path / "nested" / "deep" / "graph.json").exists()


def test_to_html_raises_when_graph_too_large_and_no_node_limit(
    monkeypatch, small_graph
):
    """If GRAPHIFY_VIZ_NODE_LIMIT is hit and no node_limit was passed, raise."""
    G, communities = small_graph
    monkeypatch.setenv("GRAPHIFY_VIZ_NODE_LIMIT", "1")
    monkeypatch.setattr("graphify.viz.ensure_viz_built", lambda *a, **kw: None)
    from graphify.export import to_html
    with pytest.raises(ValueError, match="too large"):
        to_html(G, communities, "/tmp/graph.html")
```

- [ ] **Step 2: Run the test to confirm it fails**

Run: `pytest tests/test_export_html.py -v`

Expected: FAIL (the existing `to_html` is the long inlined version;
some of these tests will fail because the existing implementation
doesn't call `ensure_viz_built` and may not raise `ValueError` with
"too large" on a 3-node graph with limit=1).

- [ ] **Step 3: Rewrite the body of `to_html`**

In `graphify/export.py`, locate the `def to_html(` line and replace
its body. Keep the function signature unchanged. The new body:

```python
def to_html(
    G: "nx.Graph",
    communities: dict[int, list[str]],
    output_path: str,
    community_labels: dict[int, str] | None = None,
    member_counts: dict[int, int] | None = None,
    node_limit: int | None = None,
) -> None:
    """Generate an interactive graph.html using the graphify-viz frontend.

    Backwards-compatible contract: same parameters, same `node_limit`
    semantics, same aggregated-community fallback, same `ValueError`
    on graphs that exceed GRAPHIFY_VIZ_NODE_LIMIT.
    """
    output_path = Path(output_path)
    out_dir = output_path.parent
    json_path = out_dir / "graph.json"

    # ---- 1. Limit + aggregated logic ----
    limit = node_limit if node_limit is not None else _viz_node_limit()
    if G.number_of_nodes() > limit:
        if node_limit is not None:
            print(
                f"Graph has {G.number_of_nodes()} nodes (above {limit} limit). "
                f"Building aggregated community view..."
            )
            _build_aggregated_and_recursive(
                G, communities, community_labels, member_counts, output_path,
            )
            return
        raise ValueError(
            f"Graph has {G.number_of_nodes()} nodes - too large for HTML "
            f"viz (limit: {limit}). Use --no-viz, raise "
            f"GRAPHIFY_VIZ_NODE_LIMIT, or reduce input size."
        )

    # ---- 2. Inject communityName if community_labels provided ----
    if community_labels:
        G = _inject_community_labels(G, communities, community_labels)

    # ---- 3. Write graph.json (reuse existing to_json) ----
    to_json(G, communities, str(json_path))

    # ---- 4. Bring up viz and flatten dist into out_dir ----
    from graphify.viz import ensure_viz_built
    ensure_viz_built(out_dir)

    print(
        f"graph.html written (viz-based, {G.number_of_nodes()} nodes, "
        f"{G.number_of_edges()} edges)"
    )
```

- [ ] **Step 4: Run the new tests to confirm they pass**

Run: `pytest tests/test_export_html.py -v`

Expected: 3 passed.

- [ ] **Step 5: Re-run the full graphify test suite**

Run: `pytest tests/ -q`

Expected: all green. (If any pre-existing test referenced the
inlined aggregated block or the old `to_html` internals, fix them —
but this should not happen since the function signature and public
behavior are unchanged.)

- [ ] **Step 6: Commit**

```bash
git add graphify/export.py tests/test_export_html.py
git commit -m "refactor(export): to_html delegates to graphify.viz.ensure_viz_built"
```

---

## Task 10: Viz changes — read `communityName` and `memberCount` in `dataAdapter.js`

**Files:**
- Modify: `graphify-viz/src/lib/dataAdapter.js`

**Repo note:** This task edits the `graphify-viz` standalone repo at
`D:\vscode\graphify-viz` (NOT inside the parent repo). The flow is:

1. Make the edit in `D:\vscode\graphify-viz/src/lib/dataAdapter.js`.
2. Commit there (`D:\vscode\graphify-viz`).
3. Sync the change into the parent repo's vendored copy by running
   `powershell -File tools/sync_viz.ps1` from `D:\vscode\graphify-more`.
4. Commit the sync in the parent repo.

The vendored copy is plain files — no git linkage between the two
repos, no submodule pointer.

- [ ] **Step 1: Locate the spots where `Community ${cid}` is hardcoded**

In `D:\vscode\graphify-viz\src\lib\dataAdapter.js`, search for the literal
`Community ${` and for `n.community ?? 0`. There are roughly:

- The `communityName` field on god nodes (currently `Community ${cid}`).
- The `communityName` field on member nodes (currently `Community ${cid}`).
- The hub node label (currently `Community ${cid} (${hub.memberCount})`).

- [ ] **Step 2: Build the viz and run it to confirm baseline**

```bash
cd D:/vscode/graphify-viz
npm run build
```

Expected: builds cleanly. (This is a sanity check; we will rebuild
again at the end of the task.)

- [ ] **Step 3: Edit `dataAdapter.js` to honor `communityName`**

Inside the god-node branch (where `if (isGod) {`), change:

```js
        communityName: `Community ${cid}`,
```

to:

```js
        communityName: n.communityName ?? `Community ${cid}`,
```

Inside the member-node `else` branch, change:

```js
        communityName: `Community ${cid}`,
```

to:

```js
        communityName: n.communityName ?? `Community ${cid}`,
```

Inside the community_hub loop, change the `label` line from:

```js
        label: `Community ${cid} (${hub.memberCount})`,
```

to:

```js
        label: `${n.communityName ?? `Community ${cid}`} (${hub.memberCount})`,
```

(Note: inside the community_hub loop the raw node is `hub`, not `n`;
use the equivalent field. If the raw hub has no `communityName`, fall
back as shown. The viz should also pull `communityName` from the
aggregated case in the same way — the Python `to_json` path writes
`communityName` for raw nodes; the aggregated path writes it via
`_build_aggregated_and_recursive`.)

- [ ] **Step 4: Edit `dataAdapter.js` to honor `memberCount` for size**

In the member-node sizing code (the `else` branch where `size = 10 +
30 * (degree / maxDeg)`), the aggregated case has the meta-node's own
`memberCount` instead of a real `degree`. The cleanest fix: prefer
`memberCount` over `degree` when present.

Find the lines:

```js
      const size = 10 + 30 * (degree / maxDeg);
      const fontSize = degree >= fontThreshold ? fontBase : 0;
```

Replace them with:

```js
      const sizeMetric = n.memberCount ?? degree;
      const size = 10 + 30 * (sizeMetric / maxDeg);
      const fontSize = sizeMetric >= fontThreshold ? fontBase : 0;
```

(`maxDeg` is computed from `degreeMap` — for the aggregated case, the
hub node's actual edges in the meta graph will be far fewer than
`memberCount`. If sizing looks off in the aggregated case, a future
task can compute `maxDeg` from `max(memberCount)` separately. For
now, this is a strict improvement over ignoring `memberCount`.)

- [ ] **Step 5: Build the viz again**

```bash
cd D:/vscode/graphify-viz
npm run build
```

Expected: builds cleanly.

- [ ] **Step 6: Commit the viz change in the viz repo**

```bash
cd D:/vscode/graphify-viz
git add src/lib/dataAdapter.js
git commit -m "feat(dataAdapter): honor communityName and memberCount from raw nodes"
```

- [ ] **Step 7: Sync the change into the parent repo and commit**

```bash
cd D:/vscode/graphify-more
powershell -File tools/sync_viz.ps1
git add graphify/_viz/src/lib/dataAdapter.js
git commit -m "chore: sync graphify-viz (communityName + memberCount support)"
```

---

## Task 11: Viz changes — read `communityName` in `sphere3dRenderer.js`

**Files:**
- Modify: `graphify-viz/src/lib/sphere3dRenderer.js`

- [ ] **Step 1: Search for hardcoded community names in the 3D renderer**

```bash
grep -n "Community " D:/vscode/graphify-viz/src/lib/sphere3dRenderer.js
```

The 3D legend and info panel likely build a `Community N` label from
the cid. The exact spots depend on the 3D code; this is typically in
a `_buildLegend()` or `_showInfoPanel()` method.

- [ ] **Step 2: Apply the same `communityName` lookup pattern**

For each `Community ${cid}` site, prefer the raw node's
`communityName` field if present:

```js
// Before
const label = `Community ${cid}`;
// After
const label = node.communityName ?? `Community ${cid}`;
```

(Exact variable names will differ; the principle is the same.)

- [ ] **Step 3: Build and commit in the viz repo**

```bash
cd D:/vscode/graphify-viz
npm run build
git add src/lib/sphere3dRenderer.js
git commit -m "feat(sphere3d): honor communityName in 3D legend and info panel"
```

- [ ] **Step 4: Sync into the parent repo and commit**

```bash
cd D:/vscode/graphify-more
powershell -File tools/sync_viz.ps1
git add graphify/_viz/src/lib/sphere3dRenderer.js
git commit -m "chore: sync graphify-viz (3D communityName)"
```

---

## Task 12: End-to-end smoke test

**Files:** none (manual test)

- [ ] **Step 1: Build the viz one more time**

```bash
cd graphify/_viz
npm run build
cd ../..
```

- [ ] **Step 2: Run a small export against a real project**

Pick any small Python repo (or use the graphify repo itself). Run:

```bash
cd <some-small-project>
graphify .
ls graphify-out/
```

Expected: `graph.html`, `graph.json`, `index.html`, `assets/`,
`favicon.svg` all present in `graphify-out/`.

- [ ] **Step 3: Open `graphify-out/graph.html` via http.server**

```bash
cd graphify-out
python -m http.server 8000
```

Visit `http://localhost:8000/graph.html` in a browser. Verify:

- The graph loads (no console errors).
- 2D mode is the default and renders.
- 3D mode toggle works.
- Search and Info panel work.
- Legend toggles communities.
- A node with a custom community name (set via `community_labels` in
  the Python side) shows the custom name in the sidebar / legend.

- [ ] **Step 4: Run the full test suite one more time**

```bash
pytest tests/ -q
```

Expected: all green.

- [ ] **Step 5: Commit any remaining doc tweaks (NOT README — see spec)**

If any inline docstring or comment needs a final polish, do it now
and commit. Do NOT touch `README.md` or `ARCHITECTURE.md` — the
user explicitly deferred those.

---

## Out of Scope (manual follow-up, not in this plan)

- Updating `~/.claude/skills/graphify/SKILL.md` to add the
  `python -m http.server` hint for `file://` users. (User's
  private skill doc — left for the user to update.)
- Updating `graphify/README.md` install section to mention
  Node.js 18+. (Deferred per spec — feature is not yet at
  publishable state.)
- Updating `graphify/ARCHITECTURE.md` to note `to_html`
  delegates to graphify-viz. (Deferred per spec.)

---

## Acceptance Checklist

- [ ] `graphify .` writes `graph.html` + `graph.json` in `graphify-out/`.
- [ ] The HTML loads in a browser via `python -m http.server` and shows 2D/3D.
- [ ] `--no-viz` skips HTML generation (existing behavior).
- [ ] `GRAPHIFY_VIZ_NODE_LIMIT=1` raises `ValueError` for any graph.
- [ ] Setting `node_limit` and exceeding it triggers aggregated community view.
- [ ] Aggregated view hyperedges are correctly remapped (regression test).
- [ ] `community_labels={0: "core"}` makes the label "core" appear in the sidebar.
- [ ] CI passes: `pytest tests/ -q` runs without npm.
- [ ] `graphify-viz` is vendored into `graphify/_viz/`; sync via `tools/sync_viz.ps1` works in both directions.
- [ ] No `README.md` / `ARCHITECTURE.md` changes (deferred per user).

### Display mode acceptance (post-script addition)

- [ ] SettingsBar's mode dropdown shows `auto / full / hub / flat` (4 options).
- [ ] Toggling to `flat` renders 3,990 member nodes with all edges drawn
      member-to-member (no hub nodes visible, no fixed-position
      unresponsive dots).
- [ ] Toggling back to `progressive` re-shows the 266 community hubs.
- [ ] Toggling between modes does not leave ghost items in the
      DataSet (verified by Puppeteer probes that showed
      `dsLen === 4256` consistently across mode toggles).
