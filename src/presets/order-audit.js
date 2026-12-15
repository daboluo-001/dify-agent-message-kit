/**
 * Preset 1: order-audit (稽查审单研判助理)
 */

export const orderAuditPreset = {
  name: "order-audit",
  label: "稽查审单研判助理",
  description: "面向工单审核与自动研判：结论摘要卡 + 默认折叠详报 + 退回话术卡 + 研判四宫格 + 折叠依据详情。",
  decorators: { citations: true, statusChips: true, delivery: false },
  splitCodeDelivery: false,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:审核结论|审核结果|审单结论|初步审核结论|回单审核结论)/,
      block: "verdict-banner",
      props: {}
    },
    {
      match: /^(?:完整审核报告|详细审核报告|审核详情|审核明细报告|审核报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成分析详情…" }
    },
    {
      match: /^(?:退回建议话术|驳回建议话术|退回话术|退回整改话术|建议退回话术)/,
      block: "draft-card",
      props: {
        tone: "danger",
        badge: "退回话术",
        actions: ["fill-reject"],
        hint: "可直接一键复制或填入审单退回意见框"
      }
    },
    {
      match: /^(?:研判结论|工单研判结论|综合研判结论)/,
      block: "metric-grid",
      props: { cols: 4, showHeader: true }
    },
    {
      match: /^(?:研判与依据详情|研判详情|研判依据详情|依据与研判详情|完整研判报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成研判与依据详情…" }
    },
    {
      match: /^(?:问题描述情况|规则触发情况)/,
      block: "verdict-banner",
      props: {}
    },
    {
      match: /^(?:整改路径|整改建议|处置建议)/,
      block: "sem-section",
      props: { semanticKey: "remediation" }
    },
    {
      match: /^(?:补充提醒|注意事项|操作提示|温馨提示)/,
      block: "callout",
      props: { tone: "tip" }
    }
  ]
};
