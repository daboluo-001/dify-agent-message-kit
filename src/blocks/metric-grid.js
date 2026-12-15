/**
 * Block #3: metric-grid (自适应 2/3/4 列结论卡片网格)
 * Specialized support for 研判四宫格 (有无异常 / 是否整改 / 问题分类 / 责任归属)
 * plus automatic fallback to general 2/3/4 column key-value metric grids.
 */

import { escapeHtml } from "../core/escape.js";
import { renderMarkdown, normalizePlainKvLines, trimBlankBounds } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";

const OWNER_PATTERNS = [
  { re: /无责任/, label: "无责任", tone: "success" },
  { re: /无法判定|暂无法判定/, label: "无法判定", tone: "muted" },
  { re: /供电公司|营服中心/, label: "供电公司", tone: "blue" },
  { re: /系统运维|平台责任/, label: "系统平台", tone: "indigo" },
  { re: /第三方|外部单位|客户/, label: "第三方", tone: "violet" }
];

function pickValue(raw, patterns, splitOnComma) {
  const clean = String(raw || "").replace(/\*\*/g, "").trim();
  if (!clean) return null;
  const headRe = splitOnComma === false ? /(?:——|—|--|[。；;])/ : /(?:——|—|--|[。；;，,（(])/;
  const head = clean.split(headRe)[0].trim();
  const scopes = head ? [head, clean] : [clean];

  for (let s = 0; s < scopes.length; s++) {
    const target = scopes[s];
    let best = null;
    let bestIdx = Infinity;
    let bestLen = -1;
    for (let p = 0; p < patterns.length; p++) {
      const m = patterns[p].re.exec(target);
      if (m) {
        const idx = m.index;
        const len = m[0].length;
        if (idx < bestIdx || (idx === bestIdx && len > bestLen)) {
          bestIdx = idx;
          bestLen = len;
          best = { text: patterns[p].label || m[0], tone: patterns[p].tone };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

export function extractJudgeVerdictCards(bodyText) {
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  const found = { anomaly: null, rectify: null, category: null, owner: null };
  let fallbackOwner = null;
  const consumedIndices = new Set();

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim().replace(/^[-*•]\s+/, "").trim();
    if (!t) continue;

    if (!found.anomaly && /^(?:\*\*)?(?:有无异常|是否存在异常)(?:\*\*)?\s*[：:]\s*(.+)$/.test(t)) {
      const aVal = t.replace(/^(?:\*\*)?(?:有无异常|是否存在异常)(?:\*\*)?\s*[：:]\s*/, "");
      found.anomaly = pickValue(aVal, [
        { re: /无异常|不存在异常|正常/, label: "无异常", tone: "success" },
        { re: /无法判定|暂无法判定/, label: "无法判定", tone: "muted" },
        { re: /有异常|存在异常/, label: "有异常", tone: "danger" }
      ]);
      if (found.anomaly) consumedIndices.add(i);
    }

    if (!found.rectify && /^(?:\*\*)?(?:是否需要整改|是否整改)(?:\*\*)?\s*[：:]\s*(.+)$/.test(t)) {
      const rVal = t.replace(/^(?:\*\*)?(?:是否需要整改|是否整改)(?:\*\*)?\s*[：:]\s*/, "");
      found.rectify = pickValue(rVal, [
        { re: /无需整改|不需要整改/, label: "无需整改", tone: "success" },
        { re: /无法整改/, label: "无法整改", tone: "amber" },
        { re: /无法判定|暂无法判定/, label: "无法判定", tone: "muted" },
        { re: /需要整改/, label: "需要整改", tone: "warning" }
      ]);
      if (found.rectify) consumedIndices.add(i);
    }

    const catMatch = /^(?:\*\*)?(问题分类(?:与责任归属)?|问题归类)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(t);
    if (catMatch) {
      const catLabel = catMatch[1] || "";
      const cVal = catMatch[2] || "";
      if (!found.category) {
        found.category = pickValue(cVal, [
          { re: /A[_\s-]?台账问题/, label: "A_台账问题", tone: "indigo" },
          { re: /B[_\s-]?时间问题/, label: "B_时间问题", tone: "amber" },
          { re: /C[_\s-]?系统问题/, label: "C_系统问题", tone: "blue" },
          { re: /D[_\s-]?第三方问题/, label: "D_第三方问题", tone: "violet" },
          { re: /无异常/, label: "无异常", tone: "success" },
          { re: /无法判定/, label: "无法判定", tone: "muted" }
        ]);
        if (found.category) consumedIndices.add(i);
      }
      if (!fallbackOwner) {
        const cPreExplain = cVal.replace(/\*\*/g, "").split(/(?:——|—|--|[。；;])/)[0].trim();
        const cOwnerOnly = cPreExplain.replace(/[ABCD][_\s-]?(?:台账|时间|系统|第三方)问题/g, "").trim();
        if (
          /责任|归属/.test(catLabel) ||
          /(?:供电公司|营服中心|第三方|无责任)(?:责任|负责)?|责任归属|责任主体/.test(cOwnerOnly)
        ) {
          fallbackOwner = pickValue(cOwnerOnly, OWNER_PATTERNS, false);
        }
      }
    }

    if (/^(?:\*\*)?(?:责任归属|责任主体)(?:\*\*)?\s*[：:]\s*(.+)$/.test(t)) {
      const oVal = t.replace(/^(?:\*\*)?(?:责任归属|责任主体)(?:\*\*)?\s*[：:]\s*/, "");
      const explicitOwner = pickValue(oVal, OWNER_PATTERNS);
      if (explicitOwner) {
        found.owner = explicitOwner;
        consumedIndices.add(i);
      }
    }
  }

  if (!found.owner && fallbackOwner) found.owner = fallbackOwner;

  const cards = [];
  if (found.anomaly) cards.push({ label: "有无异常", value: found.anomaly.text, tone: found.anomaly.tone });
  if (found.rectify) cards.push({ label: "是否整改", value: found.rectify.text, tone: found.rectify.tone });
  if (found.category) cards.push({ label: "问题分类", value: found.category.text, tone: found.category.tone });
  if (found.owner) cards.push({ label: "责任归属", value: found.owner.text, tone: found.owner.tone });

  return {
    cards: cards.length >= 2 ? cards : [],
    consumedIndices
  };
}

function inferGenericMetricTone(label, value) {
  const txt = value;
  if (/高风险|驳回|异常|不通过|不一致|超时|失败/.test(txt)) return "danger";
  if (/中风险|警告|待补|待核实|部分|需整改|需要整改/.test(txt)) return "warning";
  if (/低风险|通过|正常|无异常|达标|一致|完成|无需整改|100%/.test(txt)) return "success";
  if (/台账|规则|策略/.test(label + txt)) return "indigo";
  if (/系统|平台|命中|触发/.test(label + txt)) return "blue";
  if (/第三方|外部/.test(txt)) return "violet";
  return "teal";
}

function extractGenericMetricCards(bodyText) {
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  const cards = [];
  const consumedIndices = new Set();

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim().replace(/^[-*•]\s+/, "").trim();
    if (!t || /^#{1,6}\s|^```|^\|/.test(t)) continue;
    const m = /^(?:\*\*)?([^：:\n]{2,14})(?:\*\*)?\s*[：:]\s*(.+)$/.exec(t);
    if (!m) continue;
    const label = m[1].replace(/\*\*/g, "").trim();
    const rawVal = m[2].replace(/\*\*/g, "").trim();
    const parts = rawVal.split(/(?:——|—|--)/);
    const val = parts[0].trim();
    const note = parts.length > 1 ? parts.slice(1).join("—").trim() : "";
    if (val.length <= 32) {
      cards.push({
        label,
        value: val,
        note: note.length <= 48 ? note : "",
        tone: inferGenericMetricTone(label, val)
      });
      consumedIndices.add(i);
    }
  }
  return { cards: cards.length >= 2 ? cards : [], consumedIndices };
}

export function renderMetricGridHtml(cards, cols, esc = escapeHtml) {
  if (!cards || !cards.length) return "";
  const resolvedCols =
    cols && [2, 3, 4].includes(Number(cols))
      ? Number(cols)
      : cards.length === 4
        ? 4
        : cards.length === 3 || cards.length === 6
          ? 3
          : 2;

  return (
    '<div class="dm-metric-grid" data-cols="' + resolvedCols + '">' +
      cards
        .map(
          (c) =>
            '<div class="dm-metric-card tone-' + esc(c.tone || "slate") + '">' +
              '<span class="dm-metric-label">' + esc(c.label) + "</span>" +
              '<span class="dm-metric-value">' + esc(c.value) + "</span>" +
              (c.note ? '<span class="dm-metric-note">' + esc(c.note) + "</span>" : "") +
            "</div>"
        )
        .join("") +
    "</div>"
  );
}

export function renderMetricGridBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = section.title || props.title || "研判结论";
  const body = String(section.body || "").replace(/\r\n/g, "\n").trim();
  const lines = body ? body.split("\n") : [];

  let extracted = extractJudgeVerdictCards(body);
  if (!extracted.cards.length) {
    extracted = extractGenericMetricCards(body);
  }

  // Keep lines not fully represented by pure cards, OR keep explanatory detail if lines contain "——" explanations
  const remainingLines = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!extracted.consumedIndices.has(i)) {
      remainingLines.push(ln);
    } else if (props.keepDetails && /(?:——|—|--|。)/.test(ln)) {
      remainingLines.push(ln);
    }
  }
  const extraText = trimBlankBounds(remainingLines);
  const mdOpts = { isStreaming: Boolean(ctx && ctx.isStreaming) };
  const extraHtml = extraText
    ? '<div class="dm-metric-extra">' +
      applyDecorators(renderMarkdown(normalizePlainKvLines(extraText), esc, mdOpts), ctx && ctx.decorators) +
      "</div>"
    : "";

  const headerHtml =
    props.showHeader === false || !title
      ? ""
      : '<div class="dm-sem-head">' +
          '<span class="dm-sem-badge" style="color:var(--dm-color-success-dark)">' +
            '<span class="dm-sem-icon" aria-hidden="true">✓</span>' +
            "<span>" + esc(title) + "</span>" +
          "</span>" +
          '<span class="dm-sem-rule" style="background:linear-gradient(90deg, rgba(5,150,105,0.62) 0%, rgba(5,150,105,0.12) 100%)" aria-hidden="true"></span>' +
        "</div>";

  const gridHtml = extracted.cards.length
    ? renderMetricGridHtml(extracted.cards, props.cols, esc)
    : applyDecorators(renderMarkdown(normalizePlainKvLines(body), esc, mdOpts), ctx && ctx.decorators);

  return (
    '<section class="dm-metric-section" data-dm-block="metric-grid">' +
      headerHtml +
      gridHtml +
      (extracted.cards.length ? extraHtml : "") +
    "</section>"
  );
}
