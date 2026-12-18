/**
 * Block #8: callout (内联高亮提示盒)
 * Tones: conflict (红冲突) | question (琥珀待确认) | suggestion (蓝建议) | tip (靛蓝提醒)
 */

import { escapeHtml } from "../core/escape.js";
import {
  renderMarkdown,
  renderInlineMarkdown,
  normalizePlainKvLines,
  trimBlankBounds,
  isTableDelimiter
} from "../core/markdown.js";
import { parseChatLinePrefix, classifyCalloutType } from "../core/parser.js";
import { applyDecorators } from "../core/decorators.js";
import { emphasizeKeyNoticeHtml } from "../core/emphasis.js";

const CALLOUT_META = {
  conflict: { cls: "tone-conflict", fallbackTag: "风险冲突", icon: "▲" },
  danger: { cls: "tone-conflict", fallbackTag: "风险冲突", icon: "▲" },
  question: { cls: "tone-question", fallbackTag: "待确认", icon: "?" },
  warning: { cls: "tone-question", fallbackTag: "待确认", icon: "?" },
  suggestion: { cls: "tone-suggestion", fallbackTag: "建议", icon: "✦" },
  info: { cls: "tone-suggestion", fallbackTag: "建议", icon: "✦" },
  tip: { cls: "tone-tip", fallbackTag: "补充提醒", icon: "i" },
  indigo: { cls: "tone-tip", fallbackTag: "补充提醒", icon: "i" }
};

export function renderSubCalloutHtml(subType, parsed, followLines, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const meta = CALLOUT_META[subType] || CALLOUT_META.tip;
  const shortBadge = parsed.rawLabel.length <= 12;
  const badgeLabel = shortBadge ? parsed.rawLabel : meta.fallbackTag;
  const mdOpts = { isStreaming: Boolean(ctx && ctx.isStreaming) };

  let html = '<div class="dm-callout ' + meta.cls + '" data-dm-block="callout">';
  if (shortBadge && !parsed.val && followLines.length > 0) {
    const bodyHtml = emphasizeKeyNoticeHtml(
      applyDecorators(
        renderMarkdown(normalizePlainKvLines(followLines.join("\n")), esc, mdOpts),
        ctx && ctx.decorators
      )
    );
    html +=
      '<div class="dm-callout-head"><span class="dm-callout-badge">' +
        '<span class="dm-callout-icon" aria-hidden="true">' + meta.icon + "</span>" +
        "<span>" + esc(badgeLabel) + "</span>" +
      "</span></div>" +
      '<div class="dm-callout-body">' + bodyHtml + "</div>";
  } else {
    const inlineRaw = shortBadge
      ? parsed.val
        ? renderInlineMarkdown(parsed.val, esc)
        : ""
      : "<strong>" + esc(parsed.rawLabel) + "：</strong>" + renderInlineMarkdown(parsed.val, esc);
    const inlineBody = emphasizeKeyNoticeHtml(applyDecorators(inlineRaw, ctx && ctx.decorators));
    html +=
      '<div class="dm-callout-lead">' +
        '<span class="dm-callout-badge">' +
          '<span class="dm-callout-icon" aria-hidden="true">' + meta.icon + "</span>" +
          "<span>" + esc(badgeLabel) + "</span>" +
        "</span>" +
        (inlineBody ? '<span class="dm-callout-text">' + inlineBody + "</span>" : "") +
      "</div>";
    if (followLines.length > 0) {
      const followHtml = emphasizeKeyNoticeHtml(
        applyDecorators(
          renderMarkdown(normalizePlainKvLines(followLines.join("\n")), esc, mdOpts),
          ctx && ctx.decorators
        )
      );
      html += '<div class="dm-callout-body">' + followHtml + "</div>";
    }
  }
  html += "</div>";
  return html;
}

/**
 * Renders body markdown while automatically lifting prefixed callout lines
 * (冲突/风险/待确认/建议/补充提醒) into styled inline .dm-callout boxes.
 */
export function renderBodyWithInlineCallouts(bodyText, parentTone, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const trimmedAll = String(bodyText || "").replace(/\r\n/g, "\n").trim();
  if (!trimmedAll) return "";

  const mdOpts = {
    isStreaming: Boolean(ctx && ctx.isStreaming),
    collapseLongCode: Boolean(ctx && ctx.collapseLongCode)
  };
  const lines = trimmedAll.split("\n");
  const out = [];
  let normalBuf = [];
  let i = 0;

  function flushNormal() {
    const txt = trimBlankBounds(normalBuf);
    normalBuf = [];
    if (!txt) return;
    out.push(renderMarkdown(normalizePlainKvLines(txt), esc, mdOpts));
  }

  while (i < lines.length) {
    const raw = lines[i];
    const t = raw.trim();

    if (/^```/.test(t)) {
      normalBuf.push(raw);
      i++;
      while (i < lines.length) {
        normalBuf.push(lines[i]);
        const endFence = /^```\s*$/.test(lines[i].trim());
        i++;
        if (endFence) break;
      }
      continue;
    }

    if (t.includes("|") && i + 1 < lines.length && isTableDelimiter(lines[i + 1])) {
      normalBuf.push(raw);
      normalBuf.push(lines[i + 1]);
      i += 2;
      while (i < lines.length) {
        const rowT = lines[i].trim();
        if (!rowT || !rowT.includes("|") || /^(?:#{1,6}\s+|```|>\s?)/.test(rowT)) break;
        normalBuf.push(lines[i]);
        i++;
      }
      continue;
    }

    const parsed = parseChatLinePrefix(t);
    const calloutType = classifyCalloutType(parsed, parentTone);
    if (calloutType) {
      flushNormal();
      i++;
      const followLines = [];
      const wantsFollowList =
        !parsed.val || /^(?:如下|以下[两三四五六七八九十\d]*[点项条个]?|具体如下)[：:]?$/.test(parsed.val);
      if (wantsFollowList) {
        let probe = i;
        if (probe < lines.length && lines[probe].trim() === "") probe++;
        if (
          probe < lines.length &&
          /^(?:\d+[.、．]\s+|[-*•]\s+|(?:\*\*)?方案\s*[A-Za-z0-9一二三]+)/.test(lines[probe].trim())
        ) {
          i = probe;
          while (i < lines.length) {
            const lt = lines[i].trim();
            if (!lt) break;
            if (!/^(?:\d+[.、．]\s+|[-*•]\s+|(?:\*\*)?方案\s*[A-Za-z0-9一二三]+)/.test(lt)) break;
            const nextParsed = parseChatLinePrefix(lt);
            const nextCallout = classifyCalloutType(nextParsed, parentTone);
            if (nextCallout && nextCallout !== calloutType) break;
            followLines.push(lines[i]);
            i++;
          }
        }
      }
      out.push(renderSubCalloutHtml(calloutType, parsed, followLines, ctx));
      continue;
    }

    normalBuf.push(raw);
    i++;
  }

  flushNormal();
  return applyDecorators(out.join(""), ctx && ctx.decorators);
}

/**
 * Standalone callout block renderer.
 */
export function renderCalloutBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const tone = props.tone || "tip";
  const meta = CALLOUT_META[tone] || CALLOUT_META.tip;
  const label = props.badge || section.title || meta.fallbackTag;
  const body = String(section.body || "").trim();
  const lines = body ? body.split("\n") : [];
  const mdOpts = { isStreaming: Boolean(ctx && ctx.isStreaming) };

  const aiNoticeHtml = props.aiNotice
    ? '<span class="dm-ai-notice-pill" data-dm-ai-notice="true" title="由 AI 辅助生成，请注意人工审核内容">AI 生成 · 请注意审核</span>'
    : "";

  // If single short plain line, render compact lead layout (with top-right AI pill if configured)
  if (lines.length === 1 && !/^[-*•\d#>|`]|^```/.test(lines[0].trim())) {
    const inlineHtml = emphasizeKeyNoticeHtml(
      applyDecorators(renderInlineMarkdown(lines[0].trim(), esc), ctx && ctx.decorators)
    );
    return (
      '<div class="dm-callout ' + meta.cls + '" data-dm-block="callout">' +
        '<div class="dm-callout-lead">' +
          '<span class="dm-callout-badge">' +
            '<span class="dm-callout-icon" aria-hidden="true">' + meta.icon + "</span>" +
            "<span>" + esc(label) + "</span>" +
          "</span>" +
          '<span class="dm-callout-text">' + inlineHtml + "</span>" +
          aiNoticeHtml +
        "</div>" +
      "</div>"
    );
  }

  const bodyHtml = body
    ? emphasizeKeyNoticeHtml(
        applyDecorators(renderMarkdown(normalizePlainKvLines(body), esc, mdOpts), ctx && ctx.decorators)
      )
    : "";

  return (
    '<div class="dm-callout ' + meta.cls + '" data-dm-block="callout">' +
      '<div class="dm-callout-head">' +
        '<span class="dm-callout-badge">' +
          '<span class="dm-callout-icon" aria-hidden="true">' + meta.icon + "</span>" +
          "<span>" + esc(label) + "</span>" +
        "</span>" +
        aiNoticeHtml +
      "</div>" +
      (bodyHtml ? '<div class="dm-callout-body">' + bodyHtml + "</div>" : "") +
    "</div>"
  );
}
