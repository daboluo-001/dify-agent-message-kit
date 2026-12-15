/**
 * Preset 2: field-guide (基层回单引导助理)
 */

export const fieldGuidePreset = {
  name: "field-guide",
  label: "基层回单引导助理",
  description: "面向基层班组回单填写引导：触发摘要卡 + 待补充/核实勾选清单 + 历史相似场景卡 + 一段话回单交付卡 + 预检结论卡。",
  decorators: { citations: true, statusChips: true, delivery: false },
  splitCodeDelivery: false,
  collapseLongCode: false,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:问题描述情况|问题描述核查|规则触发情况|问题核查情况)/,
      block: "verdict-banner",
      props: {}
    },
    {
      match: /^(?:待补充的工单信息|待补充信息|缺失工单信息|缺失字段清单|待补全字段)/,
      block: "checklist-card",
      props: { progressLabel: "已补充", tone: "warning" }
    },
    {
      match: /^(?:历史相似场景参考|历史相似场景|相似场景参考|典型相似案例|相似历史案例)/,
      block: "scenario-cards",
      props: { actionLabel: "按此场景填写" }
    },
    {
      match: /^(?:建议补充核实的信息|建议核实信息|需核实事项|现场核实清单|建议核实清单)/,
      block: "checklist-card",
      props: { progressLabel: "已核实", tone: "brand" }
    },
    {
      match: /^(?:一段话回单参考模板|为您整理的一段话回单|回单参考模板|回单话术参考|整理后的回单内容)/,
      block: "draft-card",
      props: {
        tone: "brand",
        badge: "回单模板",
        actions: ["fill-draft", "precheck-draft"],
        hint: "可一键复制、直接填入回单框，或提交回单预检"
      }
    },
    {
      match: /^(?:回单预检结果|预检结果|回单预检结论|预检结论)/,
      block: "verdict-banner",
      props: {}
    },
    {
      match: /^(?:完整预检详情|预检明细报告|详细核验报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成预检详情…" }
    },
    {
      match: /^(?:补充提醒|填写提示|注意事项|温馨提示)/,
      block: "callout",
      props: { tone: "tip" }
    }
  ]
};
