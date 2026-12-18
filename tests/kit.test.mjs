import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  VERSION,
  renderMessage,
  mountMessage,
  normalizeGluedHeadings,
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
test("registers all 11 built-in atomic blocks and 4 domain presets (+ auto)", () => {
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
    "citation-chips",
    "dual-timeline"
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

  // Regression: 是否通过：通过 must not be misclassified as reject even if summary mentions 退回/不符合
  const auditPassMd = [
    "### 审核结论",
    "- **是否通过**：**通过**",
    "- **审核内容类型**：格式合规、逻辑与现象一致",
    "- **审核摘要**：原因说明要素齐全，无须退回重写，不存在不符合规范情形。"
  ].join("\n");
  const auditPassHtml = renderMessage(auditPassMd, { preset: "order-audit" });
  assert.ok(auditPassHtml.includes('data-dm-status="pass"'), "是否通过：通过 must stay pass");
  assert.ok(!auditPassHtml.includes("是否通过："), "status line should be consumed, not leaked into meta");

  // Regression: 预检结论 建议修改后再提交 must classify as reject
  const precheckFailMd = [
    "### 回单预检结果",
    "- **预检结论**：**预检不通过（建议修改后再提交）**",
    "- **核查要点**：缺少业务流程号与生效复核状态。"
  ].join("\n");
  const precheckFailHtml = renderMessage(precheckFailMd, { preset: "field-guide" });
  assert.ok(precheckFailHtml.includes('data-dm-status="reject"'), "预检不通过/建议修改后再提交 must render reject");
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

  // Regression: inline （对应第N条规则） capsule extraction + 参考依据 4th row + 重点提醒与问题 / 已核实与待补条件
  const inlineSceneMd = [
    "### 历史相似场景参考",
    "- **场景1（对应第1、2条规则）：业务变更漏同步台账**",
    "  - 问题情况：系统档案参数仍保留旧值。",
    "  - 根因原因：前期受理变更未同步刷新。",
    "  - 处置措施：发起现行档案变更流程更正。",
    "  - 参考依据：档案管理与变更规范。",
    "",
    "### 已核实与待补条件",
    "- [x] 偏差原因：已说明",
    "- [ ] 【待补】业务流程号：请补充",
    "",
    "### 重点提醒与问题",
    "- 切勿填写后台修改历史记录等违规做法。"
  ].join("\n");
  const inlineHtml = renderMessage(inlineSceneMd, { preset: "field-guide" });
  assert.ok(inlineHtml.includes("对应第1") && inlineHtml.includes("dm-scenario-rule-pill"), "inline rule should become pill");
  assert.ok(inlineHtml.includes("业务变更漏同步台账"));
  assert.ok(inlineHtml.includes("row-basis") && inlineHtml.includes("档案管理与变更规范"), "参考依据 row must render");
  assert.ok(inlineHtml.includes('data-dm-block="checklist-card"'), "已核实与待补条件 should render checklist");
  assert.ok(inlineHtml.includes('data-dm-block="callout"') && inlineHtml.includes("重点提醒与问题"), "重点提醒与问题 should render callout");

  // Scenario-first conversational flow: custom actionLabel + 场景方向引导 + 核实信息梳理与确认说明
  const guidedMd = [
    "### 历史相似场景参考",
    "- **场景1（对应第1条规则）：场景甲**",
    "  - 问题情况：现象甲",
    "  - 根因原因：根因甲",
    "  - 处置措施：措施甲",
    "",
    "### 场景方向引导",
    "顺着场景1方向把现场与系统情况直接告诉我即可。",
    "",
    "### 核实信息梳理与确认说明",
    "已掌握事实与处置措施梳理如下，请确认无误后再为您拼出完整原因说明。"
  ].join("\n");
  const guidedHtml = renderMessage(guidedMd, {
    preset: "field-guide",
    editableChecklist: false,
    scenarioActionLabel: "选择此场景"
  });
  assert.ok(guidedHtml.includes("选择此场景"));
  assert.ok(guidedHtml.includes("场景方向引导"));
  assert.ok(guidedHtml.includes("核实确认说明"));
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

test("Block #6 draft-card: copy-only cause explanation without precheck, top-right AI pill only & strips inline AI lines", () => {
  const md = [
    "### 为您生成的原因说明",
    "1、异常概况：户号 [请填写户号] 异常。",
    "2、原因分析：系统数据与核查一致，原因清晰连贯。",
    "3、后续处置措施和结果：已更正生效。",
    "4、差错影响周期：2026-01-01至2026-01-10。",
    "⚠ AI 内容审核提醒：以上内容由 AI 生成，请核对。",
    "",
    "### 工单异常情况简明说明",
    "综合明细数据质量（可正常生成问题描述）与业务反馈判断：本稽查工单存在异常，且存在线下办理未走系统流程的体外循环情形。"
  ].join("\n");

  const html = renderMessage(md, { preset: "field-guide" });
  assert.ok(html.includes('data-dm-block="draft-card"'));
  assert.ok(html.includes('data-dm-action="copy"'));
  assert.ok(!html.includes('data-dm-action="precheck-draft"'), "field-guide final cause explanation must not expose precheck button");
  assert.ok(html.includes("dm-draft-placeholder"));
  assert.ok(html.includes("一键复制"));
  assert.ok(html.includes('data-dm-ai-notice="true"'));
  assert.ok(html.includes("dm-ai-notice-pill"), "should keep top-right AI notice pill");
  assert.ok(!html.includes("dm-ai-audit-banner"), "full-width yellow AI audit banner must be removed");
  assert.ok(!html.includes("⚠ AI 内容审核提醒"), "accidental inline AI disclaimer must be stripped from copyable draft body");
  assert.ok(html.includes("工单异常简明说明"));
  assert.ok(html.includes("体外循环"));

  // Explicit directive still supports custom footer actions when needed
  const customMd = [
    '<!-- dm:draft actions="fill-draft,precheck-draft" -->',
    "### 自定义草稿",
    "测试内容 【待补充】。"
  ].join("\n");
  const customHtml = renderMessage(customMd, { preset: "auto" });
  assert.ok(customHtml.includes('data-dm-action="fill-draft"'));
  assert.ok(customHtml.includes('data-dm-action="precheck-draft"'));
});

test("Block #11 dual-timeline: center vertical date spine with blank unmatched sides, continuous key-date dashed lines, bold key notices", () => {
  const md = [
    "### 异常与核实时间线对照",
    "#### 系统视角时间线",
    "- **2025-11-04**｜状态变更：设备拆回入库〔来源：系统数据〕",
    "- **2025-11-04 ~ 2026-05-05**｜【区间】持续滞留待用状态：系统台账在该区间仅呈单一待用状态〔来源：系统数据〕",
    "- **2026-05-05**｜稽查检出异常：工单明细检出超期〔来源：系统数据〕",
    "",
    "#### 用户核实时间线",
    "- **2025-11-04**｜现场拆回：表龄到期现场拆回入库〔来源：人工核实〕",
    "- **2025-11-04 ~ 2026-05-05**｜【区间】系统模块受阻：期间权限关闭导致流程无法办理〔来源：人工核实〕",
    "- **2026-05-06**｜报废流程办结：已完成报废归档闭环〔来源：系统核查〕",
    "",
    "- **时间线概括**：系统仅见单一待用区间，用户核实还原了权限受限及最终归档全过程。",
    "- **时间线逻辑审核**：各节点先后自洽、无时间倒挂，拆回至归档共183天，差错影响周期拟锁定为2025-11-04至2026-05-06，请核对起止日期。",
    "- **佐证材料补充建议**：可参考留存流程做废归档记录截图及权限受限的相关说明材料；以上材料均为可选补充项，并非必须提供，无法获取时不影响生成原因说明。",
    "请您核对上述双视角时间线，确认无误后点击下方确认按钮生成原因说明。"
  ].join("\n");

  const html = renderMessage(md, { preset: "field-guide" });
  assert.ok(html.includes('data-dm-block="dual-timeline"'));
  assert.ok(html.includes('data-dm-swimlane="true"'), "should render horizontal swimlane chart");
  assert.ok(html.includes('data-dm-ruler="true"'), "should render real-date ruler");
  assert.ok(html.includes("dm-swim-vlines-layer"), "should draw continuous vertical dashed lines across lanes");
  assert.ok(html.includes('data-dm-vline-date="2025-11-04"'));
  assert.ok(html.includes('data-dm-vline-date="2026-05-05"'));
  assert.ok(html.includes('data-dm-vline-date="2026-05-06"'));
  assert.ok(!html.includes("2026-02-03"), "must NOT fabricate synthetic midpoint dates");
  assert.ok(html.includes('data-dm-date-aligned="true"'), "should render centered vertical date comparison");
  assert.ok(html.includes("纵向日期轴"));
  assert.ok(html.includes('data-dm-date-row="2025-11-04"'));
  assert.ok(html.includes('data-dm-date-row="2026-05-05"'));
  assert.ok(html.includes('data-dm-date-row="2026-05-06"'));
  // Unmatched sides MUST stay strictly blank without noisy placeholder text
  assert.ok(html.includes('<div class="dm-dt-lane-cell is-verified is-blank" data-dm-empty-side="verified" aria-hidden="true"></div>'), "2026-05-05 right side must stay blank");
  assert.ok(html.includes('<div class="dm-dt-lane-cell is-system is-blank" data-dm-empty-side="system" aria-hidden="true"></div>'), "2026-05-06 left side must stay blank");
  assert.ok(!html.includes("该日期无额外核实记录"), "blank side must not render filler placeholder text");
  assert.ok(html.includes("dm-swim-bar is-system"));
  assert.ok(html.includes('data-dm-track="anomaly"'));
  assert.ok(html.includes('data-dm-track="verified"'));
  assert.ok(html.includes('data-dm-alert="logic-review"'));
  assert.ok(html.includes("dm-dt-alert is-calm"), "negated phrase '无时间倒挂' must stay calm");
  assert.ok(html.includes('data-dm-alert="material-advice"'));
  assert.ok(html.includes("dm-dt-alert is-material-calm"));
  assert.ok(html.includes("可选补充 · 非必须"));
  // Key content in special reminders must be bolded
  assert.ok(html.includes('<strong class="dm-key-em">共183天</strong>'));
  assert.ok(html.includes('<strong class="dm-key-em">2025-11-04至2026-05-06</strong>'));
  assert.ok(html.includes('<strong class="dm-key-em">流程做废归档记录截图</strong>'));
  assert.ok(html.includes('<strong class="dm-key-em">可选补充项</strong>'));
  assert.ok(html.includes('<strong class="dm-key-em">并非必须提供</strong>'));
  assert.ok(!html.includes("请您核对上述双视角时间线"), "trailing closing prompt must not leak into material card");
  assert.ok(html.includes("dm-ai-notice-pill"), "should keep top-right AI review badge");
  assert.ok(!html.includes("dm-ai-audit-banner"), "must NOT render full-width yellow AI banner");
  assert.ok(html.includes('data-dm-action="confirm-timeline"'));
  assert.ok(html.includes('data-dm-action="supplement-timeline"'));
  assert.ok(html.includes("dm-dt-source tone-l1"));
  assert.ok(html.includes("dm-dt-source tone-l2"));
  assert.ok(html.includes("dm-dt-source tone-l3"));

  // Order audit risk callout & top-right AI pill + key content bolding
  const auditRiskMd = [
    "### 审核结论",
    "- **是否通过**：**通过**",
    "- **审核内容类型**：格式合规、含非必须材料提示",
    "- **审核摘要**：四大章节要素齐备，历史原单客观不可得，准予通过。",
    "",
    "### 缺失信息与闭环风险提示",
    "- **客观不可得材料（非必须项）**：早期单号系统升级已丢失，请重点核对2026-05-06流程归档记录截图。"
  ].join("\n");
  const auditRiskHtml = renderMessage(auditRiskMd, { preset: "order-audit" });
  assert.ok(auditRiskHtml.includes("缺失与闭环风险提示"));
  assert.ok(auditRiskHtml.includes('<strong class="dm-key-em">2026-05-06</strong>'));
  assert.ok(auditRiskHtml.includes("dm-ai-notice-pill"));
  assert.ok(!auditRiskHtml.includes("dm-ai-audit-banner"));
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

/* ==========================================================================
   9. Editable Checklist Inputs, Horizontal Scenario Matrix & Split Layout
   ========================================================================== */
test("Editable checklist renders per-item feedback inputs and submit/fill action buttons", () => {
  const md = [
    "### 建议补充核实的信息",
    "1. 【必填】**偏差产生原因**：核实业务变更环节。",
    "2. 【必填】**合规流程编号**：提供变更流程号与生效状态。"
  ].join("\n");

  const html = renderMessage(md, { preset: "field-guide" });
  assert.ok(html.includes("dm-checklist-card tone-brand is-editable"));
  assert.ok(html.includes('data-dm-check-input="true"'));
  assert.ok(html.includes('data-dm-check-title="偏差产生原因"'));
  assert.ok(html.includes('data-dm-action="submit-checklist-feedback"'));
  assert.ok(html.includes('data-dm-action="fill-checklist-feedback"'));
  assert.ok(html.includes("提交补充信息并核实"));

  const readOnlyHtml = renderMessage(md, { preset: "field-guide", editableChecklist: false });
  assert.ok(!readOnlyHtml.includes('data-dm-check-input="true"'));
});

test("Scenario cards >= 2 render side-by-side grid + horizontal comparison matrix switcher", () => {
  const md = [
    "### 历史相似场景参考",
    "- **场景1（对应第1条规则）：场景甲**",
    "  - 问题情况：现象甲",
    "  - 根因原因：根因甲",
    "  - 处置措施：措施甲",
    "- **场景2（对应第1条规则）：场景乙**",
    "  - 问题情况：现象乙",
    "  - 根因原因：根因乙",
    "  - 处置措施：措施乙"
  ].join("\n");

  const html = renderMessage(md, { preset: "field-guide" });
  assert.ok(html.includes("dm-scenario-grid"));
  assert.ok(html.includes('data-dm-action="switch-scenario-view"'));
  assert.ok(html.includes("dm-scenario-matrix"));
  assert.ok(html.includes("横向对比矩阵"));
  assert.ok(html.includes('data-dm-scenario-view="cards"'));

  const matrixDefault = renderMessage(md, { preset: "field-guide", scenarioView: "matrix" });
  assert.ok(matrixDefault.includes('data-dm-scenario-view="matrix"'));
});

test("Split comparison layout groups left/right semantic columns and falls back cleanly for single-side messages", () => {
  const fullReplyMd = [
    "### 问题描述情况",
    "- **规则触发结论**：**已触发稽查规则**（命中第1条规则）",
    "",
    "### 历史相似场景参考",
    "- **场景1（对应第1条规则）：台账漏改**",
    "  - 问题情况：参数未更新",
    "  - 根因原因：漏操作",
    "  - 处置措施：变更更正",
    "",
    "### 建议补充核实的信息",
    "1. 【必填】**流程编号**：补充流程号",
    "",
    "### 一段话回单参考模板",
    "经核实，用户 【请填写户号】 已完成更正。"
  ].join("\n");

  const splitHtml = renderMessage(fullReplyMd, { preset: "field-guide", layout: "split" });
  assert.ok(splitHtml.includes('data-dm-layout="split"'));
  assert.ok(splitHtml.includes("dm-split-col-left"));
  assert.ok(splitHtml.includes("dm-split-col-right"));
  assert.ok(splitHtml.includes("工单核验与事实基准"));
  assert.ok(splitHtml.includes("场景甄别、信息补充与完整回单"));

  // Implicit backend scenario match -> one-sentence conclusion question + info supplement guide
  const implicitMd = [
    "### 问题描述情况",
    "- **规则触发结论**：**已触发稽查规则**（命中第1条规则）",
    "",
    "### 场景甄别确认",
    "这笔工单的实际情况更像下面哪一种？",
    "- **情形1**：前期变更未同步参数",
    "",
    "### 信息补充说明",
    "请补充系统核查信息与现场原因说明。"
  ].join("\n");
  const implicitHtml = renderMessage(implicitMd, { preset: "field-guide", layout: "split" });
  assert.ok(implicitHtml.includes("场景甄别确认"));
  assert.ok(implicitHtml.includes("信息补充说明"));
  assert.ok(implicitHtml.includes('data-dm-layout="split"'));

  const legacyInfoHtml = renderMessage("### 信息补充引导\n请补充核查情况。", { preset: "field-guide" });
  assert.ok(legacyInfoHtml.includes("信息补充说明"));

  // Single-side message falls back gracefully to normal stack without empty half-screen
  const singleSideMd = "### 问题描述情况\n- **规则触发结论**：**未触发稽查规则**";
  const fallbackHtml = renderMessage(singleSideMd, { preset: "field-guide", layout: "split" });
  assert.ok(!fallbackHtml.includes('data-dm-layout="split"'));
});

/* ==========================================================================
   v1.1.0 review fixes
   ========================================================================== */
test("mountMessage passes onConfirmTimeline / onSupplementTimeline through to interactions", () => {
  const listeners = new Map();
  const container = {
    innerHTML: "",
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
    contains() { return true; }
  };
  const confirmed = [];
  const supplemented = [];
  const unbind = mountMessage(container, "### 研判结论\n- 正常", {
    onConfirmTimeline(p) { confirmed.push(p); },
    onSupplementTimeline(p) { supplemented.push(p); }
  });
  assert.equal(typeof unbind, "function");
  const mkBtn = (action) => {
    const btn = {
      classList: { add() {}, remove() {}, contains() { return false; } },
      getAttribute(attr) {
        if (attr === "data-dm-action") return action;
        if (attr === "data-dm-payload") return JSON.stringify({ title: "t" });
        return null;
      },
      closest(sel) { return sel === "[data-dm-action]" ? btn : null; }
    };
    return btn;
  };
  listeners.get("click")({ target: mkBtn("confirm-timeline") });
  listeners.get("click")({ target: mkBtn("supplement-timeline") });
  assert.equal(confirmed.length, 1);
  assert.equal(confirmed[0].action, "confirm-timeline");
  assert.equal(supplemented.length, 1);
  assert.equal(supplemented[0].action, "supplement-timeline");
  unbind();
});

test("normalizeGluedHeadings splits newly added field-guide / order-audit headings", () => {
  const heads = [
    "异常与核实时间线对照",
    "为您生成的原因说明",
    "工单异常情况简明说明",
    "缺失信息与闭环风险提示",
    "合理修改建议",
    "已核实与待补条件",
    "重点提醒与问题"
  ];
  for (const h of heads) {
    const out = normalizeGluedHeadings("上一段结束。### " + h + "\n内容");
    assert.ok(out.includes("上一段结束。\n\n### " + h), "should split glued heading: " + h);
  }
});

test("dual-timeline stacks overlapping error / correct validity / fix spans without collision and renders semantic legend", () => {
  const md = [
    "### 异常与核实时间线对照",
    "#### 系统视角时间线",
    "- **2025-09-04 ~ 2026-09-03**｜【错误区间】系统错录有效期限：过户系统缺陷致合同到期日被错置为 2026-09-03〔来源：系统数据〕",
    "- **2026-09-03**｜稽查筛选检出异常：按错录到期日检出合同超期〔来源：系统数据〕",
    "",
    "#### 用户核实时间线",
    "- **2024-05-28**｜原户立户生效：原临电户立户，应有到期日为 2027-05-27〔来源：系统核查〕",
    "- **2024-05-28 ~ 2027-05-27**｜【正确区间】实际正确有效期限：过户后本应延续至 2027-05-27，并未真正超期〔来源：系统核查〕",
    "- **2026-09-03 ~ 2026-09-20**｜【修正区间】到期日错误核实与更正：发现错录后发起修正处理〔来源：人工核实〕",
    "- **2026-09-20**｜更正办结闭环：已完成到期日更正，还原为 2027-05-27〔来源：系统核查〕",
    "",
    "- **时间线概括**：系统视角仅见错录有效期（2025-09-04至2026-09-03）并检出异常；用户核实还原实际正确有效期应至2027-05-27，并于2026-09-20完成错误修正。",
    "- **时间线逻辑审核**：各节点逻辑清晰，**差错影响周期为2026-09-03至2026-09-20（共17天）**，请重点核对 **更正办结日期2026-09-20** 与 **正确到期日2027-05-27**。",
    "- **佐证材料补充建议**：可参考留存 **过户流程办结截图** 及 **更正后合同信息页面截图**；以上材料均为 **可选补充项，并非必须提供**。"
  ].join("\n");

  const html = renderMessage(md, { preset: "field-guide" });
  // Semantic legend & 3 distinct bar semantics
  assert.ok(html.includes('data-dm-swim-legend="true"'), "should render semantic legend for error/correct/fix");
  assert.ok(html.includes("错误有效期 / 错录区间"));
  assert.ok(html.includes("正确有效期 / 应有周期"));
  assert.ok(html.includes("错误修正 / 整改闭环"));
  assert.ok(html.includes('data-dm-semantic="error"') && html.includes("is-sem-error"));
  assert.ok(html.includes('data-dm-semantic="correct"') && html.includes("is-sem-correct"));
  assert.ok(html.includes('data-dm-semantic="fix"') && html.includes("is-sem-fix"));
  // Overlapping ranges in verified lane MUST stack onto separate tracks (track 0 and track 1)
  assert.ok(html.includes('data-dm-bar-tracks="2"'), "verified lane must stack overlapping 正确区间 + 修正区间 into 2 tracks");
  assert.ok(html.includes('data-dm-bar-track="0"') && html.includes('data-dm-bar-track="1"'));
  assert.ok(html.includes("dm-swim-canvas is-verified is-multi-track"));
  // All 5 real dates get vertical dashed lines (no synthetic midpoint)
  for (const d of ["2024-05-28", "2025-09-04", "2026-09-03", "2026-09-20", "2027-05-27"]) {
    assert.ok(html.includes(`data-dm-vline-date="${d}"`), `missing vertical dashed line for ${d}`);
  }
  // Bottom centered vertical axis pills match semantic labels
  assert.ok(html.includes('<span class="dm-dt-span-pill is-error">错误有效期</span>'));
  assert.ok(html.includes('<span class="dm-dt-span-pill is-correct">正确有效期</span>'));
  assert.ok(html.includes('<span class="dm-dt-span-pill is-fix">错误修正</span>'));
  // Ensure no bar overflows 98%
  const barRe = /class="dm-swim-bar[^"]*"\s+style="left:([\d.]+)%;width:([\d.]+)%/g;
  let m;
  let barCount = 0;
  while ((m = barRe.exec(html)) !== null) {
    barCount++;
    assert.ok(Number(m[1]) + Number(m[2]) <= 98.01, `bar overflow: left=${m[1]} width=${m[2]}`);
  }
  assert.equal(barCount, 3, "should render 3 semantic range bars (error, correct, fix)");
});

test("dual-timeline lane bars never overflow the track (left + width <= 98%)", () => {
  const md = [
    "### 异常与核实时间线对照",
    "#### 系统视角时间线",
    "- **2025-01-01**｜起点：开始〔来源：系统数据〕",
    "- **2026-04-15 ~ 2026-05-03**｜【区间】末尾短区间：靠近右端〔来源：系统数据〕",
    "",
    "#### 用户核实时间线",
    "- **2025-01-02**｜核实：开始〔来源：人工核实〕",
    "- **2026-04-28 ~ 2026-05-03**｜【区间】末尾区间：靠近右端〔来源：人工核实〕"
  ].join("\n");
  const html = renderMessage(md, { preset: "field-guide" });
  const re = /class="dm-swim-bar[^"]*" style="left:([\d.]+)%;width:([\d.]+)%"/g;
  let m;
  let count = 0;
  while ((m = re.exec(html))) {
    count++;
    const sum = Number(m[1]) + Number(m[2]);
    assert.ok(sum <= 98.0001, "bar overflows track: left " + m[1] + " width " + m[2]);
    assert.ok(Number(m[2]) > 0);
  }
  assert.ok(count >= 1, "expected at least one range bar");
});
