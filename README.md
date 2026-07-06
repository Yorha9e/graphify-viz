# Graphify Viz

一个用于知识图谱可视化的交互式前端，支持 **2D 力导向图** 与 **3D 球体布局** 双模式渲染。

[English below](#english)

---

## 功能特性

- **双模式渲染**
  - **2D 模式**：基于 [vis-network](https://visjs.org/) 的力导向（force）与径向（radial）布局
  - **3D 模式**：基于 [Three.js](https://threejs.org/) 的椭球体布局，God 节点居中、社团沿球面分布
- **自适应性能分档**（High / Medium / Low）：根据设备能力与图规模自动降级渲染质量
- **层级化视图**：支持渐进式（progressive）、聚合（hub-only）、扁平（flat）三种数据模式
- **丰富交互**
  - 节点搜索、点击聚焦、高亮邻居
  - 右键菜单（聚焦 / 解释 / 隐藏 / 高亮邻居）
  - 社团显隐切换（图例控制）
  - 3D 自动旋转、相机飞行、节点脉冲动画
- **GSAP 动画**：节点入场、信息面板过渡、统计数字滚动等细腻动效
- **超边（Hyperedge）凸包**：支持高置信度关系组的视觉聚合

## 技术栈

| 层 | 依赖 |
|---|---|
| 构建工具 | [Vite](https://vitejs.dev/) |
| 2D 渲染 | [vis-network](https://visjs.org/) |
| 3D 渲染 | [Three.js](https://threejs.org/) r128 |
| 动画 | [GSAP](https://greensock.com/gsap/) |
| 测试 | [Puppeteer](https://pptr.dev/) |

## 快速开始

```bash
# 安装依赖
npm install

# 开发服务器
npm run dev

# 构建
npm run build

# 预览生产构建
npm run preview
```

## 项目结构

```
src/
├── App.js                 # 主控制器，管理 2D/3D 切换与全局状态
├── main.js                # 入口
├── components/            # UI 组件
│   ├── ContextMenu.js
│   ├── InfoPanel.js
│   ├── Legend.js
│   ├── Search.js
│   └── SettingsBar.js
├── lib/                   # 核心库
│   ├── dataAdapter.js     # 原始图数据 → vis-network 格式适配
│   ├── deviceCapability.js # 设备能力检测与分档
│   ├── graphLoader.js     # 图数据加载器
│   ├── gsapAnimations.js  # 动画定义
│   ├── hierarchyBuilder.js # 层级结构构建
│   ├── sphereLayout.js    # 3D 椭球布局算法
│   ├── sphere3dRenderer.js # Three.js 3D 渲染器
│   └── visRenderer.js     # vis-network 2D 渲染器
└── styles/
    └── main.css
```

## 3D 模式说明

在 SettingsBar 中将 **layout** 切换为 `sphere3d` 即可进入 3D 视图。

- God 节点固定在原点，前 24 个高影响力社团作为锚点 hub 沿 Fibonacci 球面均匀分布
- Member 节点围绕所属 hub 在 32° 圆锥内散布
- 支持完整的节点交互：拾取、聚焦、邻居高亮、hub 展开/折叠
- 相机飞行、自动慢速旋转、帧率自适应节流

详见 [`docs/3d.md`](docs/3d.md)。

## 数据格式

项目默认读取 `public/graph.json`（NetworkX 导出的节点链接 JSON），包含：

- `nodes`: `id`, `label`, `community`, `sourceFile`, `fileType`, ...
- `links` (或 `edges`): `source`, `target`, `relation`, `confidence`
- `hyperedges`（可选）: 多节点关系组

## 浏览器支持

- Chrome / Edge / Firefox / Safari（现代浏览器）
- 3D 模式需要 WebGL 支持

---

## <a name="english"></a>English

**Graphify Viz** is an interactive knowledge-graph visualization frontend supporting both **2D force-directed** and **3D sphere** layouts.

### Highlights

- **Dual-mode rendering**: switch between vis-network (2D) and Three.js ellipsoid (3D) on the fly
- **Adaptive tiers** (High / Medium / Low): automatic quality降级 based on graph size & device capability
- **Hierarchical views**: progressive, hub-only, and flat data modes
- **Rich interactions**: search, focus, neighbor highlight, context menu, community toggle
- **GSAP animations** for smooth entrances, camera flights, and UI transitions
- **Hyperedge hulls** for visual grouping of high-confidence relations

### Quick Start

```bash
npm install
npm run dev
npm run build
```

### 3D Mode

Set **layout** to `sphere3d` in the SettingsBar. See [`docs/3d.md`](docs/3d.md) for implementation details.

---

*Part of the graphify ecosystem.*
