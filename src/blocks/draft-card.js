/**
 * Block #6: draft-card (模板/话术交付卡)
 * Designed for 「一段话回单参考模板」「为您整理的一段话回单」「退回建议话术」.
 * Built-in top-right one-click copy button with instant feedback + configurable action buttons.
 */

import { escapeHtml, escapeAttr, encodePayload } from "../core/escape.js";
import { renderInlineMarkdown } from "../core/markdown.js";

const ACTION_PRESETS = {
  copy: { action: "copy", label: "一键复制", variant: "brand" },
  fill: { action: "fill-draft", label: "填入回单框", variant: "primary" },
  "fill-draft": { action: "fill-draft", label: "填入回单框", variant: "primary" },
  precheck: { action: "precheck-draft", label: "提交预检", variant: "brand" },
  "precheck-draft": { action: "precheck-draft", label: "提交预检", variant: "brand" },
  reject: { action: "fill-reject", label: "填入退回意见", variant: "danger" },
  "fill-reject": { action: "fill-reject", label: "填入退回意见", variant: "danger" },
  "send-reject": { action: "send-reject", label: "一键退回", variant: "danger" }
};

function cleanDraftPlainText(bodyText) {
  let raw = String(bodyText || "").replace(/\r\n/g, "\n").trim();
  // Unwrap single fenced code block if LLM wrapped the template in ```...```
  const fenceM = /^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n?```$/.exec(raw);
  if (fenceM) {
    raw = fenceM[1].trim();
  }
  // Unwrap pure blockquote template if every non-empty line starts with >
  const lines = raw.split("\n");
  const nonEmpty = lines.filter((l) => l.trim() !== "");
  if (nonEmpty.length > 0 && nonEmpty.every((l) => /^>\s?/.test(l.trim()))) {
    raw = lines.map((l) => l.trim().replace(/^>\s?/, "")).join("\n").trim();
  }
  // Defensively strip accidental trailing AI disclaimer lines so one-click copy stays clean
  const cleanedLines = raw.split("\n").filter((l) => {
    const s = l.trim().replace(/^[-*•]\s+/, "").trim();
    return !/^(?:⚠|⚠️)?\s*(?:\*\*)?(?:AI\s*(?:内容)?审核(?:提醒|提示)|AI\s*生成提醒)(?:\*\*)?\s*[：:]/i.test(s);
  });
  return cleanedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function renderDraftBodyWithPlaceholders(plainText, esc) {
  const escapedHtml = renderInlineMarkdown(plainText, esc);
  // Highlight fill-in placeholders like [请填写日期] or 【待补充：xxx】 or {整改措施}
  return escapedHtml.replace(/(<[^>]+>)|(\[[^\[\]\n<>]{2,32}\]|【[^【】\n<>]{2,32}】|\{[^{}\n<>]{2,28}\})/g, (m, tag, ph) => {
    if (tag) return tag;
    return '<span class="dm-draft-placeholder">' + ph + "</span>";
  });
}

function normalizeExtraActions(rawActions) {
  if (!Array.isArray(rawActions)) return [];
  const result = [];
  for (let i = 0; i < rawActions.length; i++) {
    const item = rawActions[i];
    if (!item) continue;
    if (typeof item === "string") {
      if (item === "copy") continue; // Copy is always in top-right header
      const preset = ACTION_PRESETS[item];
      result.push(preset || { action: item, label: item, variant: "default" });
    } else if (typeof item === "object" && item.action && item.action !== "copy") {
      result.push({
        action: item.action,
        label: item.label || item.action,
        variant: item.variant || "default"
      });
    }
  }
  return result;
}

export function renderDraftCardBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = props.title || section.title || "参考话术模板";
  const isReject = props.tone === "danger" || /退回|驳回/.test(title);
  const badge = props.badge || (isReject ? "退回话术" : "交付模板");
  const plainText = cleanDraftPlainText(section.body || "");

  const extraActions = normalizeExtraActions(props.actions);
  const payload = {
    title,
    text: plainText,
    tone: isReject ? "danger" : "brand"
  };

  const aiNoticeText =
    typeof props.aiNotice === "string" && props.aiNotice.trim()
      ? props.aiNotice.trim()
      : "以上原因说明由 AI 辅助生成，复制提交前请务必核对关键对象、流程单号、时间与时长是否准确";
  const aiNoticeHtml = props.aiNotice
    ? '<span class="dm-ai-notice-pill" data-dm-ai-notice="true" title="' + esc(aiNoticeText) + '">AI 生成 · 请注意审核</span>'
    : "";

  const footHint =
    props.hint ||
    (plainText.includes("[") || plainText.includes("【")
      ? "高亮项可按实际核实情况替换后直接提交"
      : extraActions.length > 0
        ? "可直接复制或一键应用到表单"
        : "");

  const footActionsHtml =
    extraActions.length > 0 || footHint
      ? '<div class="dm-draft-foot">' +
          '<span class="dm-draft-foot-hint">' + esc(footHint) + "</span>" +
          (extraActions.length > 0
            ? '<div class="dm-draft-foot-actions">' +
                extraActions
                  .map((act) => {
                    const btnCls =
                      act.variant === "primary"
                        ? "dm-btn dm-btn-primary"
                        : act.variant === "danger"
                          ? "dm-btn dm-btn-danger"
                          : act.variant === "brand"
                            ? "dm-btn dm-btn-brand"
                            : "dm-btn";
                    return (
                      '<button type="button" class="' + btnCls + '" data-dm-action="' + escapeAttr(act.action) + '" data-dm-payload="' + encodePayload(payload) + '">' +
                        "<span>" + esc(act.label) + "</span>" +
                      "</button>"
                    );
                  })
                  .join("") +
              "</div>"
            : "") +
        "</div>"
      : "";

  const displayHtml = plainText
    ? renderDraftBodyWithPlaceholders(plainText, esc)
    : '<span class="dm-empty">（正在生成话术内容…）</span>';

  return (
    '<section class="dm-draft-card' + (isReject ? " tone-danger" : "") + '" data-dm-block="draft-card">' +
      '<div class="dm-draft-head">' +
        '<div class="dm-draft-head-left">' +
          '<span class="dm-draft-badge">' + esc(badge) + "</span>" +
          '<span class="dm-draft-title">' + esc(title) + "</span>" +
        "</div>" +
        '<div class="dm-draft-head-actions">' +
          aiNoticeHtml +
          '<button type="button" class="dm-btn ' + (isReject ? "dm-btn-danger" : "dm-btn-brand") + '" data-dm-action="copy" data-dm-copy-text="' + escapeAttr(plainText) + '" data-dm-payload="' + encodePayload(payload) + '">' +
            '<span data-dm-copy-label="true">一键复制</span>' +
          "</button>" +
        "</div>" +
      "</div>" +
      '<div class="dm-draft-body">' + displayHtml + "</div>" +
      footActionsHtml +
    "</section>"
  );
}
