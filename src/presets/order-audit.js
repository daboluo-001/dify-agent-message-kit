/**
 * Preset 1: order-audit (稽查审单研判助理)
 */

export const orderAuditPreset = {
  name: "order-audit",
  label: "稽查审单研判助理",
  description: "面向工单审核与自动研判：结论摘要卡 + 默认折叠详报 + 退回话术卡 + 研判四宫格 + 折叠依据详情。",
  splitLabels: { left: "客观核验与完整报告", right: "审单结论、修改建议与研判" },
  decorators: { citations: true, statusChips: true, delivery: false },
  splitCodeDelivery: false,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:待补充的原因说明|待确认的工单字段|缺失原因说明)/,
      block: "callout",
      props: { tone: "question", splitColumn: "right" }
    },
    {
      match: /^(?:审核结论|审核结果|审单结论|初步审核结论|回单审核结论)/,
      block: "verdict-banner",
      props: { aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:缺失信息与闭环风险提示|缺失与闭环风险提示|缺失信息、材料与逻辑闭环风险提示|风险与缺失提示)/,
      block: "callout",
      props: { tone: "conflict", badge: "缺失与闭环风险提示", aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:合理修改建议|修改建议|补充修改建议|基于研判规则库的修改建议)/,
      block: "callout",
      props: { tone: "suggestion", badge: "合理修改建议", splitColumn: "right" }
    },
    {
      match: /^(?:完整审核报告|详细审核报告|审核详情|审核明细报告|审核报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成分析详情…", splitColumn: "left" }
    },
    {
      match: /^(?:退回建议话术|驳回建议话术|退回话术|退回整改话术|建议退回话术)/,
      block: "draft-card",
      props: {
        tone: "danger",
        badge: "退回话术",
        actions: ["fill-reject"],
        aiNotice: true,
        hint: "可直接一键复制或填入审单退回意见框；内容由 AI 生成，发送前请注意审核",
        splitColumn: "right"
      }
    },
    {
      match: /^(?:研判结论|工单研判结论|综合研判结论)/,
      block: "metric-grid",
      props: { cols: 4, showHeader: true, splitColumn: "right" }
    },
    {
      match: /^(?:研判与依据详情|研判详情|研判依据详情|依据与研判详情|完整研判报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成研判与依据详情…", splitColumn: "left" }
    },
    {
      match: /^(?:问题描述情况|规则触发情况)/,
      block: "verdict-banner",
      props: { splitColumn: "left" }
    },
    {
      match: /^(?:整改路径|整改建议|处置建议)/,
      block: "sem-section",
      props: { semanticKey: "remediation", splitColumn: "right" }
    },
    {
      match: /^(?:补充提醒|注意事项|操作提示|温馨提示)/,
      block: "callout",
      props: { tone: "tip", splitColumn: "right" }
    }
  ]
};
