/**
 * Registers all 4 built-in domain presets + an `auto` smart fallback preset.
 */

import { registerPreset } from "../core/registry.js";
import { orderAuditPreset } from "./order-audit.js";
import { fieldGuidePreset } from "./field-guide.js";
import { kbOptimizerPreset } from "./kb-optimizer.js";
import { orderTestPreset } from "./order-test.js";

export const autoPreset = {
  name: "auto",
  label: "自动识别（全场景通用）",
  description: "自动识别审单研判、基层回单引导、工单测试与知识库优化等常见栏目并匹配最优积木。",
  decorators: { citations: true, statusChips: true, delivery: true },
  splitCodeDelivery: true,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    ...orderAuditPreset.sections.slice(0, 5),
    ...fieldGuidePreset.sections.slice(1, 6),
    ...orderTestPreset.sections,
    ...kbOptimizerPreset.sections
  ]
};

export function registerBuiltinPresets() {
  registerPreset(orderAuditPreset.name, orderAuditPreset);
  registerPreset(fieldGuidePreset.name, fieldGuidePreset);
  registerPreset(kbOptimizerPreset.name, kbOptimizerPreset);
  registerPreset(orderTestPreset.name, orderTestPreset);
  registerPreset(autoPreset.name, autoPreset);
}

export {
  orderAuditPreset,
  fieldGuidePreset,
  kbOptimizerPreset,
  orderTestPreset
};
