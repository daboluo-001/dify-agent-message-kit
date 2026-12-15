/**
 * Block #5: checklist-card (交互勾选清单卡)
 * Designed for 「建议补充核实的信息」「待补充的工单信息」.
 * Supports checkboxes, required/optional tags, and live progress badge (e.g. 已核实 2/4).
 */

import { escapeHtml, escapeAttr } from "../core/escape.js";
import { renderInlineMarkdown, renderMarkdown, normalizePlainKvLines } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";

function parseChecklistItems(bodyText) {
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  const leadLines = [];
  const items = [];

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;

    // Task list: - [ ] item or - [x] item
    const taskM = /^[-*•]\s+\[([ xX✓])\]\s+(.+)$/.exec(t);
    if (taskM) {
      items.push({
        checked: taskM[1] !== " ",
        raw: taskM[2].trim()
      });
      continue;
    }

    // Standard bullet or numbered item
    const listM = /^(?:[-*•]|\d+[.、．])\s+(.+)$/.exec(t);
    if (listM) {
      items.push({
        checked: false,
        raw: listM[1].trim()
      });
      continue;
    }

    if (items.length === 0) {
      leadLines.push(t);
    } else {
      // Continuation line of last item
      items[items.length - 1].raw += " " + t;
    }
  }

  return {
    leadText: leadLines.join("\n").trim(),
    items: items.map((it, idx) => {
      let text = it.raw;
      let tag = "";
      let tagCls = "";
      const tagM = /^(?:【|\(|\[)(必填|必需|缺失|待补|核心|选填|可选|建议核实)(?:】|\)|\])\s*/.exec(text);
      if (tagM) {
        tag = tagM[1];
        tagCls = /必填|必需|缺失|待补|核心/.test(tag) ? "is-required" : "is-optional";
        text = text.slice(tagM[0].length).trim();
      }
      return {
        index: idx,
        checked: it.checked,
        tag,
        tagCls,
        text
      };
    })
  };
}

export function renderChecklistCardBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = props.title || section.title || "待核实事项清单";
  const progressLabel = props.label || props.progressLabel || (/待补充|缺失/.test(title) ? "已补充" : "已核实");
  const tone = props.tone || (/待补充|缺失/.test(title) ? "warning" : "brand");
  const body = String(section.body || "").trim();
  const parsed = parseChecklistItems(body);

  if (parsed.items.length === 0) {
    const fallback = body
      ? applyDecorators(renderMarkdown(normalizePlainKvLines(body), esc, { isStreaming: Boolean(ctx && ctx.isStreaming) }), ctx && ctx.decorators)
      : '<div class="dm-empty">（暂无清单项）</div>';
    return (
      '<section class="dm-checklist-card tone-' + esc(tone) + '" data-dm-block="checklist-card">' +
        '<div class="dm-checklist-head">' +
          '<span class="dm-checklist-head-left">' +
            '<span class="dm-checklist-icon" aria-hidden="true">☑</span>' +
            '<span class="dm-checklist-title">' + esc(title) + "</span>" +
          "</span>" +
        "</div>" +
        '<div class="dm-checklist-lead">' + fallback + "</div>" +
      "</section>"
    );
  }

  const total = parsed.items.length;
  const checkedCount = parsed.items.filter((it) => it.checked).length;
  const pct = total > 0 ? Math.round((checkedCount / total) * 100) : 0;
  const isComplete = total > 0 && checkedCount === total;
  const progressText = isComplete ? "全部完成 " + checkedCount + "/" + total : progressLabel + " " + checkedCount + "/" + total;

  const listHtml = parsed.items
    .map((it) => {
      const checkedAttr = it.checked ? " checked" : "";
      const itemCls = "dm-checklist-item" + (it.checked ? " is-checked" : "");
      const tagHtml = it.tag ? '<span class="dm-checklist-tag ' + it.tagCls + '">' + esc(it.tag) + "</span>" : "";
      const contentHtml = applyDecorators(renderInlineMarkdown(it.text, esc), ctx && ctx.decorators);
      return (
        '<li class="' + itemCls + '">' +
          '<label class="dm-checklist-label">' +
            '<input type="checkbox" class="dm-checklist-checkbox" data-dm-check-item="true" data-dm-check-index="' +
              it.index +
              '" data-dm-check-text="' +
              escapeAttr(it.text) +
              '"' +
              checkedAttr +
            " />" +
            '<span class="dm-checklist-content">' + tagHtml + contentHtml + "</span>" +
          "</label>" +
        "</li>"
      );
    })
    .join("");

  const leadHtml = parsed.leadText
    ? '<div class="dm-checklist-lead">' +
      applyDecorators(renderInlineMarkdown(parsed.leadText, esc), ctx && ctx.decorators) +
      "</div>"
    : "";

  return (
    '<section class="dm-checklist-card tone-' + esc(tone) + '" data-dm-block="checklist-card" data-dm-checklist-title="' + escapeAttr(title) + '" data-dm-progress-label="' + escapeAttr(progressLabel) + '">' +
      '<div class="dm-checklist-head">' +
        '<span class="dm-checklist-head-left">' +
          '<span class="dm-checklist-icon" aria-hidden="true">☑</span>' +
          '<span class="dm-checklist-title">' + esc(title) + "</span>" +
        "</span>" +
        '<span class="dm-checklist-progress' + (isComplete ? " is-complete" : "") + '" data-dm-checklist-progress="true">' +
          esc(progressText) +
        "</span>" +
      "</div>" +
      '<div class="dm-checklist-bar"><div class="dm-checklist-bar-fill" data-dm-checklist-bar="true" style="width:' + pct + '%;"></div></div>' +
      leadHtml +
      '<ul class="dm-checklist-list">' + listHtml + "</ul>" +
    "</section>"
  );
}
