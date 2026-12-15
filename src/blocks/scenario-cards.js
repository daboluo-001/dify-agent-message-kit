/**
 * Block #4: scenario-cards (历史相似场景卡片组)
 * Each card displays:
 *   - Title + associated rule capsules
 *   - 3-row structured layout: 问题情况 / 根因原因 / 处置措施
 *   - 「按此场景填写」 action button triggering onAction("select-scenario", payload)
 */

import { escapeHtml, encodePayload } from "../core/escape.js";
import { renderInlineMarkdown, renderMarkdown, normalizePlainKvLines } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";

function splitRules(val) {
  return String(val || "")
    .replace(/\*\*/g, "")
    .split(/[、，,；;|｜]+/)
    .map((s) => s.replace(/^`+|`+$/g, "").replace(/^[【\[]|[】\]]$/g, "").trim())
    .filter(Boolean);
}

function parseScenarios(bodyText) {
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  const scenarios = [];
  let current = null;

  function startNew(title, rawLine) {
    if (current) scenarios.push(current);
    current = {
      index: scenarios.length + 1,
      title: title.replace(/\*\*/g, "").replace(/^【|】$/g, "").trim(),
      rules: [],
      problem: "",
      rootCause: "",
      measure: "",
      extraLines: [],
      rawLines: [rawLine]
    };
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) continue;

    // Detect scenario card start:
    // #### 场景 1：xxx  |  **场景1：xxx**  |  1. **场景名称**  |  - **场景一：xxx**
    const h4Match = /^#{4,6}\s+(?:场景\s*[一二三四五六七八九十\d]+\s*[：:.\-—]?\s*)?(.+)$/.exec(t);
    const explicitSceneMatch =
      /^(?:[-*•]\s+|\d+[.、．]\s+)?(?:\*\*)?(?:历史相似场景|相似场景|历史场景|典型场景|场景)\s*([一二三四五六七八九十\d]+)\s*[：:.\-—]?\s*(.+?)(?:\*\*)?$/.exec(
        t
      );
    const numBoldMatch = /^(\d+)[.、．]\s+\*\*([^*\n]{2,48})\*\*\s*(?:[（(]([^）)\n]+)[）)])?$/.exec(t);

    if (h4Match) {
      startNew(h4Match[1], raw);
      continue;
    }
    if (explicitSceneMatch) {
      startNew(explicitSceneMatch[2] || "场景 " + explicitSceneMatch[1], raw);
      continue;
    }
    if (numBoldMatch && !/^(?:问题情况|根因原因|处置措施|关联规则)/.test(numBoldMatch[2])) {
      startNew(numBoldMatch[2], raw);
      if (numBoldMatch[3]) {
        current.rules.push(...splitRules(numBoldMatch[3]));
      }
      continue;
    }

    if (!current) {
      // Skip leading intro prose before first scenario if any, or wait for structured rows
      if (/^(?:[-*•]\s+)?(?:\*\*)?(?:关联规则|适用规则|命中规则|问题情况|问题描述|根因原因|原因分析|处置措施|整改措施)/.test(t)) {
        startNew("相似历史场景", raw);
      } else {
        continue;
      }
    } else {
      current.rawLines.push(raw);
    }

    const stripped = t.replace(/^[-*•]\s+/, "").trim();
    const ruleM = /^(?:\*\*)?(?:关联规则|适用规则|命中规则|规则标签|涉及规则)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(stripped);
    if (ruleM) {
      current.rules.push(...splitRules(ruleM[1]));
      continue;
    }

    const probM = /^(?:\*\*)?(?:问题情况|问题描述|异常现象|场景现象|典型表现)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(stripped);
    if (probM) {
      current.problem = current.problem ? current.problem + " " + probM[1].trim() : probM[1].trim();
      continue;
    }

    const causeM = /^(?:\*\*)?(?:根因原因|原因分析|根本原因|根因|问题原因|常见原因|形成原因)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(stripped);
    if (causeM) {
      current.rootCause = current.rootCause ? current.rootCause + " " + causeM[1].trim() : causeM[1].trim();
      continue;
    }

    const measM = /^(?:\*\*)?(?:处置措施|整改措施|处理措施|处置方案|整改建议|回单要点|解决措施)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(stripped);
    if (measM) {
      current.measure = current.measure ? current.measure + " " + measM[1].trim() : measM[1].trim();
      continue;
    }

    current.extraLines.push(stripped);
  }

  if (current) scenarios.push(current);
  return scenarios.filter((sc) => sc.problem || sc.rootCause || sc.measure || sc.extraLines.length > 0);
}

export function renderScenarioCardsBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = props.title || section.title || "历史相似场景参考";
  const body = String(section.body || "").trim();
  const actionLabel = props.actionLabel || "按此场景填写";
  const scenarios = parseScenarios(body);

  const headerHtml =
    props.showHeader === false || !title
      ? ""
      : '<div class="dm-sem-head">' +
          '<span class="dm-sem-badge" style="color:var(--dm-color-brand)">' +
            '<span class="dm-sem-icon" aria-hidden="true">◈</span>' +
            "<span>" + esc(title) + "</span>" +
          "</span>" +
          '<span class="dm-sem-rule" style="background:linear-gradient(90deg, rgba(11,122,105,0.58) 0%, rgba(11,122,105,0.12) 100%)" aria-hidden="true"></span>' +
        "</div>";

  if (scenarios.length === 0) {
    const fallbackHtml = body
      ? applyDecorators(renderMarkdown(normalizePlainKvLines(body), esc, { isStreaming: Boolean(ctx && ctx.isStreaming) }), ctx && ctx.decorators)
      : '<div class="dm-empty">（暂无匹配的历史相似场景）</div>';
    return (
      '<section class="dm-scenario-wrap" data-dm-block="scenario-cards">' +
        headerHtml +
        fallbackHtml +
      "</section>"
    );
  }

  const cardsHtml = scenarios
    .map((sc, idx) => {
      const payload = {
        index: idx + 1,
        title: sc.title,
        rules: sc.rules,
        problem: sc.problem,
        rootCause: sc.rootCause,
        measure: sc.measure,
        rawText: sc.rawLines.join("\n")
      };

      const rulesHtml =
        sc.rules.length > 0
          ? '<div class="dm-scenario-rules">' +
            sc.rules.map((r) => '<span class="dm-scenario-rule-pill">' + esc(r) + "</span>").join("") +
            "</div>"
          : "";

      const rows = [];
      if (sc.problem) {
        rows.push(
          '<div class="dm-scenario-row">' +
            '<span class="dm-scenario-row-label row-problem">问题情况</span>' +
            '<span class="dm-scenario-row-val">' + applyDecorators(renderInlineMarkdown(sc.problem, esc), ctx && ctx.decorators) + "</span>" +
          "</div>"
        );
      }
      if (sc.rootCause) {
        rows.push(
          '<div class="dm-scenario-row">' +
            '<span class="dm-scenario-row-label row-cause">根因原因</span>' +
            '<span class="dm-scenario-row-val">' + applyDecorators(renderInlineMarkdown(sc.rootCause, esc), ctx && ctx.decorators) + "</span>" +
          "</div>"
        );
      }
      if (sc.measure) {
        rows.push(
          '<div class="dm-scenario-row">' +
            '<span class="dm-scenario-row-label row-measure">处置措施</span>' +
            '<span class="dm-scenario-row-val">' + applyDecorators(renderInlineMarkdown(sc.measure, esc), ctx && ctx.decorators) + "</span>" +
          "</div>"
        );
      }
      if (rows.length === 0 && sc.extraLines.length > 0) {
        rows.push(
          '<div class="dm-p">' + applyDecorators(renderInlineMarkdown(sc.extraLines.join(" "), esc), ctx && ctx.decorators) + "</div>"
        );
      }

      return (
        '<article class="dm-scenario-card" data-dm-scenario-index="' + (idx + 1) + '">' +
          '<div class="dm-scenario-head">' +
            '<div class="dm-scenario-head-left">' +
              '<span class="dm-scenario-index">场景 ' + (idx + 1) + "</span>" +
              '<span class="dm-scenario-title">' + esc(sc.title) + "</span>" +
            "</div>" +
            '<button type="button" class="dm-btn dm-btn-brand" data-dm-action="select-scenario" data-dm-payload="' + encodePayload(payload) + '">' +
              "<span>" + esc(actionLabel) + "</span>" +
            "</button>" +
          "</div>" +
          rulesHtml +
          '<div class="dm-scenario-rows">' + rows.join("") + "</div>" +
        "</article>"
      );
    })
    .join("");

  return (
    '<section class="dm-scenario-wrap" data-dm-block="scenario-cards">' +
      headerHtml +
      '<div class="dm-scenario-list">' + cardsHtml + "</div>" +
    "</section>"
  );
}
