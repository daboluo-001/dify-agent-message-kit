/**
 * Preset 3: kb-optimizer (知识库优化助理)
 * Compatible with workbench 8 semantic sections + KB code block delivery & deduplication.
 */

export const kbOptimizerPreset = {
  name: "kb-optimizer",
  label: "知识库优化助理",
  description: "兼容工作台 8 大语义栏目（整体结论/存在的问题/优化方案/规则解析/依据解读/待确认/补充提醒/更新后的内容）与知识库代码块折叠交付。",
  decorators: { citations: true, statusChips: true, delivery: true },
  splitCodeDelivery: true,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:更新后的内容|最终更新|最终结果|最终版本|交付结果|更新结果|变更摘要|变更汇总|生成结果|已完成更新)/,
      block: "sem-section",
      props: { semanticKey: "delivery", hideTitle: true }
    },
    {
      match: /^(?:发布前逻辑一致性评测|逻辑一致性评测|发布就绪评测|一致性评测)/,
      block: "sem-section",
      props: { semanticKey: "readiness", hideTitle: true }
    },
    {
      match: /^(?:优化方案|知识库优化方案|调整方案|修改方案|修订方案)/,
      block: "sem-section",
      props: { semanticKey: "plan", hideTitle: true }
    },
    {
      match: /^(?:修改建议|优化建议|参考建议|推荐方案|建议方案|改进建议|处理建议|建议)/,
      block: "sem-section",
      props: { semanticKey: "suggestion", hideTitle: true }
    },
    {
      match: /^(?:规则与口径解析|口径解析|规则解析|规则说明|背景梳理|规则背景与(?:触发)?现状梳理)/,
      block: "sem-section",
      props: { semanticKey: "rule_context", hideTitle: true }
    },
    {
      match: /^(?:依据解读|政策与制度依据|政策依据|制度依据|研判依据|依据说明|合规依据|政策引用)/,
      block: "sem-section",
      props: { semanticKey: "evidence", hideTitle: true }
    },
    {
      match: /^(?:需要您确认|待您确认|需要确认|请您确认|请您拍板|请回复确认|需确认事项|待确认|待拍板|提问|请确认|需要您定)/,
      block: "sem-section",
      props: { semanticKey: "question", hideTitle: true }
    },
    {
      match: /^(?:存在的问题|问题与不足|主要不足|主要问题|口径分歧|口径冲突|分歧与风险|冲突与风险|存在冲突|冲突事项|冲突点|口径不一致|不一致|风险提醒|影响提示|异常提醒|冲突|分歧|风险|不足)/,
      block: "sem-section",
      props: { semanticKey: "conflict", hideTitle: true }
    },
    {
      match: /^(?:补充提醒|格式提醒|格式提示|轻提示|提示|温馨提示|操作提示|下一步|回复方式|回复指引|注意事项)/,
      block: "sem-section",
      props: { semanticKey: "tip", hideTitle: true }
    },
    {
      match: /^(?:整体结论|总体结论|核心结论|测试结论|核查结论|结论|现状|陈述|概览|摘要|比对结果|保留说明|情况说明)/,
      block: "sem-section",
      props: { semanticKey: "statement", hideTitle: true }
    }
  ]
};
