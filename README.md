# dify-agent-message-kit

<p align="center">
  <strong>面向 Dify AI 智能体流式输出的零依赖消息渲染引擎与业务样式积木库</strong>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-1.0.0-0b7a69?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" />
  <img alt="Dependencies" src="https://img.shields.io/badge/dependencies-0-059669?style=flat-square" />
  <img alt="Streaming Safe" src="https://img.shields.io/badge/SSE-Streaming--Safe-0284c7?style=flat-square" />
  <img alt="Browser" src="https://img.shields.io/badge/browser-Chrome%2075%2B-4f46e5?style=flat-square" />
  <img alt="Frameworks" src="https://img.shields.io/badge/UI-Vanilla%20%7C%20Vue%203%20%7C%20React-334155?style=flat-square" />
</p>

> 让 Dify 智能体继续输出模型最擅长、人类可读的标准 Markdown，前端自动升级为**结构化结论横幅、可折叠详报、研判指标网格、相似场景回填卡、可勾选核实清单与一键交付话术卡**——零依赖、流式防闪烁、严格 XSS 防护、样式全隔离，一套代码无缝嵌入原生 HTML、Vue 3、React 或任意企业低代码工作台。

📚 **快速导航**：[为什么需要它](#为什么需要-dify-agent-message-kit) · [10 大原子积木](#10-大原子样式积木一览) · [5 大实战案例速览](#实战案例速览) · [本地画廊体验](#零构建可视化画廊体验) · [快速开始](#快速开始) · [完整案例介绍](./docs/案例介绍.md) · [使用手册](./docs/使用手册.md)

---

## 为什么需要 `dify-agent-message-kit`？

在企业级 Dify Agent 落地中，直接用通用 Markdown 渲染器（如 `marked` / `markdown-it`）承接复杂业务智能体输出，通常会遇到五个典型痛点：

| 传统 Markdown 渲染痛点 | `dify-agent-message-kit` 的工程解法 |
| :--- | :--- |
| **重点淹没在长文里**：审核结论、驳回原因、规则命中状态全部混在纯文本段落中，一眼看不出「过还是不过」。 | 通过 **语义标题约定 + 状态色系** 自动识别并渲染为高辨识度 `verdict-banner` 状态横幅与 `metric-grid` 指标网格。 |
| **详细推理与长代码块刷屏**：长审核报告、知识库整篇文档撑爆聊天视口，用户来回滚动查找操作入口。 | `process-timeline` 与 `collapsible-report` 在流结束后自动折叠收口；知识库长代码块支持自动折叠与同名重复块去重。 |
| **流式 SSE 吐字闪烁与崩坏**：半截代码块、残缺表格、未闭合加粗容易导致页面跳动或渲染异常。 | 内置 **Streaming-Safe** 容错管道：未闭合围栏与残缺表格安全渲染，详报在流式期间稳定显示「正在生成分析详情…」，流毕优雅收敛。 |
| **只能“看”不能“用”**：基层人员需要手动框选复制话术、逐项核对清单、抄写历史场景到业务表单。 | 提供 `bindInteractions()` 一行代码事件委托：内置**一键复制反馈、清单实时勾选进度条、相似场景一键回填、草稿填入/预检按钮回调**。 |
| **强迫 LLM 输出 JSON 极易脆弱崩溃**：为了画卡片改让模型吐 JSON，结果流式期间无法预览、一旦多一个引号整条消息报废。 | **约定优于配置 + 轻量指令微调**：LLM 只需输出标准 Markdown（必要时加一行 `<!-- dm:... -->` 注释），降级可读且 100% 兼容流式吐字。 |

---

## 核心特性

- **零依赖开箱即用**：无任何运行时或构建期第三方依赖，原生 ESM + 预构建单文件 UMD/ESM/CSS 产物（`dist/`），静态页面双击即可运行。
- **10 大原子样式积木**：覆盖结论横幅、可折叠详报、自适应指标网格、相似场景卡片组、交互勾选清单、话术交付卡、语义分割栏、内联高亮提示盒、思考过程时间轴、制度与状态行内装饰器。
- **4 套实战业务预设 + `auto` 智能模式**：开箱内置 `order-audit`（审单研判）、`field-guide`（基层回单引导）、`kb-optimizer`（知识库优化治理）、`order-test`（工单测试验证），同时支持 `registerPreset()` / `registerBlock()` 几行代码定制任意行业智能体。
- **显式指令微调**：支持在任意段落上方写入 HTML 注释指令（如 `<!-- dm:collapse open="false" title="风险明细" -->`），不破坏 Markdown 通用可读性即可精确控制卡片形态。
- **样式完全隔离 & 紧凑主题**：全部样式与 CSS 变量严格限定在 `.dm-root` 作用域下，零宿主页面污染；内置 `.dm-compact` 紧凑模式适配窄侧栏，兼容 **Chrome 75+**。
- **严格 XSS 防护**：所有文本与属性全量转义，白名单渲染结构标签，`javascript:` / `data:` / `vbscript:` 链接自动降级中和。
- **跨框架适配 + TypeScript 类型**：原生 HTML / Vue 3（零硬依赖工厂 `createDifyMessageView(h)` + SFC `DifyMessageView.vue`）/ React 均可无缝接入，附带完整 `types/index.d.ts`。

---

## 渲染架构与流水线

```mermaid
flowchart LR
  A["Dify SSE Markdown 流 / 静态文本"] --> B["预处理与段落切分\n(黏连标题修复 / 前置过程提取)"]
  B --> C{"匹配引擎\n显式指令 <!-- dm: --> 优先\n其次 Preset 标题正则"}
  C --> D["10 大原子积木渲染器\n+ 流式防闪烁保护"]
  D --> E["行内装饰器\n《制度》胶囊 / 状态徽章 / 字段芯片"]
  E --> F["严格 XSS 隔离输出\n<div class='dm-root'>"]
  F --> G["bindInteractions() 事件委托\ncopy / checklist / scenario / custom"]
```

---

## 10 大原子样式积木一览

| # | 积木标识 (`block`) | 视觉形态与定位 | 轻量指令别名 | 核心交互能力 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `verdict-banner` | 5 态结论摘要横幅（绿通过 / 红驳回 / 蓝已触发 / 琥珀待补 / 灰未触发）+ 多色维度胶囊 | `<!-- dm:verdict -->` | 状态高亮聚焦 |
| 2 | `collapsible-report` | 可展开完整报告卡：默认收起 + 自动提取维度小标签；流式期间展示「正在生成分析详情…」 | `<!-- dm:collapse -->` | 展开/收起触发 `toggle` |
| 3 | `metric-grid` | 自适应 2/3/4 列结论网格：内置四宫格语义自动配色，支持任意键值指标卡 | `<!-- dm:metrics -->` | 关键结论一屏扫读 |
| 4 | `scenario-cards` | 历史相似场景卡片组：标题 + 关联规则胶囊 + 问题/根因/措施三行结构 | `<!-- dm:scenarios -->` | 「按此场景填写」触发 `select-scenario` |
| 5 | `checklist-card` | 交互勾选清单卡：支持 `- [ ]` / `- [x]`、`【必填】`/`【选填】`/`【缺失】` 标签与动态进度条 | `<!-- dm:checklist -->` | 勾选划除并实时回调 `checklist-change` |
| 6 | `draft-card` | 模板/话术交付卡：高亮 `[待填占位符]`，右上角一键复制反馈，底部可扩展业务动作按钮 | `<!-- dm:draft -->` | `copy`、`fill-draft`、`precheck-draft`、`fill-reject` |
| 7 | `sem-section` | 通用语义分割栏目：图标 + 彩色徽章 + 渐变分隔线 + 正文（支持高亮面板变体） | `<!-- dm:section -->` | 承载多维业务分析与折叠代码交付 |
| 8 | `callout` | 内联高亮提示盒：红冲突 / 琥珀待确认 / 蓝建议 / 靛蓝提醒，兼容 `> [!WARNING]` | `<!-- dm:callout -->` | 风险与人工拍板项突出提示 |
| 9 | `process-timeline` | 思考与工具执行时间轴：流式脉冲点 + 旋转活跃步 → 完成后自动折叠为绿色对勾摘要 | `<!-- dm:process -->` | 折叠展开复盘推理链路 |
| 10 | `citation-chips` | 行内装饰器与引用交付块：`《制度文件名》` 青绿胶囊、状态徽章、字段名芯片、更新摘要条 | `<!-- dm:citations -->` | 自动作用于正文，强化可信依据 |

---

## 实战案例速览

项目脱胎于企业级电力营销稽查多智能体工作台实践，内置 **5 个完整可交互的真实感实战案例**，并支持通过 `registerPreset()` 迅速迁移到**金融合规审查、IT/运维工单排障、客服质检、政务审批**等任意 Dify Agent 场景：

| 案例 | 使用预设 (`preset`) | 组合积木 | 核心业务价值与交互闭环 |
| :--- | :--- | :--- | :--- |
| **① 审单助理 · 驳回场景** | `order-audit` | `process-timeline` + `verdict-banner`(红) + `collapsible-report` + `draft-card`(退回话术) | 一眼锁定驳回原因，详报折叠降噪，一键复制或「填入退回意见」直连审批框 |
| **② 审单助理 · 复审通过与自动研判** | `order-audit` | `process-timeline` + `verdict-banner`(绿) + `collapsible-report` + `metric-grid`(四宫格) + `collapsible-report` | 审核结论与四维研判（异常/整改/分类/责任）结构化并列，依据详情按需展开 |
| **③ 基层引导 · 命中规则与相似场景回填** | `field-guide` | `process-timeline` + `verdict-banner`(蓝) + `scenario-cards` + `checklist-card` + `draft-card`(回单模板) | 点击相似场景自动回填表单、现场勾选核实清单追踪进度、一键生成并提交预检 |
| **④ 基层引导 · 回单预检缺字段阻断** | `field-guide` | `verdict-banner`(琥珀) + `checklist-card`(缺失项) + `callout`(补充提醒) | 在提交前阻断低质量回单，逐项勾选补全缺失时间、倍率与佐证附件 |
| **⑤ 知识库治理 · 优化方案与文档交付** | `kb-optimizer` | `process-timeline` + 多语义 `sem-section` + `callout` + `citation-chips` + 折叠代码块交付 | 诊断规则口径冲突与制度依据，同名知识库长代码块自动去重并折叠呈现 |
| **⑥ 跨行业扩展案例（如电商/运维/合规）** | 自定义 Preset / `auto` | 自由组合 10 大积木 + `<!-- dm:... -->` | 20 行配置即可将任意 Dify Agent 对话升级为交互式业务操作台 |

> 👉 查看每个案例的完整输入、Dify Markdown 提示词样例、渲染拆解与事件回填代码，请阅读 **[《案例介绍与实战演练》](./docs/案例介绍.md)**。

---

## 零构建可视化画廊体验

无需安装依赖、无需启动任何后端服务，克隆后直接用浏览器双击打开：

```text
demo/index.html
```

画廊内置三大交互体验视图（支持顶部一键切换 **标准主题 / 紧凑主题 `.dm-compact`**）：
1. **样式积木图鉴**：全 10 大积木多态实时渲染，支持分类筛选、切换查看原始 Dify Markdown，以及**一键复制对应积木的 Dify 提示词输出规范**。
2. **智能体实战案例**：内置全部 5 个完整业务对话气泡，点击按钮实时触发 Toast 反馈与事件 payload 监控，并可一键将任意案例导入演练区。
3. **实时演练与流式模拟**：左侧实时编辑 Markdown，右侧一键**模拟 Dify SSE 逐字吐字**（支持调整推流速度与开关思考阶段），直观检验流式防闪烁、过程时间轴收敛与报告自动折叠效果。

---

## 快速开始

### 1. 浏览器直引（原生 HTML / 传统项目 / 低代码平台）

直接引入预构建的 CSS 与 UMD 文件（全局暴露 `window.DifyMsgKit`）：

```html
<link rel="stylesheet" href="./dist/dify-msg-kit.css" />
<div id="msg-box"></div>

<script src="./dist/dify-msg-kit.umd.js"></script>
<script>
  const box = document.getElementById("msg-box");
  DifyMsgKit.mountMessage(box, markdownFromDify, {
    preset: "order-audit",
    isStreaming: false,
    onAction(action, payload) {
      console.log("业务交互触发:", action, payload);
    }
  });
</script>
```

### 2. ESM 接入与 Dify SSE 流式推流最佳实践

在高频 SSE 推流场景中，推荐**外层聊天列表只调用一次 `bindInteractions`**（事件委托自动兼容子节点更新），每个流式 chunk 到来仅更新当前气泡的 `innerHTML`：

```js
import { renderMessage, bindInteractions } from "dify-agent-message-kit";
import "dify-agent-message-kit/styles";

const chatListEl = document.querySelector("#chat-list");

// 1. 外层容器仅绑定一次事件委托
const unbind = bindInteractions(chatListEl, {
  onSelectScenario(payload) {
    // 将历史相似场景的根因与处置措施回填业务表单
    fillForm({ cause: payload.rootCause, measure: payload.measure });
  },
  onChecklistChange(payload) {
    console.log(`核实进度：${payload.checkedCount}/${payload.totalCount}`);
  },
  onAction(action, payload) {
    if (action === "fill-draft") setReplyTextarea(payload.text);
    if (action === "precheck-draft") triggerPrecheck(payload.text);
    if (action === "fill-reject") setRejectReason(payload.text);
  }
});

// 2. Dify SSE 推流回调：逐块安全渲染
function onDifySseChunk(bubbleEl, accumulatedMarkdown, { isStreaming, activeThought }) {
  bubbleEl.innerHTML = renderMessage(accumulatedMarkdown, {
    preset: "field-guide",
    isStreaming,
    activeThought,
    compact: false
  });
}
```

### 3. Vue 3 接入

```vue
<script setup>
import { h } from "vue";
import { createDifyMessageView } from "dify-agent-message-kit/vue3";
import "dify-agent-message-kit/styles";

const DifyMessageView = createDifyMessageView(h);

function handleAction({ action, payload }) {
  console.log("[DifyMsgKit]", action, payload);
}
</script>

<template>
  <DifyMessageView
    :content="msg.content"
    preset="order-audit"
    :is-streaming="msg.streaming"
    :active-thought="msg.thought"
    :compact="isNarrowDrawer"
    @action="handleAction"
  />
</template>
```

> 在 Vite Vue 3 项目中也可直接引入单文件组件 `src/adapters/DifyMessageView.vue`，或通过 `app.use(DifyMessageKitPlugin, { h })` 全局注册。

### 4. React 接入

```tsx
import { useEffect, useMemo, useRef } from "react";
import { renderMessage, bindInteractions } from "dify-agent-message-kit";
import "dify-agent-message-kit/styles";

export function DifyBubble({ markdown, preset = "field-guide", isStreaming = false, activeThought = "", onAction }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const html = useMemo(
    () => renderMessage(markdown, { preset, isStreaming, activeThought }),
    [markdown, preset, isStreaming, activeThought]
  );

  useEffect(() => {
    if (!hostRef.current) return;
    return bindInteractions(hostRef.current, { onAction });
  }, [onAction]);

  return <div ref={hostRef} dangerouslySetInnerHTML={{ __html: html }} />;
}
```

---

## 扩展自定义 Preset、积木与主题换肤

### 注册自定义行业 Preset

```js
import { registerPreset, renderMessage } from "dify-agent-message-kit";

registerPreset("ops-incident", {
  label: "运维故障排查助理",
  decorators: { citations: true, statusChips: true },
  sections: [
    { match: /^故障定级结论/, block: "verdict-banner" },
    { match: /^核心影响面/, block: "metric-grid", props: { cols: 3 } },
    { match: /^日志与链路排查详情/, block: "collapsible-report", props: { defaultOpen: false } },
    { match: /^应急止血检查清单/, block: "checklist-card", props: { progressLabel: "已执行", tone: "warning" } },
    { match: /^通告与复盘话术/, block: "draft-card", props: { badge: "故障通告", actions: ["copy"] } }
  ]
});

const html = renderMessage(markdown, { preset: "ops-incident" });
```

### CSS 变量局部换肤

所有 Design Token 均定义在 `src/styles/tokens.css` 的 `.dm-root` 下，局部覆写即可切换品牌色：

```css
.my-chat-panel .dm-root {
  --dm-color-brand: #1d4ed8;
  --dm-color-brand-hover: #1e40af;
  --dm-color-brand-soft: #eff6ff;
  --dm-color-brand-border: #bfdbfe;
  --dm-radius-lg: 10px;
}
```

---

## 目录结构与构建产物

```text
dify-agent-message-kit/
├── dist/                         # 预构建零依赖产物（开箱支撑 demo/ 与直引）
│   ├── dify-msg-kit.css          # 完整样式产物（tokens + 10 大积木，约 53 KB）
│   ├── dify-msg-kit.esm.js       # 单文件 ESM 产物（约 158 KB）
│   └── dify-msg-kit.umd.js       # 浏览器直引 / CJS 产物（约 158 KB，window.DifyMsgKit）
├── demo/
│   └── index.html                # 可直接浏览器双击打开的交互式可视化画廊
├── docs/
│   ├── 案例介绍.md                # 5 大内置实战案例 + 跨行业扩展深度指南
│   └── 使用手册.md                # 完整 API、Dify 提示词契约速查与集成指南
├── src/
│   ├── index.js                  # ESM 主入口
│   ├── styles/                   # tokens.css（CSS 变量与紧凑主题）& components.css
│   ├── core/                     # escape / directives / decorators / markdown / parser / registry / renderer / interactions
│   ├── blocks/                   # 10 大原子样式积木实现
│   ├── presets/                  # 4 套内置业务场景预设 + auto
│   └── adapters/                 # vue3.js（零硬依赖适配）& DifyMessageView.vue（SFC）
├── types/
│   └── index.d.ts                # 完整 TypeScript 类型声明
├── scripts/
│   └── build.mjs                 # 零依赖 Node 构建脚本
├── tests/
│   └── kit.test.mjs              # 自动化单元测试（node --test，19 项覆盖）
├── CONTRIBUTING.md               # 开源贡献指南
├── LICENSE                       # MIT 开源许可证
└── package.json
```

---

## 开发、构建与测试

项目使用原生 Node.js（`>= 18`）构建与测试，无需安装任何 `node_modules`：

```bash
npm run build   # 重新生成 dist/dify-msg-kit.{css,esm.js,umd.js}
npm test        # 运行 node --test tests/kit.test.mjs（19 项单元测试）
npm run verify  # 构建 + 全量测试一体化校验
```

测试覆盖范围包括：10 大积木全态渲染、4 套预设 + `auto`、知识库同名代码块去重与折叠、SSE 流式截断容错、严格 XSS 注入防御、自定义 `registerBlock`/`registerPreset`、事件委托、Vue 3 适配层、以及源码与 ESM/UMD/CJS 产物输出 100% 一致性校验。

---

## 兼容性与安全说明

- **浏览器兼容**：Chrome 75+、Edge 79+、Firefox 75+、Safari 13+（CSS 刻意规避 `:has()`、`aspect-ratio`、`inset` 简写，满足政企内网低版本浏览器要求）。
- **XSS 安全**：默认禁用原始 HTML 注入；所有文本节点与 `data-*` 属性均经严格转义；Markdown 链接仅放行 `http:` / `https:` / `mailto:` / `#` 与相对安全路径，自动拦截 `javascript:` / `data:` / `vbscript:`。
- **样式零侵入**：所有规则以 `.dm-root` 为前缀，不会影响宿主页面字体、按钮、表格或滚动条样式。

---

## 文档索引

- 📖 **[案例介绍与实战演练（docs/案例介绍.md）](./docs/案例介绍.md)**：5 大内置真实业务案例全拆解 + 跨行业扩展范例 + Dify SSE 联调流程。
- 🛠️ **[完整使用手册（docs/使用手册.md）](./docs/使用手册.md)**：全部 API 参数、事件 payload 规范、10 大积木 Dify 系统提示词模板速查、主题定制指南。
- 🤝 **[贡献指南（CONTRIBUTING.md）](./CONTRIBUTING.md)**：本地开发、样式隔离原则、新增积木/预设清单与提交规范。

---

## 路线图（Roadmap）

- [ ] 提供暗黑主题（`.dm-dark`）Design Token 预设
- [ ] 内置更多通用行业预设（如 `customer-support` 智能客服、`ops-incident` 运维巡检、`code-review` 代码审查）
- [ ] 提供轻量 React 官方封装适配器（`dify-agent-message-kit/react`）与 Dify Chatflow SSE 解析辅助工具
- [ ] 支持将交互清单状态与折叠状态按消息 ID 持久化

---

## 开源协议

本项目基于 **[MIT License](./LICENSE)** 开源，可自由用于商业与非商业项目，欢迎 Star、Issue 与 Pull Request！
