/**
 * Block #10: citation-chips (行内装饰器与引用交付块)
 * Showcases or explicitly renders 《制度文件名》 capsules, status badges,
 * field chips, and KB update delivery summary bars.
 */

import { escapeHtml } from "../core/escape.js";
import { renderMarkdown, normalizePlainKvLines } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";

export function renderCitationChipsBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const body = String(section.body || "").trim();
  const title = section.title || (section.props && section.props.title) || "";
  const mdOpts = {
    isStreaming: Boolean(ctx && ctx.isStreaming),
    collapseLongCode: Boolean(ctx && ctx.collapseLongCode)
  };
  const rendered = body
    ? applyDecorators(renderMarkdown(normalizePlainKvLines(body), esc, mdOpts), {
        citations: true,
        statusChips: true,
        delivery: true
      })
    : "";

  return (
    '<section class="dm-citation-showcase" data-dm-block="citation-chips">' +
      (title
        ? '<div class="dm-sem-head">' +
            '<span class="dm-sem-badge" style="color:var(--dm-color-teal-dark)">' +
              '<span class="dm-sem-icon" aria-hidden="true">§</span>' +
              "<span>" + esc(title) + "</span>" +
            "</span>" +
            '<span class="dm-sem-rule" aria-hidden="true"></span>' +
          "</div>"
        : "") +
      '<div class="dm-sem-body">' + rendered + "</div>" +
    "</section>"
  );
}
