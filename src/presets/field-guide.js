/**
 * Preset 2: field-guide (基层回单引导助理)
 */

export const fieldGuidePreset = {
  name: "field-guide",
  label: "基层回单引导助理",
  description: "面向基层班组回单填写引导：触发摘要卡 + 后台隐式匹配后的一句定结论场景甄别确认 + 精准分层信息补充说明 + 核实确认说明 + 一段话回单交付卡 + 预检结论卡。",
  splitLabels: { left: "工单核验与事实基准", right: "场景甄别、信息补充与完整回单" },
  decorators: { citations: true, statusChips: true, delivery: false },
  splitCodeDelivery: false,
  collapseLongCode: false,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:问题描述情况|问题描述核查|规则触发情况|问题核查情况)/,
      block: "verdict-banner",
      props: {
        aiNotice: "以上问题描述由 AI 辅助整理，仅帮助了解当前异常情况，请注意审核核对客观字段与时长",
        splitColumn: "left"
      }
    },
    {
      match: /^(?:异常与核实时间线对照|系统与核实时间线对照|时间线对照|异常与核实时间线|双轨时间线对照|核实时间线对照)/,
      block: "dual-timeline",
      props: { splitColumn: "right" }
    },
    {
      match: /^(?:时间线逻辑审核|时间线逻辑核对|时间线审核提醒|时间线核对提示|逻辑与佐证校验提示|核实风险提醒)/,
      block: "callout",
      props: { tone: "tip", badge: "时间线核对提示", aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:佐证材料补充建议|佐证材料参考|材料补充建议|建议补充佐证材料)/,
      block: "callout",
      props: { tone: "info", badge: "佐证材料参考（可选非必须）", splitColumn: "right" }
    },
    {
      match: /^(?:为您生成的原因说明|生成的原因说明|原因说明草稿|通用原因说明|为您整理的一段话回单|整理后的回单内容)/,
      block: "draft-card",
      props: {
        tone: "brand",
        badge: "原因说明",
        actions: [],
        aiNotice: "以上原因说明由 AI 辅助生成，复制粘贴前请务必核对关键对象标识、单号、起止时间与差错影响周期",
        hint: "已按四大章节整理完成，点击右上角一键复制粘贴即可",
        splitColumn: "right"
      }
    },
    {
      match: /^(?:工单异常情况简明说明|工单有无异常简明说明|异常情况简明说明|工单异常简明判断)/,
      block: "callout",
      props: { tone: "info", badge: "工单异常简明说明", aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:场景甄别确认|一句定结论确认|场景判断确认|当前工单场景确认)/,
      block: "callout",
      props: { tone: "brand", badge: "场景甄别确认", splitColumn: "right" }
    },
    {
      match: /^(?:信息补充说明|信息补充引导|补充信息引导|进一步信息补充)/,
      block: "callout",
      props: { tone: "brand", badge: "信息补充说明", splitColumn: "right" }
    },
    {
      match: /^(?:场景方向引导|场景补充引导|围绕所选场景补充|请顺着以下方向补充)/,
      block: "callout",
      props: { tone: "brand", badge: "场景方向引导", splitColumn: "right" }
    },
    {
      match: /^(?:核实信息梳理与确认说明|核实情况确认|核实说明与追问|反馈核对与确认说明)/,
      block: "callout",
      props: { tone: "info", badge: "核实确认说明", splitColumn: "right" }
    },
    {
      match: /^(?:已核实与待补条件|待补充的核实条件|条件核对清单|必填条件清单)/,
      block: "checklist-card",
      props: { progressLabel: "已满足", tone: "warning", editable: true, splitColumn: "right" }
    },
    {
      match: /^(?:重点提醒与问题|风险与问题提醒|重要提醒与问题|问题与提醒|核对提醒与问题)/,
      block: "callout",
      props: { tone: "warning", badge: "重点提醒与问题", aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:待补充的工单信息|待补充信息|缺失工单信息|缺失字段清单|待补全字段)/,
      block: "checklist-card",
      props: { progressLabel: "已补充", tone: "warning", editable: true, splitColumn: "right" }
    },
    {
      match: /^(?:历史相似场景参考|历史相似场景|相似场景参考|典型相似案例|相似历史案例)/,
      block: "scenario-cards",
      props: { actionLabel: "按此场景填写", splitColumn: "left" }
    },
    {
      match: /^(?:建议补充核实的信息|建议核实信息|需核实事项|现场核实清单|建议核实清单)/,
      block: "checklist-card",
      props: { progressLabel: "已核实", tone: "brand", editable: true, splitColumn: "right" }
    },
    {
      match: /^(?:一段话回单参考模板|回单参考模板|回单话术参考)/,
      block: "draft-card",
      props: {
        tone: "brand",
        badge: "回单模板",
        actions: [],
        aiNotice: true,
        hint: "可直接一键复制粘贴；内容由 AI 生成，提交前请注意审核核对",
        splitColumn: "right"
      }
    },
    {
      match: /^(?:回单预检结果|预检结果|回单预检结论|预检结论)/,
      block: "verdict-banner",
      props: { aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:完整预检详情|预检明细报告|详细核验报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成预检详情…", splitColumn: "left" }
    },
    {
      match: /^(?:补充提醒|填写提示|注意事项|温馨提示)/,
      block: "callout",
      props: { tone: "tip", splitColumn: "right" }
    }
  ]
};
