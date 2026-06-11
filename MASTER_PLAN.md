# Graphify-Viz 并行构建计划

## 项目路径
`D:\vscode\graphify-viz`

## 已完成文件（不可修改接口）
- `index.html` - 入口，已包含 sidebar 骨架结构
- `src/main.js` - 入口，导入 App
- `src/App.js` - 主控制器，已实例化 Search/InfoPanel/Legend/VisRenderer
- `src/styles/main.css` - 全局样式，定义了所有 CSS 类名（见下方）
- `src/lib/graphLoader.js` - `loadGraph(url)` -> Promise<rawGraph>
- `src/lib/dataAdapter.js` - `adaptGraphData(raw)` -> {nodes, edges, communities, legend, hyperedges, raw}
- `src/lib/visRenderer.js` - `VisRenderer` 类，封装 vis-network
- `src/components/Search.js` - 搜索组件，已完成

## CSS 类名契约（组件必须遵循）
### InfoPanel
- 容器: `#info-section`
- 标题栏: `.info-header`
- 内容区: `.info-body`
- 空状态: `.info-empty`
- 字段: `.info-field` > `.info-field-label` + `.info-field-value`
- 邻居区: `.info-neighbors` > `.neighbor-tag` > `.neighbor-tag-dot`

### Legend
- 容器: `#legend-section`
- 标题栏: `.legend-header`
- 控制区: `.legend-controls` > label > input
- 列表: `.legend-list` > `.legend-item`
- 项: `.legend-item` > `.legend-item-checkbox` + `.legend-dot` + `.legend-label` + `.legend-count`
- 禁用态: `.legend-item.dimmed`

## 接口契约

### InfoPanel 构造函数
```js
new InfoPanel({
  container: HTMLElement,      // document.getElementById('info-section')
  onNeighborClick: (nodeId) => void
})
```
方法:
- `show(node, neighbors)` - node: vis-node 对象, neighbors: vis-node[]
- `clear()` - 显示空状态

### Legend 构造函数
```js
new Legend({
  container: HTMLElement,      // document.getElementById('legend-section')
  items: [{cid, color, label, count}],  // 来自 dataAdapter.js
  onToggle: (cid, visible) => void,
  onToggleAll: (visible) => void
})
```

## 数据格式
- nodes: `{id, label, color:{background, border, highlight, hover}, size, font, title, community, sourceFile, fileType, degree}`
- edges: `{id, from, to, label, title, dashes, width, color, smooth, arrows, confidence}`
- legend: `{cid, color, label, count}[]`

## 依赖
- 项目已安装 `vis-network`, `gsap`
- 使用原生 ES modules (Vite)
- 不可引入 React/Vue 等框架

## 各 Agent 任务

### Agent A: InfoPanel 组件
文件: `src/components/InfoPanel.js`
- 实现 InfoPanel 类
- show() 渲染节点信息（标签、类型、社区、来源文件、度数）
- 渲染邻居标签列表，点击触发 onNeighborClick
- clear() 显示 "Click a node to inspect it"
- 使用 main.css 中定义的类名

### Agent B: Legend 组件
文件: `src/components/Legend.js`
- 实现 Legend 类
- 渲染社区列表，每项带复选框、颜色点、名称、计数
- 实现 "Select All" 复选框（indeterminate 状态）
- 点击切换单个社区显隐
- 点击 Select All 切换全部
- 使用 main.css 中定义的类名

### Agent C: 清理 + Vite 配置
- 删除 Vite 模板默认文件: `src/style.css`, `src/counter.js`, `src/assets/`
- 创建 `vite.config.js` 确保 public/graph.json 被正确处理
- 验证 `npm run build` 能成功
- 如有问题修复

### 我 (主 Agent): GSAP 动画精调
文件: `src/lib/gsapAnimations.js`
- 设计节点入场 stagger 动画
- 设计聚焦飞入平滑缓动
- 设计侧边栏信息面板过渡
- 设计搜索结果显示动画
- 设计图例切换动画

---

## 3D 模式状态 (2026-06)

`layout = sphere3d` 已经从"基础球体 + 有限交互"升级到与 2D 等价的完整交互。详见 `docs/3d.md`。

**已修复**:
- ✅ 构造函数 destructure 漏 `onContext` — 右键菜单现已生效
- ✅ 高亮被 GSAP proxy 覆盖 — 改用 `_state Map<id, {color, scale, hidden}>` 持久化状态
- ✅ z 维度 `* 0.3` 扁圆 — 重写为 Fibonacci 球面 + 椭球轴向缩放
- ✅ 2D-only API 在 3D 下死按钮 — `onNodeClick` / `focusNode` / `hideNode` / `highlightNeighbors` / `toggleCommunity` / `_expandHub` / `_showHubMembers` / `explainNode` / `_showInfo` 全部加 `in3D` 分支
- ✅ 3D 邻居依赖 2D vis — 新增 `_adj` 邻接表 + `getNeighbors()`,3D 自给
- ✅ `nodes._edges` 副作用 — 改传 `links` 显式参数

**3D 公开 API**:
`getNeighbors / hide / unhide / setHidden / highlightNeighbors / resetNeighborHighlight / focusNode / fitToNodes / expandHub / pulseNode / highlight`

**新测试**:
`test-3d-rightclick.mjs` / `test-3d-hide.mjs` / `test-3d-neighbors.mjs` / `test-3d-focus.mjs` / `test-3d-ellipsoid.mjs`

**文档**: `docs/3d.md`
