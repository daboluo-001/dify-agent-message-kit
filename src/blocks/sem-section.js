/**
 * Block #7: sem-section (通用语义分割栏目)
 * Inherits and generalizes workbench `chat-sem-block`:
 *   icon + colored semantic badge + optional index chip + optional title + gradient divider + body.
 */

import { escapeHtml } from "../core/escape.js";
import { renderInlineMarkdown, renderMarkdown, normalizePlainKvLines, trimBlankBounds } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";
import { renderBodyWithInlineCallouts } from "./callout.js";
import { extractJudgeVerdictCards, renderMetricGridHtml } from "./metric-grid.js";

const SEM_TONE_DEFAULTS = {
  statement: { label: "整体结论", icon: "•", tone: "slate" },
  plan: { label: "优化方案", icon: "✦", tone: "sky" },
  evidence: { label: "依据解读", icon: "§", tone: "teal" },
  problem_desc: { label: "问题描述情况", icon: "◈", tone: "sky" },
  cause_consistency: { label: "问题描述与原因说明一致性分析", icon: "≈", tone: "cyan" },
  rule_context: { label: "规则背景与现状梳理", icon: "▤", tone: "indigo" },
  gate_hold: { label: "暂未进入工单研判", icon: "!", tone: "amber", panel: true },
  judge_result: { label: "研判结论", icon: "✓", tone: "success" },
  remediation: { label: "整改路径", icon: "→", tone: "blue" },
  readiness: { label: "发布前逻辑一致性评测", icon: "◎", tone: "indigo", panel: true },
  case_handoff: { label: "案例总结", icon: "⇄", tone: "indigo", panel: true },
  conflict: { label: "存在的问题", icon: "▲", tone: "danger" },
  suggestion: { label: "修改建议", icon: "✦", tone: "sky" },
  question: { label: "需要您确认", icon: "?", tone: "amber" },
  tip: { label: "补充提醒", icon: "i", tone: "indigo", isTip: true },
  delivery: { label: "更新后的内容", icon: "✓", tone: "success", delivery: true }
};

function extractInlineTriggerBanner(bodyText, esc, decorators) {
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const t = lines[i].trim().replace(/^[-*•]\s+/, "").trim();
    const m = /^(?:\*\*)?(?:(?:更新后的)?规则触发结论|触发结论)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(t);
    if (!m) continue;
    const val = m[1].trim();
    const plain = val.replace(/\*\*/g, "");
    let cls = "is-pending";
    let badge = "核验结论";
    let icon = "!";
    if (/未触发|不触发/.test(plain) && !/已触发/.test(plain)) {
      cls = "is-clear";
      badge = "未触发规则";
      icon = "○";
    } else if (/暂无法判定|无法判定|未生成有效问题描述|校验异常/.test(plain)) {
      cls = "is-pending";
      badge = "暂无法判定";
      icon = "!";
    } else if (/已触发|命中/.test(plain)) {
      cls = "is-hit";
      badge = "已触发规则";
      icon = "◈";
    }
    const restLines = lines.slice(0, i).concat(lines.slice(i + 1));
    const bannerHtml =
      '<div class="dm-verdict-banner ' + cls + '" style="margin-bottom:6px;padding:8px 11px;">' +
        '<div class="dm-verdict-head" style="margin-bottom:0;">' +
          '<span class="dm-verdict-badge"><span aria-hidden="true">' + icon + "</span><span>" + esc(badge) + "</span></span>" +
          '<span class="dm-verdict-summary">' + applyDecorators(renderInlineMarkdown(val, esc), decorators) + "</span>" +
        "</div>" +
      "</div>";
    return { bannerHtml, remainingText: trimBlankBounds(restLines) };
  }
  return { bannerHtml: "", remainingText: bodyText };
}

export function renderSemSectionBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const semKey = props.semanticKey || "";
  const presetMeta = SEM_TONE_DEFAULTS[semKey] || {};

  const tone = props.tone || presetMeta.tone || "slate";
  const icon = props.icon || presetMeta.icon || "•";
  const badge = props.badge || presetMeta.label || section.title || "内容摘要";
  const cleanTitle = String(section.title || "").trim();
  const showTitle = Boolean(cleanTitle && cleanTitle !== badge && props.hideTitle !== true);
  const isPanel = Boolean(props.panel !== undefined ? props.panel : presetMeta.panel);
  const isTip = Boolean(props.isTip !== undefined ? props.isTip : presetMeta.isTip);
  const isDelivery = Boolean(props.delivery !== undefined ? props.delivery : presetMeta.delivery);

  const cls =
    "dm-sem-section tone-" +
    esc(tone) +
    (isPanel ? " is-panel" : "") +
    (isTip ? " is-tip" : "") +
    (semKey ? " sem-" + esc(semKey) : "");

  const body = String(section.body || "").trim();
  let bodyHtml = "";

  if (body) {
    const decOpts = Object.assign({}, (ctx && ctx.decorators) || { citations: true, statusChips: true }, {
      delivery: isDelivery || Boolean(ctx && ctx.decorators && ctx.decorators.delivery)
    });
    const localCtx = Object.assign({}, ctx, {
      decorators: decOpts,
      collapseLongCode: isDelivery || Boolean(ctx && ctx.collapseLongCode)
    });

    if (isDelivery) {
      bodyHtml = applyDecorators(
        renderMarkdown(normalizePlainKvLines(body), esc, {
          isStreaming: Boolean(ctx && ctx.isStreaming),
          collapseLongCode: true
        }),
        decOpts
      );
    } else if (isTip) {
      bodyHtml = applyDecorators(
        renderMarkdown(normalizePlainKvLines(body), esc, { isStreaming: Boolean(ctx && ctx.isStreaming) }),
        decOpts
      );
    } else {
      let prefixHtml = "";
      let workText = body;
      if (props.withVerdictGrid || semKey === "judge_result") {
        const extracted = extractJudgeVerdictCards(body);
        if (extracted.cards.length) {
          prefixHtml = renderMetricGridHtml(extracted.cards, props.cols || 4, esc);
        }
      } else if (props.withTriggerBanner || semKey === "problem_desc") {
        const trig = extractInlineTriggerBanner(body, esc, decOpts);
        prefixHtml = trig.bannerHtml;
        workText = trig.remainingText;
      }
      bodyHtml = prefixHtml + (workText ? renderBodyWithInlineCallouts(workText, semKey || tone, localCtx) : "");
    }
  }

  return (
    '<section class="' + cls + '" data-dm-block="sem-section">' +
      '<div class="dm-sem-head">' +
        '<span class="dm-sem-badge">' +
          '<span class="dm-sem-icon" aria-hidden="true">' + esc(icon) + "</span>" +
          "<span>" + esc(badge) + "</span>" +
        "</span>" +
        (props.idxChip ? '<span class="dm-sem-idx">' + esc(props.idxChip) + "</span>" : "") +
        (showTitle ? '<span class="dm-sem-title">' + renderInlineMarkdown(cleanTitle, esc) + "</span>" : "") +
        '<span class="dm-sem-rule" aria-hidden="true"></span>' +
      "</div>" +
      (bodyHtml ? '<div class="dm-sem-body">' + bodyHtml + "</div>" : "") +
    "</section>"
  );
}
