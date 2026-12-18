/**
 * Block #1: verdict-banner (状态结论摘要卡)
 * Status tones:
 *   pass (绿通过) | reject (红驳回) | hit (蓝已触发) | pending (琥珀待补) | clear (灰未触发)
 * Features: status pill + multi-colored content type capsules + concise summary.
 */

import { escapeHtml } from "../core/escape.js";
import { renderMarkdown, renderInlineMarkdown, normalizePlainKvLines, trimBlankBounds } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";

const STATUS_META = {
  pass: { cls: "is-pass", icon: "✓", defaultBadge: "审核通过" },
  reject: { cls: "is-reject", icon: "✕", defaultBadge: "审核驳回" },
  hit: { cls: "is-hit", icon: "◈", defaultBadge: "已触发规则" },
  pending: { cls: "is-pending", icon: "!", defaultBadge: "待补充核实" },
  clear: { cls: "is-clear", icon: "○", defaultBadge: "未触发规则" }
};

const TAG_PALETTE = ["tag-brand", "tag-info", "tag-indigo", "tag-violet", "tag-amber", "tag-success"];

function detectStatusFromText(rawText, sectionTitle) {
  const plain = String(rawText || "").replace(/\*\*/g, "").trim();
  const title = String(sectionTitle || "");
  const isPrecheck = /预检/.test(title);

  // Order matters: check explicit negative/untriggered forms before positive substrings!
  if (/不通过|审核不通过|预检不通过|驳回|退回|不符合|未通过|建议修改|需修改|修改后再提交/.test(plain)) {
    const label = /预检不通过|建议修改|修改后再提交/.test(plain) || isPrecheck
      ? "预检不通过"
      : /建议退回|退回/.test(plain) && !/驳回/.test(plain)
        ? "建议退回"
        : "审核驳回";
    return { tone: "reject", badge: label };
  }
  if (/未触发|不触发|未命中/.test(plain) && !/已触发|命中规则/.test(plain)) {
    return { tone: "clear", badge: "未触发规则" };
  }
  if (/待补充|待补全|缺[少失]|信息不足|待核实|暂无法判定|无法判定|部分通过|需补充/.test(plain)) {
    const label = /暂无法判定|无法判定/.test(plain)
      ? "暂无法判定"
      : /部分通过/.test(plain)
        ? "部分通过·待补"
        : "待补充信息";
    return { tone: "pending", badge: label };
  }
  if (/已触发|命中规则|命中第|触发规则|触发异常/.test(plain)) {
    return { tone: "hit", badge: "已触发规则" };
  }
  if (/审核通过|预检通过|通过|合规|无异常|符合要求|达标/.test(plain)) {
    const label = /预检通过/.test(plain) || isPrecheck ? "预检通过" : "审核通过";
    return { tone: "pass", badge: label };
  }
  return null;
}

function splitTags(val) {
  return String(val || "")
    .replace(/\*\*/g, "")
    .split(/[、，,；;|｜/]+/)
    .map((t) => t.replace(/^`+|`+$/g, "").replace(/^[【\[]|[】\]]$/g, "").trim())
    .filter((t) => t && t.length <= 26);
}

function pickTagTone(tag, idx) {
  if (/驳回|退回|缺[少失]|异常|冲突|风险|高风险/.test(tag)) return "tag-danger";
  if (/通过|一致|完整|合规/.test(tag)) return "tag-success";
  if (/待补|待核实|时限|核实/.test(tag)) return "tag-amber";
  return TAG_PALETTE[idx % TAG_PALETTE.length];
}

function parseVerdictBody(bodyText, sectionTitle, props) {
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  let detected = null;
  let explicitStatusLineIdx = -1;
  let statusInlineRest = "";
  let extractedAiNotice = "";
  const tags = Array.isArray(props.tags) ? props.tags.slice() : [];
  const summaryLines = [];
  const extraLines = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) continue;
    const stripped = t.replace(/^[-*•]\s+/, "").trim();

    // 0. Fold inline AI audit disclaimer line into top-right pill tooltip instead of duplicating in body
    const aiM = /^(?:⚠|⚠️)?\s*(?:\*\*)?(?:AI\s*(?:内容)?审核(?:提醒|提示)|AI\s*生成提醒)(?:\*\*)?\s*[：:]\s*(.+)$/i.exec(
      stripped
    );
    if (aiM) {
      extractedAiNotice = aiM[1].trim();
      continue;
    }

    // 1. Status line: 是否通过：通过/驳回 / 审核结论：驳回 / 回单预检结果：通过 / 规则触发结论：已触发...
    const statusM =
      /^(?:\*\*)?(?:是否通过|审核是否通过|是否过审|审核结论|审核结果|审单结论|回单预检结果|预检结论|预检结果|(?:更新后的)?规则触发结论|触发结论|当前状态|判定状态|结论状态)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(
        stripped
      );
    if (statusM && explicitStatusLineIdx === -1) {
      explicitStatusLineIdx = i;
      const val = statusM[1].trim();
      const head = val.split(/(?:——|—|--|[。；;])/)[0].trim();
      detected = detectStatusFromText(head, sectionTitle) || detectStatusFromText(val, sectionTitle);
      // Keep explanatory rest after separator if concise
      const tailParts = val.split(/(?:——|—|--)/);
      if (tailParts.length > 1 && tailParts.slice(1).join("—").trim()) {
        statusInlineRest = tailParts.slice(1).join("—").trim();
      } else if (val.replace(/\*\*/g, "").trim().length > 10) {
        statusInlineRest = val;
      }
      continue;
    }

    // 2. Tags line: 审核内容类型：... / 涉及维度：... / 命中规则：... / 核查标签：...
    const tagM =
      /^(?:\*\*)?(?:审核内容类型|审核类型|审核维度|涉及维度|预检维度|命中规则|触发规则|标签|涉及模块|问题类型)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(
        stripped
      );
    if (tagM) {
      const parsedTags = splitTags(tagM[1]);
      for (let k = 0; k < parsedTags.length; k++) {
        if (!tags.includes(parsedTags[k])) tags.push(parsedTags[k]);
      }
      continue;
    }

    // 3. Explicit summary line: 结论摘要：... / 核心结论：... / 一句话摘要：... / 简要说明：...
    const sumM =
      /^(?:\*\*)?(?:结论摘要|核心摘要|一句话摘要|审核摘要|摘要|核心结论|简要说明|核心问题|结论说明)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(
        stripped
      );
    if (sumM) {
      summaryLines.push(sumM[1].trim());
      continue;
    }

    extraLines.push(raw);
  }

  // Fallback status detection from first line or entire body
  if (!detected) {
    detected = detectStatusFromText(bodyText, sectionTitle) || {
      tone: props.defaultTone || "hit",
      badge: props.badge || "核验结论"
    };
  }

  // Override via explicit props / directive
  const finalTone = props.status && STATUS_META[props.status] ? props.status : detected.tone;
  const toneMeta = STATUS_META[finalTone] || STATUS_META.hit;
  const finalBadge = props.badge || (props.status && STATUS_META[props.status] ? STATUS_META[props.status].defaultBadge : detected.badge) || toneMeta.defaultBadge;

  // Build concise summary if none extracted explicitly
  let leadSummary = summaryLines.join("\n").trim();
  let remainingExtra = trimBlankBounds(extraLines);
  if (!leadSummary && statusInlineRest) {
    leadSummary = statusInlineRest;
  }
  if (!leadSummary && remainingExtra) {
    // Promote first plain paragraph line to summary if it is not a table/list/code
    const extArr = remainingExtra.split("\n");
    if (extArr.length === 1 && !/^[-*•\d#|`>]/.test(extArr[0].trim())) {
      leadSummary = extArr[0].trim();
      remainingExtra = "";
    }
  }

  return {
    tone: finalTone,
    meta: toneMeta,
    badge: finalBadge,
    tags,
    leadSummary,
    remainingExtra,
    extractedAiNotice
  };
}

export function renderVerdictBannerBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = section.title || props.title || "";
  const parsed = parseVerdictBody(section.body || "", title, props);
  const mdOpts = { isStreaming: Boolean(ctx && ctx.isStreaming) };

  const tagsHtml =
    parsed.tags.length > 0
      ? '<div class="dm-verdict-tags">' +
        parsed.tags
          .map((tag, idx) => '<span class="dm-verdict-tag ' + pickTagTone(tag, idx) + '">' + esc(tag) + "</span>")
          .join("") +
        "</div>"
      : "";

  const summaryHtml = parsed.leadSummary
    ? '<div class="dm-verdict-summary">' +
      applyDecorators(
        parsed.leadSummary
          .split("\n")
          .map((ln) => renderInlineMarkdown(ln, esc))
          .join("<br />"),
        ctx && ctx.decorators
      ) +
      "</div>"
    : "";

  const metaHtml = parsed.remainingExtra
    ? '<div class="dm-verdict-meta">' +
      applyDecorators(renderMarkdown(normalizePlainKvLines(parsed.remainingExtra), esc, mdOpts), ctx && ctx.decorators) +
      "</div>"
    : "";

  const aiNoticeText =
    parsed.extractedAiNotice ||
    (typeof props.aiNotice === "string" && props.aiNotice.trim()
      ? props.aiNotice.trim()
      : "AI 辅助生成内容 · 请业务人员注意审核核对关键字段、时间与结论后再使用");
  const showAiPill = Boolean(props.aiNotice || parsed.extractedAiNotice);
  const aiNoticePillHtml = showAiPill
    ? '<span class="dm-ai-notice-pill" data-dm-ai-notice="true" title="' + esc(aiNoticeText) + '">AI 生成 · 请注意审核</span>'
    : "";

  return (
    '<section class="dm-verdict-banner ' + parsed.meta.cls + '" data-dm-block="verdict-banner" data-dm-status="' + esc(parsed.tone) + '">' +
      '<div class="dm-verdict-head">' +
        '<span class="dm-verdict-badge">' +
          '<span aria-hidden="true">' + parsed.meta.icon + "</span>" +
          "<span>" + esc(parsed.badge) + "</span>" +
        "</span>" +
        (title ? '<span class="dm-verdict-title">' + esc(title) + "</span>" : "") +
        aiNoticePillHtml +
      "</div>" +
      tagsHtml +
      summaryHtml +
      metaHtml +
    "</section>"
  );
}
