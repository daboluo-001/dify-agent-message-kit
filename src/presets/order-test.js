/**
 * Preset 4: order-test (工单测试助理)
 * Compatible with all workbench order-test structured cards & verdict grid.
 */

export const orderTestPreset = {
  name: "order-test",
  label: "工单测试助理",
  description: "兼容工作台全套工单测试卡片（暂未进入研判/问题描述触发横幅/一致性分析/研判四宫格/依据解读/整改路径/案例总结）。",
  splitLabels: { left: "规则触发与现状梳理", right: "一致性分析、研判结论与整改" },
  decorators: { citations: true, statusChips: true, delivery: false },
  splitCodeDelivery: false,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:暂未进入工单研判|暂停工单研判|未进入工单研判|暂不进入研判)/,
      block: "sem-section",
      props: { semanticKey: "gate_hold", hideTitle: true, splitColumn: "left" }
    },
    {
      match: /^(?:待确认的工单字段|工单字段确认|待核对字段|字段识别确认)/,
      block: "sem-section",
      props: { semanticKey: "question", badge: "待确认的工单字段", hideTitle: true, splitColumn: "left" }
    },
    {
      match: /^(?:问题描述与原因说明一致性(?:分析|比对|报告)?|原因说明一致性(?:分析|比对|报告)?|问题描述一致性(?:分析|比对))/,
      block: "sem-section",
      props: { semanticKey: "cause_consistency", hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:问题描述情况|问题描述结论|问题描述(?:核查)?|规则触发情况|触发核验结论)/,
      block: "sem-section",
      props: { semanticKey: "problem_desc", withTriggerBanner: true, hideTitle: true, splitColumn: "left" }
    },
    {
      match: /^(?:规则背景与(?:触发)?现状梳理|规则与现状梳理|触发规则现状梳理|现状梳理|规则与口径解析|规则说明)/,
      block: "sem-section",
      props: { semanticKey: "rule_context", hideTitle: true, splitColumn: "left" }
    },
    {
      match: /^(?:研判结论|工单研判结论|综合研判结论)/,
      block: "sem-section",
      props: { semanticKey: "judge_result", withVerdictGrid: true, cols: 4, hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:依据解读|政策与制度依据|政策依据|制度依据|分类与整改依据|研判依据|依据说明)/,
      block: "sem-section",
      props: { semanticKey: "evidence", hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:整改路径|整改建议与路径|整改措施与路径|整改方案|整改措施|处置路径)/,
      block: "sem-section",
      props: { semanticKey: "remediation", hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:案例总结|测试案例总结|待优化案例总结)/,
      block: "sem-section",
      props: { semanticKey: "case_handoff", hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:补充提醒|格式提醒|温馨提示|操作提示|注意事项)/,
      block: "sem-section",
      props: { semanticKey: "tip", hideTitle: true, splitColumn: "right" }
    }
  ]
};
