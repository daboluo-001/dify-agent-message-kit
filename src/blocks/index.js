/**
 * Registers all 10 built-in atomic message blocks into the registry.
 */

import { registerBlock } from "../core/registry.js";
import { renderVerdictBannerBlock } from "./verdict-banner.js";
import { renderCollapsibleReportBlock } from "./collapsible-report.js";
import { renderMetricGridBlock, extractJudgeVerdictCards, renderMetricGridHtml } from "./metric-grid.js";
import { renderScenarioCardsBlock } from "./scenario-cards.js";
import { renderChecklistCardBlock } from "./checklist-card.js";
import { renderDraftCardBlock } from "./draft-card.js";
import { renderSemSectionBlock } from "./sem-section.js";
import { renderCalloutBlock, renderBodyWithInlineCallouts } from "./callout.js";
import { renderProcessTimelineBlock } from "./process-timeline.js";
import { renderCitationChipsBlock } from "./citation-chips.js";
import { renderDualTimelineBlock } from "./dual-timeline.js";

export function registerBuiltinBlocks() {
  registerBlock("verdict-banner", renderVerdictBannerBlock);
  registerBlock("collapsible-report", renderCollapsibleReportBlock);
  registerBlock("metric-grid", renderMetricGridBlock);
  registerBlock("scenario-cards", renderScenarioCardsBlock);
  registerBlock("checklist-card", renderChecklistCardBlock);
  registerBlock("draft-card", renderDraftCardBlock);
  registerBlock("sem-section", renderSemSectionBlock);
  registerBlock("callout", renderCalloutBlock);
  registerBlock("process-timeline", renderProcessTimelineBlock);
  registerBlock("citation-chips", renderCitationChipsBlock);
  registerBlock("dual-timeline", renderDualTimelineBlock);
}

export {
  renderVerdictBannerBlock,
  renderCollapsibleReportBlock,
  renderMetricGridBlock,
  extractJudgeVerdictCards,
  renderMetricGridHtml,
  renderScenarioCardsBlock,
  renderChecklistCardBlock,
  renderDraftCardBlock,
  renderSemSectionBlock,
  renderCalloutBlock,
  renderBodyWithInlineCallouts,
  renderProcessTimelineBlock,
  renderCitationChipsBlock,
  renderDualTimelineBlock
};
