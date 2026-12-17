/**
 * Block #9: process-timeline (思考与工具执行过程折叠卡片)
 * Live streaming: pulsing teal dot + active spinner step + open drawer.
 * Completed: green check circle + summary count + gracefully collapsed drawer.
 */

import { escapeHtml } from "../core/escape.js";
import { renderInlineMarkdown } from "../core/markdown.js";
import { parseProcessSteps } from "../core/parser.js";

export function renderProcessTimelineBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const rawSteps = Array.isArray(props.steps) ? props.steps : parseProcessSteps(section.body || "");
  const proseParagraphs = Array.isArray(props.proseParagraphs)
    ? props.proseParagraphs.map((p) => String(p || "").trim()).filter(Boolean)
    : [];
  const activeThought = String(
    props.activeThought !== undefined ? props.activeThought : (ctx && ctx.activeThought) || ""
  ).trim();

  if (rawSteps.length === 0 && proseParagraphs.length === 0 && !activeThought) return "";

  const isStreaming = props.isStreaming !== undefined ? Boolean(props.isStreaming) : Boolean(ctx && ctx.isStreaming);
  const hasResult = props.hasResult !== undefined ? Boolean(props.hasResult) : Boolean(ctx && ctx.hasFormalResult);
  const hasError = Boolean(props.hasError);
  const isLive = Boolean(props.live !== undefined ? props.live : isStreaming && (!hasResult || activeThought));

  const title = props.title || section.title || "思考与处理过程";
  const statusText =
    props.statusLabel ||
    (isLive
      ? "进行中" + (rawSteps.length > 0 ? " · 第 " + rawSteps.length + " 步" : "")
      : hasError
        ? "执行异常"
        : "已完成 · 共 " + (rawSteps.length || proseParagraphs.length) + " 步");

  // Open while streaming/live; collapse cleanly once finished unless defaultOpen is explicitly true
  const shouldOpen = props.defaultOpen !== undefined ? Boolean(props.defaultOpen) : isLive;
  const openAttr = shouldOpen ? " open" : "";
  const panelCls = "dm-process-timeline" + (isLive ? " is-live" : hasError ? " is-error" : " is-done");

  let bodyInnerHtml = "";
  if (proseParagraphs.length > 0 && rawSteps.length === 0) {
    bodyInnerHtml +=
      '<div class="dm-process-prose">' +
      proseParagraphs.map((p) => '<p class="dm-process-para">' + renderInlineMarkdown(p, esc) + "</p>").join("") +
      "</div>";
    if (activeThought) {
      bodyInnerHtml +=
        '<div class="dm-process-live-row">' +
          '<span class="dm-process-num is-spinner" aria-hidden="true"></span>' +
          '<span class="dm-process-live-text">' + esc(activeThought) + "</span>" +
        "</div>";
    }
  } else {
    let itemsHtml = "";
    for (let i = 0; i < rawSteps.length; i++) {
      const st = rawSteps[i];
      const num = st.num != null ? String(st.num) : String(i + 1);
      const stage = st.stage || "处理进展 " + (i + 1);
      const desc = st.desc || "";
      const isLastLive = isLive && !activeThought && i === rawSteps.length - 1;
      const stepCls = "dm-process-step" + (isLastLive ? " is-active" : " is-done");
      itemsHtml +=
        '<li class="' + stepCls + '">' +
          '<span class="dm-process-num' + (isLastLive ? " is-spinner" : "") + '">' + (isLastLive ? "" : esc(num)) + "</span>" +
          '<div class="dm-process-body">' +
            '<span class="dm-process-stage">' + esc(stage) + "</span>" +
            '<span class="dm-process-sep" aria-hidden="true">｜</span>' +
            '<span class="dm-process-desc">' + renderInlineMarkdown(desc, esc) + "</span>" +
          "</div>" +
        "</li>";
    }

    if (activeThought) {
      itemsHtml +=
        '<li class="dm-process-step is-active is-live-thought">' +
          '<span class="dm-process-num is-spinner" aria-hidden="true"></span>' +
          '<div class="dm-process-body">' +
            '<span class="dm-process-live-text">' + esc(activeThought) + "</span>" +
          "</div>" +
        "</li>";
    }
    bodyInnerHtml = '<ol class="dm-process-steps">' + itemsHtml + "</ol>";
  }

  return (
    '<details class="' + panelCls + '" data-dm-block="process-timeline"' + openAttr + ">" +
      '<summary class="dm-process-head">' +
        '<span class="dm-process-head-left">' +
          '<span class="dm-process-dot ' + (isLive ? "is-live" : hasError ? "is-error" : "is-done") + '" aria-hidden="true">' + (isLive ? "" : hasError ? "!" : "✓") + "</span>" +
          '<span class="dm-process-title">' + esc(title) + "</span>" +
        "</span>" +
        '<span class="dm-process-head-right">' +
          '<span class="dm-process-meta">' + esc(statusText) + "</span>" +
          '<span class="dm-process-chevron" aria-hidden="true">▾</span>' +
        "</span>" +
      "</summary>" +
      bodyInnerHtml +
    "</details>"
  );
}
