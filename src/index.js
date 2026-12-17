/**
 * dify-agent-message-kit · Main ESM Entry Point
 * Zero-dependency streaming-safe Dify Agent message renderer.
 */

import { registerBuiltinBlocks } from "./blocks/index.js";
import { registerBuiltinPresets } from "./presets/index.js";

// Initialize built-in 10 atomic blocks & 4 domain presets (+ auto)
registerBuiltinBlocks();
registerBuiltinPresets();

export const VERSION = "1.1.0";

export { escapeHtml, escapeAttr, sanitizeUrl } from "./core/escape.js";
export { parseDirectiveLine } from "./core/directives.js";
export {
  applyDecorators,
  decorateCitations,
  decorateStatusChips,
  decorateDelivery,
  renderFieldChips,
  inferCodeDeliveryTitle
} from "./core/decorators.js";
export {
  renderMarkdown,
  renderInlineMarkdown,
  normalizePlainKvLines,
  getKvLabelTone
} from "./core/markdown.js";
export {
  parseProcessSteps,
  parseMessageSections,
  cleanHeadingTitle,
  normalizeGluedHeadings
} from "./core/parser.js";
export {
  registerBlock,
  getBlock,
  listBlocks,
  registerPreset,
  getPreset,
  listPresets,
  matchPresetSection
} from "./core/registry.js";
export { renderMessage, mountMessage } from "./core/renderer.js";
export { bindInteractions } from "./core/interactions.js";
export {
  renderVerdictBannerBlock,
  renderCollapsibleReportBlock,
  renderMetricGridBlock,
  extractJudgeVerdictCards,
  renderScenarioCardsBlock,
  renderChecklistCardBlock,
  renderDraftCardBlock,
  renderSemSectionBlock,
  renderCalloutBlock,
  renderProcessTimelineBlock,
  renderCitationChipsBlock,
  renderDualTimelineBlock
} from "./blocks/index.js";
export {
  orderAuditPreset,
  fieldGuidePreset,
  kbOptimizerPreset,
  orderTestPreset,
  autoPreset
} from "./presets/index.js";
export {
  createDifyMessageView,
  DifyMessageView,
  DifyMessageKitPlugin
} from "./adapters/vue3.js";
