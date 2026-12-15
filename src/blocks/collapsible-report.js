/**
 * Block #2: collapsible-report (可展开完整报告卡)
 * - Default collapsed (<details>), rotating chevron & auto-extracted dimension pills.
 * - Streaming-safe: when isStreaming && section.isLast, shows pulsing "正在生成分析详情…"
 *   live state, then smoothly settles into a collapsed drawer once stream finishes.
 */

import { escapeHtml, escapeAttr } from "../core/escape.js";
import { renderBodyWithInlineCallouts } from "./callout.js";
import { renderMarkdown, normalizePlainKvLines, stripHeadingBrackets } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";

function extractDimensionPills(bodyText, props) {
  if (Array.isArray(props.dimensions) && props.dimensions.length > 0) {
    return props.dimensions.slice(0, 5);
  }
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  const dims = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^```/.test(t)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !t) continue;

    // #### 维度标题 or 1. **维度标题**：...
    const h4 = /^#{4,6}\s+(.+)$/.exec(t);
    if (h4) {
      const clean = stripHeadingBrackets(h4[1])
        .replace(/^(?:\d+[.、．]|[一二三四五六七八九十]+[、.．])\s*/, "")
        .replace(/\*\*/g, "")
        .split(/[：:（(]/)[0]
        .trim();
      if (clean && clean.length <= 16 && !dims.includes(clean)) dims.push(clean);
      continue;
    }
    const boldNum = /^(?:\d+[.、．]|[-*•])\s+\*\*([^*\n：:]{2,14})\*\*/.exec(t);
    if (boldNum) {
      const clean = boldNum[1].trim();
      if (clean && !dims.includes(clean)) dims.push(clean);
    }
  }
  return dims;
}

export function renderCollapsibleReportBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = props.title || section.title || "完整分析报告";
  const body = String(section.body || "").trim();
  const isStreaming = Boolean(ctx && ctx.isStreaming);
  const isActivelyStreaming = isStreaming && Boolean(section.isLast);

  // Streaming active state: calm status bar + optional live preview
  if (isActivelyStreaming) {
    const streamingLabel = props.streamingLabel || "正在生成分析详情…";
    const previewHtml = body
      ? applyDecorators(renderMarkdown(normalizePlainKvLines(body), esc, { isStreaming: true }), ctx && ctx.decorators)
      : '<div class="dm-empty">正在逐项输出核查细节，完成后自动收纳为折叠详情…</div>';

    return (
      '<div class="dm-collapsible-report is-streaming" data-dm-block="collapsible-report" data-dm-streaming="true">' +
        '<div class="dm-report-streaming-bar">' +
          '<span class="dm-report-head-left">' +
            '<span class="dm-pulse-dot" aria-hidden="true"></span>' +
            '<span class="dm-report-title">' + esc(title) + "</span>" +
          "</span>" +
          '<span class="dm-report-streaming-status">' + esc(streamingLabel) + "</span>" +
        "</div>" +
        '<div class="dm-report-streaming-preview">' + previewHtml + "</div>" +
      "</div>"
    );
  }

  const defaultOpen =
    props.defaultOpen !== undefined
      ? Boolean(props.defaultOpen)
      : Boolean(ctx && ctx.options && ctx.options.defaultCollapseOpen);
  const openAttr = defaultOpen ? " open" : "";

  const dims = extractDimensionPills(body, props);
  const visibleDims = dims.slice(0, 4);
  const extraCount = dims.length > 4 ? dims.length - 4 : 0;

  const dimsHtml =
    visibleDims.length > 0
      ? '<span class="dm-report-dims">' +
        visibleDims.map((d) => '<span class="dm-report-dim-pill">' + esc(d) + "</span>").join("") +
        (extraCount > 0 ? '<span class="dm-report-dim-pill">+' + extraCount + "</span>" : "") +
        "</span>"
      : "";

  const bodyHtml = body
    ? renderBodyWithInlineCallouts(body, "report", ctx)
    : '<div class="dm-empty">（暂无详情内容）</div>';

  return (
    '<details class="dm-collapsible-report" data-dm-block="collapsible-report" data-dm-title="' + escapeAttr(title) + '"' + openAttr + ">" +
      '<summary class="dm-report-head">' +
        '<span class="dm-report-head-left">' +
          '<span class="dm-report-icon" aria-hidden="true">▤</span>' +
          '<span class="dm-report-title">' + esc(title) + "</span>" +
          dimsHtml +
        "</span>" +
        '<span class="dm-report-head-right">' +
          '<span class="dm-report-toggle-hint"><span class="dm-hint-closed">展开详情</span><span class="dm-hint-open">收起</span></span>' +
          '<span class="dm-report-chevron" aria-hidden="true">▾</span>' +
        "</span>" +
      "</summary>" +
      '<div class="dm-report-body">' + bodyHtml + "</div>" +
    "</details>"
  );
}
