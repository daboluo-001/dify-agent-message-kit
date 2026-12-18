#!/usr/bin/env node
/**
 * Zero-dependency build script for dify-agent-message-kit.
 * Produces:
 *   - dist/dify-msg-kit.css     (tokens.css + components.css)
 *   - dist/dify-msg-kit.esm.js  (single-file standalone ESM bundle)
 *   - dist/dify-msg-kit.umd.js  (browser-ready UMD bundle exposing window.DifyMsgKit)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
const version = pkg.version || "1.0.0";

fs.mkdirSync(distDir, { recursive: true });

/* ---- 1. Build CSS Bundle ---- */
const cssFiles = [
  "src/styles/tokens.css",
  "src/styles/components.css"
];
const cssBanner = `/*! dify-agent-message-kit v${version} | MIT License | Zero-dependency Dify Agent Message Styles */\n`;
const cssContent =
  cssBanner +
  cssFiles
    .map((rel) => {
      const full = path.join(rootDir, rel);
      return `/* === ${rel} === */\n` + fs.readFileSync(full, "utf8").trim();
    })
    .join("\n\n") +
  "\n";

fs.writeFileSync(path.join(distDir, "dify-msg-kit.css"), cssContent, "utf8");

/* ---- 2. Build Single-File ESM & UMD JS Bundles ---- */
const jsModulesInOrder = [
  "src/core/escape.js",
  "src/core/directives.js",
  "src/core/decorators.js",
  "src/core/emphasis.js",
  "src/core/markdown.js",
  "src/core/parser.js",
  "src/core/registry.js",
  "src/core/interactions.js",
  "src/blocks/callout.js",
  "src/blocks/citation-chips.js",
  "src/blocks/process-timeline.js",
  "src/blocks/dual-timeline.js",
  "src/blocks/verdict-banner.js",
  "src/blocks/metric-grid.js",
  "src/blocks/collapsible-report.js",
  "src/blocks/scenario-cards.js",
  "src/blocks/checklist-card.js",
  "src/blocks/draft-card.js",
  "src/blocks/sem-section.js",
  "src/blocks/index.js",
  "src/presets/order-audit.js",
  "src/presets/field-guide.js",
  "src/presets/kb-optimizer.js",
  "src/presets/order-test.js",
  "src/presets/index.js",
  "src/core/renderer.js",
  "src/adapters/vue3.js"
];

function stripModuleSyntax(source) {
  let code = source.replace(/\r\n/g, "\n");
  // Remove multiline or single-line relative import statements
  code = code.replace(/^\s*import\s+[\s\S]*?\s+from\s+["']\.[^"']+["'];?\s*$/gm, "");
  // Remove re-export blocks like `export { a, b };`
  code = code.replace(/^\s*export\s*\{[\s\S]*?\};?\s*$/gm, "");
  // Strip `export ` keyword before function / const / let / var / class
  code = code.replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, "");
  return code.trim();
}

const combinedBody = jsModulesInOrder
  .map((rel) => {
    const raw = fs.readFileSync(path.join(rootDir, rel), "utf8");
    return `  /* ---- ${rel} ---- */\n` + stripModuleSyntax(raw);
  })
  .join("\n\n");

const publicExports = [
  "VERSION",
  "renderMessage",
  "mountMessage",
  "bindInteractions",
  "registerPreset",
  "getPreset",
  "listPresets",
  "registerBlock",
  "getBlock",
  "listBlocks",
  "matchPresetSection",
  "renderMarkdown",
  "renderInlineMarkdown",
  "normalizePlainKvLines",
  "getKvLabelTone",
  "applyDecorators",
  "decorateCitations",
  "decorateStatusChips",
  "decorateDelivery",
  "renderFieldChips",
  "inferCodeDeliveryTitle",
  "parseDirectiveLine",
  "parseProcessSteps",
  "parseMessageSections",
  "cleanHeadingTitle",
  "normalizeGluedHeadings",
  "escapeHtml",
  "escapeAttr",
  "sanitizeUrl",
  "renderVerdictBannerBlock",
  "renderCollapsibleReportBlock",
  "renderMetricGridBlock",
  "extractJudgeVerdictCards",
  "renderScenarioCardsBlock",
  "renderChecklistCardBlock",
  "renderDraftCardBlock",
  "renderSemSectionBlock",
  "renderCalloutBlock",
  "renderProcessTimelineBlock",
  "renderCitationChipsBlock",
  "renderDualTimelineBlock",
  "orderAuditPreset",
  "fieldGuidePreset",
  "kbOptimizerPreset",
  "orderTestPreset",
  "autoPreset",
  "createDifyMessageView",
  "DifyMessageView",
  "DifyMessageKitPlugin"
];

const jsBanner = `/*! dify-agent-message-kit v${version} | MIT License | Streaming-safe Dify Agent Message Kit */\n`;

const initSnippet = `
const VERSION = ${JSON.stringify(version)};
registerBuiltinBlocks();
registerBuiltinPresets();
`;

// Write ESM bundle
const esmContent =
  jsBanner +
  combinedBody +
  "\n" +
  initSnippet +
  `\nexport {\n  ${publicExports.join(",\n  ")}\n};\n`;

fs.writeFileSync(path.join(distDir, "dify-msg-kit.esm.js"), esmContent, "utf8");

// Write UMD bundle
const umdContent =
  jsBanner +
  `(function (root, factory) {
  if (typeof define === "function" && define.amd) {
    define([], factory);
  } else if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.DifyMsgKit = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this, function () {
  "use strict";

${combinedBody}

${initSnippet}

  return {
    ${publicExports.join(",\n    ")}
  };
});
`;

fs.writeFileSync(path.join(distDir, "dify-msg-kit.umd.js"), umdContent, "utf8");

const cssKB = (Buffer.byteLength(cssContent, "utf8") / 1024).toFixed(1);
const esmKB = (Buffer.byteLength(esmContent, "utf8") / 1024).toFixed(1);
const umdKB = (Buffer.byteLength(umdContent, "utf8") / 1024).toFixed(1);

console.log(`Built dify-agent-message-kit v${version}:`);
console.log(`  - dist/dify-msg-kit.css     (${cssKB} KB)`);
console.log(`  - dist/dify-msg-kit.esm.js  (${esmKB} KB)`);
console.log(`  - dist/dify-msg-kit.umd.js  (${umdKB} KB)`);
