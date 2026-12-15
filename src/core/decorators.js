/**
 * Block #10 core utilities: Inline decorators & KB delivery structure helpers.
 * - 《制度文件名》 policy citation chips
 * - Inline status badges (已触发 / 未触发 / 通过 / 驳回 / 一致 / 不一致 / 无法判定 / 符合发布条件 ...)
 * - Field chips (参与字段 / 涉及字段 / 核查字段 / 缺失字段)
 * - KB delivery summary bar & library header badge
 */

import { escapeHtml } from "./escape.js";

const STATUS_BADGE_PATTERNS = [
  { re: /^<strong>\s*(审核通过|预检通过|通过|符合发布条件|一致|无异常|无需整改|已核实|合规)\s*<\/strong>$/, cls: "is-pass" },
  { re: /^<strong>\s*(审核不通过|预检不通过|不通过|驳回|退回|不符合发布条件|不一致|有异常|存在异常|不合规)\s*<\/strong>$/, cls: "is-reject" },
  { re: /^<strong>\s*(已触发|命中规则|命中|触发)\s*<\/strong>$/, cls: "is-hit" },
  { re: /^<strong>\s*(未触发|不触发|未命中)\s*<\/strong>$/, cls: "is-clear" },
  { re: /^<strong>\s*(部分一致|部分通过|待补充|待补|待核实|存在局部逻辑偏差|存在局部偏差|无法判定|暂无法判定|暂无法比对|无法比对|需要整改|无法整改)\s*<\/strong>$/, cls: "is-pending" }
];

const FIELD_CHIP_LABELS = new Set([
  "参与字段",
  "涉及字段",
  "核查字段",
  "缺失字段",
  "待补字段",
  "关键字段",
  "比对字段"
]);

export function stripKvQualifiers(label) {
  return String(label || "")
    .replace(/\*\*/g, "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .trim();
}

export function renderFieldChips(label, valText, fallbackRender, esc = escapeHtml) {
  const base = stripKvQualifiers(label);
  if (!FIELD_CHIP_LABELS.has(base)) {
    return fallbackRender(valText, esc);
  }
  const trimmed = String(valText || "").trim();
  if (!trimmed || /[。！？]/.test(trimmed)) {
    return fallbackRender(valText, esc);
  }
  const tokens = trimmed
    .split(/[、，,；;]+/)
    .map((t) => t.replace(/^`+|`+$/g, "").replace(/^\*\*|\*\*$/g, "").trim())
    .filter(Boolean);

  if (tokens.length >= 1 && tokens.every((t) => t.length <= 28)) {
    return (
      '<span class="dm-field-chips">' +
      tokens.map((t) => '<span class="dm-field-chip">' + esc(t) + "</span>").join("") +
      "</span>"
    );
  }
  return fallbackRender(valText, esc);
}

/**
 * Safely transforms text segments outside HTML tags and outside <code>/<pre> blocks.
 */
function mapSafeHtmlTextNodes(html, transformFn) {
  const tokens = String(html || "").split(/(<[^>]+>)/g);
  let insideCodeDepth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok) continue;
    if (tok.startsWith("<")) {
      if (/^<(?:code|pre)\b/i.test(tok) && !tok.endsWith("/>")) {
        insideCodeDepth++;
      } else if (/^<\/(?:code|pre)>/i.test(tok)) {
        insideCodeDepth = Math.max(0, insideCodeDepth - 1);
      }
      continue;
    }
    if (insideCodeDepth === 0) {
      tokens[i] = transformFn(tok);
    }
  }
  return tokens.join("");
}

export function decorateCitations(html) {
  return mapSafeHtmlTextNodes(html, (text) =>
    text.replace(/《([^《》<>\n]{2,64})》/g, (_, docTitle) => {
      return '<span class="dm-doc-cite">《' + docTitle + "》</span>";
    })
  );
}

export function decorateStatusChips(html) {
  let result = String(html || "");
  result = result.replace(/<strong>[^<]{1,20}<\/strong>/g, (match) => {
    for (let i = 0; i < STATUS_BADGE_PATTERNS.length; i++) {
      const rule = STATUS_BADGE_PATTERNS[i];
      const m = rule.re.exec(match);
      if (m) {
        return '<span class="dm-status-chip ' + rule.cls + '">' + m[1] + "</span>";
      }
    }
    return match;
  });
  return result;
}

export function decorateDelivery(html) {
  return String(html || "")
    .replace(
      /<p class="dm-p">更新摘要[：:]\s*([\s\S]*?)<\/p>/g,
      '<div class="dm-delivery-summary"><span class="dm-delivery-summary-tag">更新摘要</span><span class="dm-delivery-summary-text">$1</span></div>'
    )
    .replace(
      /<div class="dm-kv"><span class="dm-kv-label[^"]*">更新摘要<\/span><span class="dm-kv-val">([\s\S]*?)<\/span><\/div>/g,
      '<div class="dm-delivery-summary"><span class="dm-delivery-summary-tag">更新摘要</span><span class="dm-delivery-summary-text">$1</span></div>'
    )
    .replace(
      /<div class="dm-subhead">((?:<span class="dm-doc-cite">)?《[^》]+》(?:<\/span>)?[^<]*)<\/div>/g,
      '<div class="dm-delivery-lib-head"><span class="dm-delivery-lib-pill">$1</span></div>'
    );
}

export function applyDecorators(html, config = {}) {
  let out = String(html || "");
  if (config === false) return out;
  const opts = typeof config === "object" && config !== null ? config : {};
  if (opts.statusChips !== false) {
    out = decorateStatusChips(out);
  }
  if (opts.citations !== false) {
    out = decorateCitations(out);
  }
  if (opts.delivery) {
    out = decorateDelivery(out);
  }
  return out;
}

/* ---- Knowledge Base Code-Fence Structure Detector ---- */
const KB_LIB_ORDER = ["semantic", "fields", "analysis", "judgment"];
const KB_SEMANTIC_H2_RE = /^(?:主题信息|主题的适用数据范围|主题规则描述|其他描述)(?:$|[\s：:（(])/;
const KB_JUDGMENT_H2_RE =
  /^(?:主题研判概述|A_台账问题|B_时间问题|C_系统问题|D_第三方问题|需要整改|无需整改|无法整改|责任归属判定|补充说明与核实材料)(?:$|[\s：:（(])/;
const KB_ANALYSIS_H2_RE =
  /^(?:原始条件|上游筛选前提(?:与共用条件)?|规则之间的关系|规则组合关系|规则与字段对应|结合明细的核验方法)(?:$|[\s：:（(])|^第\s*\d+\s*条规则(?:$|[\s：:（(])/;
const KB_FIELDS_REF_H2_RE = /^其他参考字段(?:$|[\s：:（(])/;

const KB_SEMANTIC_KV_STRONG_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:全局数据筛选范围|规则专属筛选范围|全局剔除范围|规则专属剔除范围|判定规则)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;
const KB_SEMANTIC_KV_STD_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:主题概述|筛查频次|取数时间范围)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;
const KB_JUDGMENT_KV_STRONG_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:适用情形|核实材料|A_台账问题|B_时间问题|C_系统问题|D_第三方问题)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;
const KB_JUDGMENT_KV_STD_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:判断依据|无异常)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;
const KB_ANALYSIS_KV_STRONG_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:参与字段|当前执行条件|出处说明)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;
const KB_ANALYSIS_KV_STD_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:例外情形|空值处理|规则组合关系)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;
const KB_FIELDS_KV_STRONG_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:含义|业务含义|分析作用|解读边界)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;
const KB_FIELDS_KV_STD_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:常见取值|仅作定位参考)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;

const KB_HEADING_SKIP_META_RE =
  /^(?:[-*•]\s+)?(?:\*\*)?(?:更新摘要|一句话摘要|修改摘要|实际变化|规范检查|核对结论)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?)/;
const KB_HEADING_EXPLICIT_LINE_RE =
  /^(?:#{2,6}\s+.+|\*\*[^*]+\*\*\s*[：:]?$|(?:[-*•]\s+)?(?:\*\*)?(?:适用知识库|目标知识库|知识库)(?:\*\*\s*[：:]|\s*[：:](?:\*\*)?).+|《[^》]+》\s*[：:]?$)/;
const KB_HEADING_LIB_MATCHERS = [
  { lib: "semantic", re: /语义化?规则库?/ },
  { lib: "fields", re: /字段含义库?/ },
  { lib: "analysis", re: /分析规则库?/ },
  { lib: "judgment", re: /研判规则库?/ }
];

export function kbLibToDeliveryTitle(libKey) {
  if (libKey === "semantic") return "《语义化规则库》";
  if (libKey === "fields") return "《字段含义库》";
  if (libKey === "analysis") return "《分析规则库》";
  if (libKey === "judgment") return "《研判规则库》";
  return "知识库正文";
}

export function isKnownDeliveryLibTitle(title) {
  return (
    title === "《语义化规则库》" ||
    title === "《字段含义库》" ||
    title === "《分析规则库》" ||
    title === "《研判规则库》"
  );
}

export function scoreKbBodyStructure(innerText) {
  const scores = { semantic: 0, fields: 0, analysis: 0, judgment: 0 };
  const lines = String(innerText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  let inFence = false;
  let pendingFieldH2 = false;
  let fieldH2Awarded = false;

  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (!s) continue;
    if (/^```/.test(s)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const h2m = /^##\s+(.+?)\s*$/.exec(s);
    if (h2m) {
      const cleanTitle = h2m[1].trim().replace(/^【(.+)】$/, "$1").trim();
      if (KB_SEMANTIC_H2_RE.test(cleanTitle)) {
        scores.semantic += 5;
        pendingFieldH2 = false;
        fieldH2Awarded = false;
      } else if (KB_JUDGMENT_H2_RE.test(cleanTitle)) {
        scores.judgment += 5;
        pendingFieldH2 = false;
        fieldH2Awarded = false;
      } else if (KB_ANALYSIS_H2_RE.test(cleanTitle)) {
        scores.analysis += 5;
        pendingFieldH2 = false;
        fieldH2Awarded = false;
      } else if (KB_FIELDS_REF_H2_RE.test(cleanTitle)) {
        scores.fields += 5;
        pendingFieldH2 = false;
        fieldH2Awarded = false;
      } else {
        pendingFieldH2 = true;
        fieldH2Awarded = false;
      }
      continue;
    }

    if (KB_SEMANTIC_KV_STRONG_RE.test(s)) scores.semantic += 3;
    else if (KB_SEMANTIC_KV_STD_RE.test(s)) scores.semantic += 2;
    else if (KB_JUDGMENT_KV_STRONG_RE.test(s)) scores.judgment += 3;
    else if (KB_JUDGMENT_KV_STD_RE.test(s)) scores.judgment += 2;
    else if (KB_ANALYSIS_KV_STRONG_RE.test(s)) scores.analysis += 3;
    else if (KB_ANALYSIS_KV_STD_RE.test(s)) scores.analysis += 2;
    else if (KB_FIELDS_KV_STRONG_RE.test(s)) {
      scores.fields += 3;
      if (pendingFieldH2 && !fieldH2Awarded) {
        scores.fields += 3;
        fieldH2Awarded = true;
      }
    } else if (KB_FIELDS_KV_STD_RE.test(s)) {
      scores.fields += 2;
    }
  }

  let bestLib = null;
  let bestScore = 0;
  let secondScore = 0;
  for (let j = 0; j < KB_LIB_ORDER.length; j++) {
    const lk = KB_LIB_ORDER[j];
    const sc = scores[lk];
    if (sc > bestScore) {
      secondScore = bestScore;
      bestScore = sc;
      bestLib = lk;
    } else if (sc > secondScore) {
      secondScore = sc;
    }
  }
  return { bestLib, bestScore, secondScore, scores };
}

export function detectKbHeadingLib(prevProse) {
  const rawLines = String(prevProse || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  let lines = rawLines.map((l) => l.trim()).filter(Boolean);
  if (lines.length > 10) lines = lines.slice(lines.length - 10);

  for (let k = lines.length - 1; k >= 0; k--) {
    const line = lines[k];
    if (KB_HEADING_SKIP_META_RE.test(line)) continue;
    if (!KB_HEADING_EXPLICIT_LINE_RE.test(line)) continue;
    const matched = [];
    for (let m = 0; m < KB_HEADING_LIB_MATCHERS.length; m++) {
      if (KB_HEADING_LIB_MATCHERS[m].re.test(line)) {
        matched.push(KB_HEADING_LIB_MATCHERS[m].lib);
      }
    }
    return matched.length === 1 ? matched[0] : null;
  }
  return null;
}

export function inferCodeBlockLabel(codeStr) {
  const bodyScore = scoreKbBodyStructure(codeStr);
  if (bodyScore.bestLib && bodyScore.bestScore >= 3 && bodyScore.bestScore > bodyScore.secondScore) {
    return kbLibToDeliveryTitle(bodyScore.bestLib) + "内容";
  }
  return "完整内容";
}

export function inferCodeDeliveryTitle(prevProse, codeText) {
  let inner = String(codeText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (/^\s*```/.test(inner)) {
    inner = inner.replace(/^\s*```[^\n]*\n?/, "").replace(/\n?\s*```\s*$/, "");
  }
  const bodyScore = scoreKbBodyStructure(inner);
  if (bodyScore.bestLib && bodyScore.bestScore >= 5 && bodyScore.bestScore > bodyScore.secondScore) {
    return kbLibToDeliveryTitle(bodyScore.bestLib);
  }
  const headingLib = detectKbHeadingLib(prevProse);
  if (headingLib) return kbLibToDeliveryTitle(headingLib);
  if (bodyScore.bestLib && bodyScore.bestScore >= 3 && bodyScore.bestScore > bodyScore.secondScore) {
    return kbLibToDeliveryTitle(bodyScore.bestLib);
  }
  return "知识库正文";
}
