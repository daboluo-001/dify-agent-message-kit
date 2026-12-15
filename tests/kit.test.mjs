import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  VERSION,
  renderMessage,
  bindInteractions,
  registerBlock,
  registerPreset,
  listBlocks,
  listPresets,
  extractJudgeVerdictCards,
  createDifyMessageView,
  DifyMessageKitPlugin
} from "../src/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/* ==========================================================================
   1. Registry & Built-in Blocks / Presets Sanity
   ========================================================================== */
test("registers all 10 built-in atomic blocks and 4 domain presets (+ auto)", () => {
  const blocks = listBlocks();
  const expectedBlocks = [
    "verdict-banner",
    "collapsible-report",
    "metric-grid",
    "scenario-cards",
    "checklist-card",
    "draft-card",
    "sem-section",
    "callout",
    "process-timeline",
    "citation-chips"
  ];
  for (const b of expectedBlocks) {
    assert.ok(blocks.includes(b), `Missing built-in block: ${b}`);
  }

  const presetNames = listPresets().map((p) => p.name);
  for (const p of ["order-audit", "field-guide", "kb-optimizer", "order-test", "auto"]) {
    assert.ok(presetNames.includes(p), `Missing built-in preset: ${p}`);
  }
  assert.match(VERSION, /^\d+\.\d+\.\d+/);
});

/* ==========================================================================
   2. All 10 Atomic Blocks Verification
   ========================================================================== */
test("Block #1 verdict-banner: 5 status tones + multi-colored content type capsules", () => {
  const samples = [
    { preset: "order-audit", md: "### 审核结论\n- 审核结论：**通过**\n- 审核内容类型：回单规范性、佐证完整\n- 结论摘要：符合要求。", tone: "pass", cls: "is-pass" },
    { preset: "order-audit", md: "### 审核结论\n- 审核结论：**驳回**\n- 审核内容类型：原因一致性、缺照片\n- 结论摘要：需退回补传。", tone: "reject", cls: "is-reject" },
    { preset: "field-guide", md: "### 问题描述情况\n- 规则触发结论：**已触发**第 1 条规则\n- 命中规则：规则1-倍率异常\n- 结论摘要：参数不符。", tone: "hit", cls: "is-hit" },
    { preset: "field-guide", md: "### 回单预检结果\n- 预检结果：**待补充**\n- 预检维度：缺失字段\n- 结论摘要：缺换表日期。", tone: "pending", cls: "is-pending" },
    { preset: "field-guide", md: "### 问题描述情况\n- 规则触发结论：**未触发**任何规则\n- 结论摘要：属于白名单剔除范围。", tone: "clear", cls: "is-clear" }
  ];

  for (const s of samples) {
    const html = renderMessage(s.md, { preset: s.preset });
    assert.ok(html.includes('data-dm-block="verdict-banner"'), "should render verdict-banner");
    assert.ok(html.includes(`data-dm-status="${s.tone}"`), `expected status ${s.tone}`);
    assert.ok(html.includes(`dm-verdict-banner ${s.cls}`), `expected class ${s.cls}`);
  }

  const tagHtml = renderMessage(samples[0].md, { preset: "auto" });
  assert.ok(tagHtml.includes("dm-verdict-tag"), "should render tag capsules");
  assert.ok(tagHtml.includes("回单规范性") && tagHtml.includes("佐证完整"));
});

test("Block #2 collapsible-report: default collapsed, open directive, and streaming placeholder", () => {
  const md = [
    "### 完整审核报告",
    "#### 1. 回单规范性",
    "- 核查结论：**一致**",
    "#### 2. 佐证材料",
    "- 涉及字段：铭牌照片、用户确认单"
  ].join("\n");

  // Completed -> collapsed <details> without `open`
  const doneHtml = renderMessage(md, { preset: "order-audit", isStreaming: false });
  assert.ok(doneHtml.includes('<details class="dm-collapsible-report"'));
  assert.ok(!/<details class="dm-collapsible-report"[^>]*\bopen\b/.test(doneHtml), "should be closed by default");
  assert.ok(doneHtml.includes("dm-report-dim-pill"), "should extract dimension pills");
  assert.ok(doneHtml.includes("回单规范性") && doneHtml.includes("佐证材料"));

  // Streaming & last section -> shows "正在生成分析详情…"
  const streamingHtml = renderMessage(md, { preset: "order-audit", isStreaming: true });
  assert.ok(streamingHtml.includes("dm-collapsible-report is-streaming"));
  assert.ok(streamingHtml.includes("正在生成分析详情…"));

  // Streaming but next section has started -> report settles into collapsed <details>
  const settledHtml = renderMessage(md + "\n\n### 退回建议话术\n请补充照片。", {
    preset: "order-audit",
    isStreaming: true
  });
  assert.ok(settledHtml.includes('<details class="dm-collapsible-report"'));
  assert.ok(!settledHtml.includes("dm-collapsible-report is-streaming"));

  // Explicit directive open="true"
  const openHtml = renderMessage('<!-- dm:collapse open="true" title="自定义详报标题" -->\n' + md, {
    preset: "order-audit"
  });
  assert.ok(/<details class="dm-collapsible-report"[^>]*\bopen>/.test(openHtml));
  assert.ok(openHtml.includes("自定义详报标题"));
});

test("Block #3 metric-grid: 4-card judge verdict grid & generic 3-column metrics", () => {
  const verdictMd = [
    "### 研判结论",
    "- 有无异常：有异常",
    "- 是否需要整改：需要整改",
    "- 问题分类：A_台账问题",
    "- 责任归属：供电公司"
  ].join("\n");

  const extracted = extractJudgeVerdictCards(verdictMd);
  assert.equal(extracted.cards.length, 4);
  assert.equal(extracted.cards[0].value, "有异常");
  assert.equal(extracted.cards[2].value, "A_台账问题");

  const html = renderMessage(verdictMd, { preset: "order-audit" });
  assert.ok(html.includes('data-dm-block="metric-grid"'));
  assert.ok(html.includes('data-cols="4"'));
  assert.ok(html.includes("tone-danger") && html.includes("tone-warning") && html.includes("tone-indigo") && html.includes("tone-blue"));

  const genericMd = [
    '<!-- dm:metrics cols="3" -->',
    "### 质量评估",
    "- 完整度评分：96 分",
    "- 响应时限：12 小时",
    "- 风险等级：低风险"
  ].join("\n");
  const genHtml = renderMessage(genericMd, { preset: "auto" });
  assert.ok(genHtml.includes('data-cols="3"'));
  assert.ok(genHtml.includes("96 分") && genHtml.includes("低风险"));
});

test("Block #4 scenario-cards: structured 3-row cards + select-scenario payload", () => {
  const md = [
    "### 历史相似场景参考",
    "#### 场景 1：换表未同步倍率",
    "- 关联规则：规则1-倍率核查、规则2-电量异常",
    "- 问题情况：电量连续两月翻倍。",
    "- 根因原因：装表归档未修正变比。",
    "- 处置措施：现场复核铭牌并修正台账。"
  ].join("\n");

  const html = renderMessage(md, { preset: "field-guide" });
  assert.ok(html.includes('data-dm-block="scenario-cards"'));
  assert.ok(html.includes("dm-scenario-rule-pill"));
  assert.ok(html.includes("问题情况") && html.includes("根因原因") && html.includes("处置措施"));
  assert.ok(html.includes('data-dm-action="select-scenario"'));
  assert.ok(html.includes("按此场景填写"));
});

test("Block #5 checklist-card: checkboxes, required badges, and progress summary", () => {
  const md = [
    "### 建议补充核实的信息",
    "- [x] 【必填】核对换表归档时间。",
    "- [ ] 【必填】拍摄铭牌清晰照片。",
    "- [ ] 【选填】核实近期负荷变化。"
  ].join("\n");

  const html = renderMessage(md, { preset: "field-guide" });
  assert.ok(html.includes('data-dm-block="checklist-card"'));
  assert.ok(html.includes("已核实 1/3"));
  assert.ok(html.includes("dm-checklist-tag is-required"));
  assert.ok(html.includes("dm-checklist-tag is-optional"));
  assert.ok(html.includes('data-dm-check-item="true"'));
});

test("Block #6 draft-card: copy button, placeholder highlight, and custom footer actions", () => {
  const md = [
    "### 一段话回单参考模板",
    "经核查，该户于 [请填写日期] 换表，实际倍率 【待补充】，已完成整改。"
  ].join("\n");

  const html = renderMessage(md, { preset: "field-guide" });
  assert.ok(html.includes('data-dm-block="draft-card"'));
  assert.ok(html.includes('data-dm-action="copy"'));
  assert.ok(html.includes('data-dm-action="fill-draft"'));
  assert.ok(html.includes('data-dm-action="precheck-draft"'));
  assert.ok(html.includes("dm-draft-placeholder"));
  assert.ok(html.includes("一键复制") && html.includes("填入回单框") && html.includes("提交预检"));
});

test("Block #7 sem-section & Block #8 callout: semantic tones, inline callouts, and GH callouts", () => {
  const md = [
    "### 整体结论",
    "当前口径总体清晰。",
    "- 冲突：第 2 条剔除口径与原规则不一致。",
    "- 建议：补充过渡期说明。",
    "> [!WARNING] 请在发布前复核历史样本。"
  ].join("\n");

  const html = renderMessage(md, { preset: "kb-optimizer" });
  assert.ok(html.includes('data-dm-block="sem-section"'));
  assert.ok(html.includes("dm-callout tone-conflict"));
  assert.ok(html.includes("dm-callout tone-suggestion"));
  assert.ok(html.includes("dm-callout tone-question"));
});

test("Block #9 process-timeline: live pulse dot + spinner vs completed green check collapsed", () => {
  const lead = "> **① 受理核验｜已读取工单字段。**\n> **② 规则比对｜已命中第 1 条规则。**";

  const liveHtml = renderMessage(lead, {
    preset: "order-audit",
    isStreaming: true,
    activeThought: "正在检索历史相似案例…"
  });
  assert.ok(liveHtml.includes("dm-process-timeline is-live"));
  assert.ok(liveHtml.includes("dm-process-dot is-live"));
  assert.ok(liveHtml.includes("dm-process-num is-spinner"));
  assert.ok(liveHtml.includes("正在检索历史相似案例…"));

  const doneHtml = renderMessage(lead + "\n\n### 审核结论\n- 审核结论：**通过**\n- 结论摘要：合规。", {
    preset: "order-audit",
    isStreaming: false
  });
  assert.ok(doneHtml.includes("dm-process-timeline is-done"));
  assert.ok(doneHtml.includes("dm-process-dot is-done"));
  assert.ok(doneHtml.includes("已完成 · 共 2 步"));
  assert.ok(!/<details class="dm-process-timeline is-done"[^>]*\bopen\b/.test(doneHtml), "completed timeline should be collapsed");
});

test("Block #10 citation-chips: policy doc chips, status pills, field chips, delivery summary", () => {
  const md = [
    "### 更新后的内容",
    "更新摘要：对齐《国网营销稽查监控管理规定》口径，核查状态 **通过**，异常校验 **已触发**，历史对比 **不一致**。",
    "- 参与字段：综合倍率、换表日期、退补电量"
  ].join("\n");

  const html = renderMessage(md, { preset: "kb-optimizer" });
  assert.ok(html.includes('<span class="dm-doc-cite">《国网营销稽查监控管理规定》</span>'));
  assert.ok(html.includes('<span class="dm-status-chip is-pass">通过</span>'));
  assert.ok(html.includes('<span class="dm-status-chip is-hit">已触发</span>'));
  assert.ok(html.includes('<span class="dm-status-chip is-reject">不一致</span>'));
  assert.ok(html.includes('<span class="dm-field-chip">综合倍率</span>'));
  assert.ok(html.includes("dm-delivery-summary"));
});

/* ==========================================================================
   3. Presets: order-audit, field-guide, kb-optimizer, order-test
   ========================================================================== */
test("Preset kb-optimizer deduplicates repeated closed KB code blocks and collapses long code", () => {
  const codeV1 = "```markdown\n## 上游筛选前提\n- 旧版本条件\n## 第 1 条规则：旧版\n- 参与字段：A\n- 当前执行条件：>10\n- 出处说明：v1\n- 补充1\n```";
  const codeV2 = "```markdown\n## 上游筛选前提\n- 最新版条件\n## 第 1 条规则：新版\n- 参与字段：A、B\n- 当前执行条件：>20\n- 出处说明：v2\n- 补充2\n```";
  const md = [
    "### 更新后的内容",
    "#### 《分析规则库》",
    codeV1,
    "",
    "### 更新后的内容",
    "更新摘要：保留最新修正版。",
    "#### 《分析规则库》",
    codeV2
  ].join("\n");

  const html = renderMessage(md, { preset: "kb-optimizer", isStreaming: false });
  assert.ok(!html.includes("旧版本条件"), "earlier duplicate closed KB fence should be deduplicated");
  assert.ok(html.includes("最新版条件"), "latest KB fence should be preserved");
  assert.ok(html.includes("dm-code-collapse"), "long KB code fence should collapse after streaming");
});

test("Preset order-test renders gate_hold, trigger banner, consistency pills, verdict grid, and case_handoff", () => {
  const md = [
    "### 暂未进入工单研判",
    "缺少关键核查字段。",
    "",
    "### 问题描述情况",
    "- 规则触发结论：**已触发**第 1 条规则",
    "- 第 2 条规则：**未触发**",
    "",
    "### 问题描述与原因说明一致性分析",
    "比对结论：**不一致**",
    "",
    "### 研判结论",
    "- 有无异常：有异常",
    "- 是否需要整改：需要整改",
    "- 问题分类：B_时间问题",
    "- 责任归属：第三方",
    "",
    "### 案例总结",
    "沉淀为时间偏差样本。"
  ].join("\n");

  const html = renderMessage(md, { preset: "order-test" });
  assert.ok(html.includes("sem-gate_hold"));
  assert.ok(html.includes("is-panel"));
  assert.ok(html.includes("dm-verdict-banner is-hit"));
  assert.ok(html.includes('<span class="dm-status-chip is-clear">未触发</span>'));
  assert.ok(html.includes('<span class="dm-status-chip is-reject">不一致</span>'));
  assert.ok(html.includes("dm-metric-grid"));
  assert.ok(html.includes("sem-case_handoff"));
});

/* ==========================================================================
   4. Streaming Tolerance & Truncated Markdown Resilience
   ========================================================================== */
test("Streaming-safe: tolerates unclosed code fences, half-written tables, dangling syntax without crashing", () => {
  const brokenSamples = [
    "### 审核结论\n- 审核结论：**驳",
    "### 完整审核报告\n```markdown\n## 未闭合代码块\n- 字段：A",
    "### 完整审核报告\n| 列1 | 列2 |\n| --- |",
    "### 完整审核报告\n| 列1 | 列2 |\n| --- | --- |\n| 半截单元格",
    "> **① 受理｜正在读取...\n>",
    "### 历史相似场景参考\n#### 场景 1：半截场景\n- 关联规则：规则1"
  ];

  for (const sample of brokenSamples) {
    const html = renderMessage(sample, { preset: "order-audit", isStreaming: true });
    assert.ok(typeof html === "string" && html.includes('class="dm-root"'));
  }

  const unclosedCode = renderMessage("```js\nconst a = 1;", { isStreaming: true });
  assert.ok(unclosedCode.includes("dm-pre-streaming"));
  assert.ok(unclosedCode.includes("const a = 1;"));
});

/* ==========================================================================
   5. Strict XSS Security Protection
   ========================================================================== */
test("Strict XSS defense: escapes script/img/svg tags, blocks javascript: links, sanitizes directive attrs", () => {
  const xssMd = [
    '<!-- dm:collapse open="true" title="<img src=x onerror=alert(1)>" -->',
    "### 审核结论 <script>alert('xss')</script>",
    "- 审核结论：**驳回**",
    "- 结论摘要：测试 <svg onload=alert(2)> 与 [恶意链接](javascript:alert(3)) 及 《<script>bad</script>》",
    "",
    "### 退回建议话术",
    '请勿执行 "><img src=x onerror=alert(4)> 和 [安全链接](https://example.com/doc)'
  ].join("\n");

  const html = renderMessage(xssMd, { preset: "order-audit" });
  assert.ok(!html.includes("<script>"), "raw <script> must never appear");
  assert.ok(!html.includes("<svg "), "raw <svg> must never appear");
  assert.ok(!html.includes("<img "), "raw <img> must never appear");
  assert.ok(!html.includes("javascript:alert"), "javascript: URL must be neutralized");
  assert.ok(html.includes("&lt;script&gt;"), "script tags should be HTML escaped");
  assert.ok(html.includes('href="https://example.com/doc"'), "safe https link should remain intact");
});

/* ==========================================================================
   6. Custom Preset & Custom Block Registration + Compact Theme
   ========================================================================== */
test("Supports registerBlock, registerPreset, and compact theme isolation", () => {
  registerBlock("custom-kpi", (sec, ctx) => {
    return `<div class="dm-custom-kpi">${ctx.escapeHtml(sec.title)}=${ctx.escapeHtml(sec.body)}</div>`;
  });
  registerPreset("my-custom-agent", {
    label: "测试自定义预设",
    sections: [{ match: /^核心KPI/, block: "custom-kpi" }]
  });

  const html = renderMessage("### 核心KPI\n99.8%", { preset: "my-custom-agent", compact: true });
  assert.ok(html.includes('class="dm-root dm-compact"'));
  assert.ok(html.includes('<div class="dm-custom-kpi">核心KPI=99.8%</div>'));
});

/* ==========================================================================
   7. Event Delegation (bindInteractions) & Vue 3 Adapter Verification
   ========================================================================== */
test("bindInteractions dispatches scenario selection and custom actions cleanly", () => {
  const listeners = new Map();
  const mockContainer = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
    contains() { return true; }
  };

  const events = [];
  const unbind = bindInteractions(mockContainer, {
    onAction(action, payload) { events.push({ action, payload }); }
  });

  const mockBtn = {
    getAttribute(attr) {
      if (attr === "data-dm-action") return "select-scenario";
      if (attr === "data-dm-payload") return JSON.stringify({ index: 1, title: "倍率错配" });
      return null;
    },
    closest(sel) {
      if (sel === "[data-dm-action]") return mockBtn;
      return null;
    }
  };

  listeners.get("click")({ target: mockBtn });
  assert.equal(events.length, 1);
  assert.equal(events[0].action, "select-scenario");
  assert.equal(events[0].payload.title, "倍率错配");

  unbind();
  assert.equal(listeners.size, 0);
});

test("Vue 3 adapter createDifyMessageView & plugin work without hard Vue dependency", () => {
  const mockH = (tag, props) => ({ tag, props });
  const Comp = createDifyMessageView(mockH);
  const instance = {
    content: "### 审核结论\n- 审核结论：**通过**\n- 结论摘要：OK",
    preset: "order-audit",
    isStreaming: false,
    activeThought: "",
    compact: false,
    defaultCollapseOpen: false,
    omitLeadingProcess: false,
    showStreamingCaret: true,
    className: ""
  };
  instance.renderedHtml = Comp.computed.renderedHtml.call(instance);
  const vnode = Comp.render.call(instance);
  assert.equal(vnode.tag, "div");
  assert.ok(vnode.props.innerHTML.includes("dm-verdict-banner is-pass"));

  let registeredName = "";
  DifyMessageKitPlugin.install({ component(name) { registeredName = name; } }, { h: mockH });
  assert.equal(registeredName, "DifyMessageView");
});

/* ==========================================================================
   8. Built Dist Artifacts Parity & Demo Gallery Script Syntax Check
   ========================================================================== */
test("Built dist ESM and UMD bundles load cleanly in Browser & CJS modes and match source rendering", async () => {
  const esmDist = await import("../dist/dify-msg-kit.esm.js");
  const umdSource = fs.readFileSync(path.resolve(__dirname, "../dist/dify-msg-kit.umd.js"), "utf8");

  // Browser <script> global mode (window.DifyMsgKit)
  const browserSandbox = {};
  browserSandbox.window = browserSandbox;
  browserSandbox.globalThis = browserSandbox;
  vm.runInNewContext(umdSource, browserSandbox);
  const browserKit = browserSandbox.DifyMsgKit;

  // CommonJS require() mode (module.exports)
  const cjsMod = { exports: {} };
  vm.runInNewContext(umdSource, { module: cjsMod, exports: cjsMod.exports });
  const cjsKit = cjsMod.exports;

  const md = "### 审核结论\n- 审核结论：**驳回**\n- 审核内容类型：佐证材料\n- 结论摘要：缺少铭牌照片。";
  const srcHtml = renderMessage(md, { preset: "order-audit" });
  const esmHtml = esmDist.renderMessage(md, { preset: "order-audit" });
  const browserHtml = browserKit.renderMessage(md, { preset: "order-audit" });
  const cjsHtml = cjsKit.renderMessage(md, { preset: "order-audit" });

  assert.equal(esmHtml, srcHtml);
  assert.equal(browserHtml, srcHtml);
  assert.equal(cjsHtml, srcHtml);
  assert.equal(browserKit.listBlocks().length >= 10, true);
  assert.equal(cjsKit.listPresets().length >= 5, true);
});

test("Visual gallery demo/index.html references dist assets and has valid inline JS syntax", () => {
  const demoHtml = fs.readFileSync(path.resolve(__dirname, "../demo/index.html"), "utf8");
  assert.ok(demoHtml.includes("../dist/dify-msg-kit.css"));
  assert.ok(demoHtml.includes("../dist/dify-msg-kit.umd.js"));

  const scriptMatches = Array.from(demoHtml.matchAll(/<script>([\s\S]*?)<\/script>/g));
  assert.ok(scriptMatches.length >= 1, "demo/index.html should contain inline gallery script");
  for (const m of scriptMatches) {
    // Parse inline JS with vm.Script to catch any syntax error early
    assert.doesNotThrow(() => new vm.Script(m[1]), "demo inline JS must parse with zero syntax errors");
  }
});
