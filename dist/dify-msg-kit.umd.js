/*! dify-agent-message-kit v1.1.0 | MIT License | Streaming-safe Dify Agent Message Kit */
(function (root, factory) {
  if (typeof define === "function" && define.amd) {
    define([], factory);
  } else if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.DifyMsgKit = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this, function () {
  "use strict";

  /* ---- src/core/escape.js ---- */
/**
 * Strict XSS escaping & safe attribute/URL utilities.
 */

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/\n/g, "&#10;").replace(/\r/g, "");
}

function sanitizeUrl(url) {
  const raw = String(url == null ? "" : url).trim();
  if (!raw) return "";
  // Strip control characters and whitespace tricks like "java\tscript:"
  const normalized = raw.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (
    normalized.startsWith("http://") ||
    normalized.startsWith("https://") ||
    normalized.startsWith("mailto:") ||
    normalized.startsWith("/") ||
    normalized.startsWith("#")
  ) {
    return raw;
  }
  return "";
}

function encodePayload(obj) {
  try {
    return escapeAttr(JSON.stringify(obj));
  } catch (_) {
    return "{}";
  }
}

function decodePayload(str) {
  if (!str) return {};
  try {
    return JSON.parse(str);
  } catch (_) {
    return {};
  }
}

  /* ---- src/core/directives.js ---- */
/**
 * Lightweight explicit directive parser.
 * Supports HTML comment directives such as:
 *   <!-- dm:collapse open="false" title="完整审核报告" -->
 *   <!-- dm:verdict status="reject" tags="回单规范性,佐证材料" -->
 *   <!-- dm:draft actions="copy,fill-draft,precheck-draft" tone="danger" -->
 *   <!-- dm:checklist label="已核实" tone="warning" -->
 *   <!-- dm:metrics cols="4" -->
 *   <!-- dm:callout tone="conflict" title="口径冲突" -->
 *   <!-- dm:block type="scenario-cards" title="历史相似场景参考" -->
 */

const DIRECTIVE_LINE_RE = /^<!--\s*dm:([a-zA-Z][a-zA-Z0-9_-]*)([\s\S]*?)-->$/;
const ATTR_PAIR_RE = /([a-zA-Z][a-zA-Z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/g;

const DIRECTIVE_ALIAS_TO_BLOCK = {
  collapse: "collapsible-report",
  "collapsible-report": "collapsible-report",
  verdict: "verdict-banner",
  "verdict-banner": "verdict-banner",
  metrics: "metric-grid",
  "metric-grid": "metric-grid",
  scenarios: "scenario-cards",
  "scenario-cards": "scenario-cards",
  checklist: "checklist-card",
  "checklist-card": "checklist-card",
  draft: "draft-card",
  "draft-card": "draft-card",
  section: "sem-section",
  "sem-section": "sem-section",
  callout: "callout",
  process: "process-timeline",
  "process-timeline": "process-timeline",
  citations: "citation-chips",
  "citation-chips": "citation-chips",
  timeline: "dual-timeline",
  "dual-timeline": "dual-timeline",
  block: ""
};

function parseAttrValue(raw) {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?\d+$/.test(raw)) return Number(raw);
  return raw;
}

function parseDirectiveLine(line) {
  const trimmed = String(line || "").trim();
  const match = DIRECTIVE_LINE_RE.exec(trimmed);
  if (!match) return null;

  const directiveName = match[1].toLowerCase();
  const attrStr = match[2] || "";
  const attrs = {};
  ATTR_PAIR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_PAIR_RE.exec(attrStr)) !== null) {
    const key = m[1];
    const val = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
    attrs[key] = parseAttrValue(val);
  }

  let blockType = DIRECTIVE_ALIAS_TO_BLOCK[directiveName];
  if (directiveName === "block") {
    blockType = typeof attrs.type === "string" ? attrs.type.trim() : "";
  }
  if (blockType === undefined) return null;

  // Normalize convenient shorthand attributes
  const normalized = Object.assign({}, attrs);
  if (typeof normalized.open === "boolean" && normalized.defaultOpen === undefined) {
    normalized.defaultOpen = normalized.open;
  }
  if (typeof normalized.actions === "string") {
    normalized.actions = normalized.actions
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (typeof normalized.tags === "string") {
    normalized.tags = normalized.tags
      .split(/[,，、]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return {
    name: directiveName,
    blockType: blockType || "",
    props: normalized
  };
}

function stripKnownHiddenComments(text) {
  return String(text || "").replace(/<!--\s*KB_TOOL_METRICS:[\s\S]*?-->/g, "");
}

  /* ---- src/core/decorators.js ---- */
/**
 * Block #10 core utilities: Inline decorators & KB delivery structure helpers.
 * - 《制度文件名》 policy citation chips
 * - Inline status badges (已触发 / 未触发 / 通过 / 驳回 / 一致 / 不一致 / 无法判定 / 符合发布条件 ...)
 * - Field chips (参与字段 / 涉及字段 / 核查字段 / 缺失字段)
 * - KB delivery summary bar & library header badge
 */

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

function stripKvQualifiers(label) {
  return String(label || "")
    .replace(/\*\*/g, "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .trim();
}

function renderFieldChips(label, valText, fallbackRender, esc = escapeHtml) {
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

function decorateCitations(html) {
  return mapSafeHtmlTextNodes(html, (text) =>
    text.replace(/《([^《》<>\n]{2,64})》/g, (_, docTitle) => {
      return '<span class="dm-doc-cite">《' + docTitle + "》</span>";
    })
  );
}

function decorateStatusChips(html) {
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

function decorateDelivery(html) {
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

function applyDecorators(html, config = {}) {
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

function kbLibToDeliveryTitle(libKey) {
  if (libKey === "semantic") return "《语义化规则库》";
  if (libKey === "fields") return "《字段含义库》";
  if (libKey === "analysis") return "《分析规则库》";
  if (libKey === "judgment") return "《研判规则库》";
  return "知识库正文";
}

function isKnownDeliveryLibTitle(title) {
  return (
    title === "《语义化规则库》" ||
    title === "《字段含义库》" ||
    title === "《分析规则库》" ||
    title === "《研判规则库》"
  );
}

function scoreKbBodyStructure(innerText) {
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

function detectKbHeadingLib(prevProse) {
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

function inferCodeBlockLabel(codeStr) {
  const bodyScore = scoreKbBodyStructure(codeStr);
  if (bodyScore.bestLib && bodyScore.bestScore >= 3 && bodyScore.bestScore > bodyScore.secondScore) {
    return kbLibToDeliveryTitle(bodyScore.bestLib) + "内容";
  }
  return "完整内容";
}

function inferCodeDeliveryTitle(prevProse, codeText) {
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

  /* ---- src/core/emphasis.js ---- */
/**
 * Safe HTML key-phrase auto-emphasis for special reminders & supplementary info boxes.
 * Operates strictly on text segments OUTSIDE HTML tags and OUTSIDE existing <strong>/<b>/<code>
 * elements so it never corrupts attributes or double-wraps existing markdown bolding.
 */

const KEY_NOTICE_PATTERNS = [
  // Date ranges (e.g. 2025-11-04至2026-05-06, 2025-11-04 ~ 2026-05-06)
  /\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?\s*(?:至|~|～|到|—)\s*\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?/g,
  // Standalone ISO or Chinese dates
  /\d{4}-\d{1,2}-\d{1,2}|\d{4}年\d{1,2}月\d{1,2}日/g,
  // Durations / thresholds (e.g. 183天, 满6个月, 6个月零2天, 182天)
  /(?:满|超|超过|共|计)?\d+(?:\.\d+)?\s*(?:个?月(?:零\d+天)?|天|工作日|小时|年)/g,
  // Optional/non-mandatory disclaimers & critical audit statuses
  /可选补充项|并非必须提供|非必须提供|非必须项|不影响生成原因说明|客观不可得|应补关键项|体外循环|时间倒挂|事实冲突|伪整改/g,
  // Concrete evidence / material names (bounded length; leading action verbs stripped below)
  /[\u4e00-\u9fa5A-Za-z0-9]{2,18}(?:归档记录截图|办结页面截图|办结截图|页面截图|记录截图|系统截图|说明材料|证明材料|申请材料|交接记录|审批记录|盘点记录|关闭记录|书面申请|现场照片|佐证材料|凭证)/g
];

const LEAD_VERB_RE =
  /^(?:可参考留存|建议参考留存|建议核对并留存|建议留存|参考留存|建议补充|请重点核对|重点核对|可参考|请核对|留存|补充|提供|核对|上传|附上|保存|以及|并|及|和|与|或)+/;

function emphasizePlainSegment(text) {
  if (!text || !text.trim()) return text;
  // Collect non-overlapping match intervals across all patterns (earlier patterns take precedence)
  const ranges = [];
  for (let p = 0; p < KEY_NOTICE_PATTERNS.length; p++) {
    const re = new RegExp(KEY_NOTICE_PATTERNS[p].source, "g");
    let m;
    while ((m = re.exec(text)) !== null) {
      let start = m.index;
      const end = start + m[0].length;
      if (end <= start) {
        re.lastIndex++;
        continue;
      }
      // For material-name pattern (last), strip leading action/conjunction verbs cleanly
      if (p === KEY_NOTICE_PATTERNS.length - 1) {
        const leadM = LEAD_VERB_RE.exec(m[0]);
        if (leadM) {
          start += leadM[0].length;
        }
        if (end - start < 3) continue;
      }
      const overlaps = ranges.some((r) => !(end <= r.start || start >= r.end));
      if (!overlaps) {
        ranges.push({ start, end });
      }
    }
  }
  if (ranges.length === 0) return text;
  ranges.sort((a, b) => a.start - b.start);

  let out = "";
  let cursor = 0;
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    out += text.slice(cursor, r.start);
    out += '<strong class="dm-key-em">' + text.slice(r.start, r.end) + "</strong>";
    cursor = r.end;
  }
  out += text.slice(cursor);
  return out;
}

function emphasizeKeyNoticeHtml(html) {
  const src = String(html || "");
  if (!src) return src;

  const tokens = src.split(/(<[^>]+>)/g);
  let strongDepth = 0;
  let codeDepth = 0;
  let out = "";

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok) continue;
    if (tok.startsWith("<")) {
      const lower = tok.toLowerCase();
      if (/^<(?:strong|b)(?:\s|>)/.test(lower)) strongDepth++;
      else if (/^<\/(?:strong|b)>/.test(lower)) strongDepth = Math.max(0, strongDepth - 1);
      else if (/^<(?:code|pre|a|span\s+class="dm-status-chip)(?:\s|>)/.test(lower)) codeDepth++;
      else if (/^<\/(?:code|pre|a)>/.test(lower)) codeDepth = Math.max(0, codeDepth - 1);
      else if (codeDepth > 0 && /^<\/span>/.test(lower)) codeDepth = Math.max(0, codeDepth - 1);
      out += tok;
    } else if (strongDepth === 0 && codeDepth === 0) {
      out += emphasizePlainSegment(tok);
    } else {
      out += tok;
    }
  }
  return out;
}

  /* ---- src/core/markdown.js ---- */
/**
 * Streaming-safe structured Markdown renderer with strict XSS escaping.
 * Handles unclosed fences, partial GFM tables, nested lists, KV blocks,
 * subrules, blockquotes, and inline formatting cleanly.
 */


const KV_BASE_NAMES =
  "含义|业务含义|分析作用|分析用途|解读边界|使用边界|参与字段|涉及字段|核查字段|缺失字段|待补字段|关键字段|比对字段|" +
  "当前执行条件|执行条件|触发条件|判定条件|责任划分|责任归属|" +
  "规则组合关系|规则组合说明|上游筛选前提|共用口径|通用读取口径|" +
  "出处说明|核验流程|核验步骤|核验要点|核验方法|适用前提|适用范围|" +
  "排除条件|例外情形|诊断范围|诊断条件|注意事项|说明|补充说明|" +
  "业务补充口径|判定口径|佐证要求|条件①|条件②|条件③|" +
  "供电公司责任|营服中心责任|系统运维或平台责任|用户或第三方责任|共同责任|无责任|" +
  "常见取值|空值处理|适用情形|判断依据|核实材料|仅作定位参考|" +
  "A_台账问题|B_时间问题|C_系统问题|D_第三方问题|无异常|" +
  "发布就绪判定|评测结论|一致性结论|三方逻辑核对|逻辑一致性分析|偏差定位与修正方向|" +
  "审核结论|审核结果|审核内容类型|审核维度|涉及维度|核心问题|退回原因|命中规则|更新摘要";

const KV_LINE_REGEX = new RegExp(
  "^(?:\\*\\*)?((" +
    KV_BASE_NAMES +
    ")(?:[（(][^）)\\n]{1,36}[）)])?)(?:\\*\\*)?\\s*[：:]\\s*(.*)$"
);

const PLAIN_KV_PREFIX_REGEX =
  /^(?:\*\*)?(原来规则|原始规则|稽查主题原始规则|现在写法|当前版本|既有口径|整体结论|结论|现状|依据解读|政策依据|制度依据|问题分类依据|是否需要整改依据|问题描述情况|研判结论|整改路径|优化方案|案例总结|发布就绪判定|评测结论|一致性结论|原工单原因说明|一致性原因说明|三方逻辑核对|逻辑一致性分析|偏差定位与修正方向|问题|主要问题|不足|重点不足|原因|风险|冲突|冲突点|分歧|影响|修改建议|建议|优化建议|参考建议|推荐方案|建议方案|处理建议|改进建议|方案\s*[A-Za-z0-9一二三]+|需要您确认|待确认|需要您定|请确认|保留|补充提醒|提示|格式提醒|审核结论|审核结果|审核内容类型|核心问题|退回原因|核查依据|处理建议|更新摘要)(?:\*\*)?\s*[：:]\s*(.+)$/;

const TABLE_DELIM_REGEX = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;
const SINGLE_COL_DELIM_REGEX = /^\s*\|:?-{2,}:?\|\s*$/;
const SUBRULE_LINE_REGEX = /^(?:\*\*)?(?:第\s*(\d+)\s*条规则|规则\s*(\d+))(?:\*\*)?\s*[：:]\s*(.+?)(?:\*\*)?$/;

function trimBlankBounds(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && String(lines[start] || "").trim() === "") start++;
  while (end > start && String(lines[end - 1] || "").trim() === "") end--;
  return lines.slice(start, end).join("\n");
}

function stripHeadingBrackets(title) {
  const t = String(title || "").trim();
  const m = /^【([^】]+)】$/.exec(t);
  return m ? m[1].trim() : t;
}

function getLineIndent(line) {
  const m = /^([ \t]*)/.exec(String(line || ""));
  return m ? m[1].replace(/\t/g, "  ").length : 0;
}

function dedentBlockLines(lines) {
  let minIndent = Infinity;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const ind = getLineIndent(lines[i]);
    if (ind < minIndent) minIndent = ind;
  }
  const cutCols = minIndent === Infinity ? 0 : minIndent;
  return lines.map((ln) => {
    if (!ln.trim()) return "";
    const expanded = ln.replace(/^\t+/, (tabs) => "  ".repeat(tabs.length));
    const cut = Math.min(cutCols, getLineIndent(expanded));
    return expanded.slice(cut);
  });
}

function getKvLabelTone(label) {
  const base = stripKvQualifiers(label);
  if (
    /^(?:问题|主要问题|核心问题|不足|重点不足|原因|退回原因|冲突|冲突点|分歧|口径分歧|风险|风险提醒|影响|矛盾|异常|告警|不一致|缺失字段)$/.test(base) ||
    /实际会出现|但实际/.test(base)
  ) {
    return "tone-rose";
  }
  if (/^(?:需要您定|需要您确认|待您确认|待确认|请确认|确认项|需确认|提问|待拍板|解读边界|使用边界|注意事项|例外情形|排除条件|偏差定位与修正方向|待补字段)/.test(base)) {
    return "tone-amber";
  }
  if (/^(?:格式提醒|格式提示|补充提醒|提示|轻提示|温馨提示|操作提示|下一步|责任划分|责任归属|供电公司责任|营服中心责任|共同责任|发布就绪判定|评测结论|一致性结论)$/.test(base)) {
    return "tone-indigo";
  }
  if (base === "系统运维或平台责任") return "tone-violet";
  if (base === "用户或第三方责任") return "tone-orange";
  if (/^(?:更新后的内容|最终结果|交付结果|已完成|已确认|保留|无责任|更新摘要)$/.test(base)) return "tone-emerald";
  if (
    /^(?:现在写法|当前版本|既有口径|分析作用|分析用途|参与字段|涉及字段|核查字段|修改建议|建议|优化建议|参考建议|推荐方案|建议方案|处理建议|改进建议|三方逻辑核对|逻辑一致性分析)$/.test(base) ||
    /^方案\s*[A-Za-z0-9一二三]+$/.test(base)
  ) {
    return "tone-sky";
  }
  if (/^(?:含义|业务含义|当前执行条件|执行条件|触发条件|判定条件|核验流程|核验步骤|核验要点|核验方法|业务补充口径|判定口径|条件①|条件②|条件③|判断依据|依据解读|核查依据|问题分类依据|是否需要整改依据|审核内容类型|审核维度|涉及维度)$/.test(base)) {
    return "tone-brand";
  }
  return "tone-slate";
}

function isTableDelimiter(line) {
  const t = String(line || "").trim();
  return TABLE_DELIM_REGEX.test(t) || SINGLE_COL_DELIM_REGEX.test(t);
}

function splitTableCells(line) {
  let t = String(line || "").trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|")) t = t.slice(0, -1);
  return t.split("|").map((c) => c.trim());
}

function parseTableAlignments(delimLine) {
  return splitTableCells(delimLine).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    return "left";
  });
}

function isBlockBoundary(line, nextLine) {
  const t = String(line || "").trim();
  if (!t) return true;
  if (/^```/.test(t)) return true;
  if (/^(?:[-*_]\s*){3,}$/.test(t)) return true;
  if (/^#{1,6}\s+/.test(t)) return true;
  if (/^>\s?/.test(t)) return true;
  if (/^[-*•]\s+/.test(t)) return true;
  if (/^\d+[.、．]\s+/.test(t)) return true;
  if (SUBRULE_LINE_REGEX.test(t)) return true;
  if (KV_LINE_REGEX.test(t)) return true;
  if (t.includes("|") && nextLine != null && isTableDelimiter(nextLine)) return true;
  return false;
}

function parseBulletKv(itemText) {
  const normalized = String(itemText || "")
    .trim()
    .replace(/^\*\*([^*：:\n]{1,28})\*\*\s*([：:])/, "$1$2");
  const m = /^([^：:\n]{1,28})\s*[：:]\s*(.+)$/.exec(normalized);
  if (!m) return null;
  const key = m[1].replace(/\*\*/g, "").trim();
  const val = m[2].trim();
  if (!key || !val) return null;
  if (/[。！？；;]/.test(key) || /^https?$/i.test(key)) return null;
  return { key, val };
}

function normalizePlainKvLines(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (/^```/.test(t)) {
      inFence = !inFence;
      out.push(raw);
      continue;
    }
    if (!inFence && t && !t.startsWith("|") && !/^[-*•]\s+/.test(t) && !/^\d+[.、．]\s+/.test(t)) {
      const leadWs = (raw.match(/^([ \t]*)/) || ["", ""])[1];
      const work = t.replace(/^\*\*([^*：:\n]{1,36}[：:])\*\*/, "$1");
      const m = PLAIN_KV_PREFIX_REGEX.exec(work);
      if (m) {
        out.push(leadWs + "- " + m[1].trim() + "：" + m[2].trim());
        continue;
      }
      const sm = /^(?:\*\*)?(方案\s*[A-Za-z0-9一二三]+)(?:\*\*)?\s+(.+)$/.exec(work);
      if (sm) {
        out.push(leadWs + "- " + sm[1].trim() + "：" + sm[2].trim());
        continue;
      }
    }
    out.push(raw);
  }
  return out.join("\n");
}

function renderInlineMarkdown(rawText, esc = escapeHtml) {
  const text = String(rawText == null ? "" : rawText);
  const tokens = [];

  // 1. Protect inline code spans first
  let tokenized = text.replace(/`([^`\n]+)`/g, (_, codeContent) => {
    const idx = tokens.length;
    tokens.push('<code class="dm-code">' + esc(codeContent) + "</code>");
    return "\uE000TOK_" + idx + "\uE001";
  });

  // 2. Protect safe markdown links [label](url) (supports 1-level balanced parens e.g. alert(1) or wiki_(foo))
  tokenized = tokenized.replace(/\[([^\[\]\n]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)\)/g, (_, label, url) => {
    const safe = sanitizeUrl(url);
    const idx = tokens.length;
    if (safe) {
      tokens.push(
        '<a class="dm-link" href="' +
          escapeAttr(safe) +
          '" target="_blank" rel="noopener noreferrer">' +
          esc(label) +
          "</a>"
      );
    } else {
      // Neutralize unsafe javascript:/data: links as plain escaped text
      tokens.push(esc(label));
    }
    return "\uE000TOK_" + idx + "\uE001";
  });

  let escaped = esc(tokenized);

  escaped = escaped
    .replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+?)__/g, "<strong>$1</strong>")
    .replace(/~~([^~\n]+?)~~/g, "<del>$1</del>")
    .replace(/\*([^\s*](?:[^*\n]*?[^\s*])?)\*/g, "<em>$1</em>");

  return escaped.replace(/\uE000TOK_(\d+)\uE001/g, (_, idxStr) => tokens[Number(idxStr)] || "");
}

function splitTopLevelSegments(rawText) {
  const lines = String(rawText || "").replace(/\r\n/g, "\n").split("\n");
  const segs = [];
  let proseBuf = [];
  let codeBuf = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const t = ln.trim();
    if (!inFence && /^```([a-zA-Z0-9_-]*)\s*$/.test(t)) {
      const proseStr = trimBlankBounds(proseBuf);
      if (proseStr) segs.push({ kind: "prose", text: proseStr });
      proseBuf = [];
      codeBuf = [ln];
      inFence = true;
    } else if (inFence) {
      codeBuf.push(ln);
      if (/^```\s*$/.test(t)) {
        segs.push({ kind: "code", text: codeBuf.join("\n"), closed: true });
        codeBuf = [];
        inFence = false;
      }
    } else {
      proseBuf.push(ln);
    }
  }

  if (inFence && codeBuf.length > 0) {
    segs.push({ kind: "code", text: codeBuf.join("\n"), closed: false });
  }
  const tailProse = trimBlankBounds(proseBuf);
  if (tailProse) segs.push({ kind: "prose", text: tailProse });
  return segs;
}

function isSubstantialCodeFence(codeBlockText) {
  const innerLines = String(codeBlockText || "")
    .replace(/^```[^\n]*\n?/, "")
    .replace(/\n?```\s*$/, "")
    .split("\n");
  const joined = innerLines.join("\n");
  return innerLines.length >= 3 || joined.length >= 120 || /(?:稽查主题|主题编号|^##\s+)/m.test(joined);
}

function renderMarkdown(bodyText, esc = escapeHtml, options = {}) {
  const opts = options || {};
  const normalized = String(bodyText || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return "";
  }

  const lines = normalized.split("\n");
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Fenced code block (streaming-safe for unclosed fences)
    const fenceOpen = /^```([a-zA-Z0-9_-]*)\s*$/.exec(trimmed);
    if (fenceOpen) {
      const lang = fenceOpen[1] || "";
      const codeLines = [];
      i++;
      let closed = false;
      while (i < lines.length) {
        if (/^```\s*$/.test(lines[i].trim())) {
          closed = true;
          i++;
          break;
        }
        codeLines.push(lines[i]);
        i++;
      }
      const codeStr = codeLines.join("\n");
      const isLong = codeLines.length > 6 || codeStr.length > 240;
      const langAttr = lang ? ' data-lang="' + escapeAttr(lang) + '"' : "";
      if (opts.collapseLongCode && isLong && closed && !opts.isStreaming) {
        out.push(
          '<details class="dm-code-collapse">' +
            '<summary class="dm-code-summary">查看' +
            esc(inferCodeBlockLabel(codeStr)) +
            "（" +
            codeLines.length +
            " 行 · " +
            codeStr.length +
            " 字）</summary>" +
            '<pre class="dm-pre"' + langAttr + "><code>" +
            esc(codeStr) +
            "</code></pre>" +
            "</details>"
        );
      } else if (!closed || (opts.isStreaming && isLong)) {
        out.push('<pre class="dm-pre dm-pre-streaming"' + langAttr + "><code>" + esc(codeStr) + "</code></pre>");
      } else {
        out.push('<pre class="dm-pre"' + langAttr + "><code>" + esc(codeStr) + "</code></pre>");
      }
      continue;
    }

    // 2. Horizontal rule
    if (/^(?:[-*_]\s*){3,}$/.test(trimmed)) {
      out.push('<hr class="dm-hr" />');
      i++;
      continue;
    }

    // 3. Subheading inside block
    const subMd = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (subMd) {
      out.push(
        '<div class="dm-subhead">' +
          renderInlineMarkdown(stripHeadingBrackets(subMd[2]), esc) +
          "</div>"
      );
      i++;
      continue;
    }

    // 4. GFM Pipe Table (streaming-safe even with 0 body rows or partial row cells)
    if (trimmed.includes("|") && i + 1 < lines.length && isTableDelimiter(lines[i + 1])) {
      const headers = splitTableCells(trimmed);
      const aligns = parseTableAlignments(lines[i + 1]);
      i += 2;
      const bodyRows = [];
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes("|")) break;
        if (/^(?:#{1,6}\s+|```|>\s?)/.test(rowLine)) break;
        bodyRows.push(splitTableCells(rowLine));
        i++;
      }

      const thHtml = headers
        .map((h, colIdx) => {
          const al = aligns[colIdx] || "left";
          return '<th style="text-align:' + al + ';">' + renderInlineMarkdown(h, esc) + "</th>";
        })
        .join("");

      const tbHtml = bodyRows
        .map((row) => {
          const tds = headers
            .map((_, colIdx) => {
              const al = aligns[colIdx] || "left";
              const cell = row[colIdx] != null ? row[colIdx] : "";
              return '<td style="text-align:' + al + ';">' + renderInlineMarkdown(cell, esc) + "</td>";
            })
            .join("");
          return "<tr>" + tds + "</tr>";
        })
        .join("");

      out.push(
        '<div class="dm-table-wrap"><table class="dm-table"><thead><tr>' +
          thHtml +
          "</tr></thead><tbody>" +
          tbHtml +
          "</tbody></table></div>"
      );
      continue;
    }

    // 5. Blockquote (supports GitHub-style callout shorthand > [!WARNING] / > [!TIP] / > [!CAUTION] / > [!NOTE])
    if (/^>\s?/.test(trimmed)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const ghMatch = /^\[!(CAUTION|WARNING|TIP|NOTE|IMPORTANT)\]\s*(.*)$/i.exec(quoteLines[0] || "");
      if (ghMatch) {
        const kind = ghMatch[1].toUpperCase();
        const toneMap = {
          CAUTION: { cls: "tone-conflict", icon: "▲", label: "风险冲突" },
          WARNING: { cls: "tone-question", icon: "?", label: "注意确认" },
          TIP: { cls: "tone-suggestion", icon: "✦", label: "建议" },
          NOTE: { cls: "tone-tip", icon: "i", label: "补充提醒" },
          IMPORTANT: { cls: "tone-tip", icon: "i", label: "重要提示" }
        };
        const meta = toneMap[kind] || toneMap.NOTE;
        const firstRest = ghMatch[2] ? ghMatch[2].trim() : "";
        const restBody = quoteLines.slice(1).join("\n").trim();
        const bodyHtml = restBody ? renderMarkdown(restBody, esc, opts) : "";
        out.push(
          '<div class="dm-callout ' + meta.cls + '">' +
            '<div class="dm-callout-lead">' +
              '<span class="dm-callout-badge"><span class="dm-callout-icon" aria-hidden="true">' + meta.icon + "</span><span>" + esc(meta.label) + "</span></span>" +
              (firstRest ? '<span class="dm-callout-text">' + renderInlineMarkdown(firstRest, esc) + "</span>" : "") +
            "</div>" +
            (bodyHtml ? '<div class="dm-callout-body">' + bodyHtml + "</div>" : "") +
          "</div>"
        );
      } else {
        out.push(
          '<blockquote class="dm-quote">' +
            quoteLines.map((ql) => renderInlineMarkdown(ql, esc)).join("<br />") +
          "</blockquote>"
        );
      }
      continue;
    }

    // 6. Unordered list (supports KV-aligned list & nested indentation)
    if (/^[-*•]\s+/.test(trimmed)) {
      const ulBaseIndent = getLineIndent(raw);
      const ulBlockLines = [];
      let hasNested = false;
      while (i < lines.length) {
        const ulRaw = lines[i];
        const ulTrim = ulRaw.trim();
        if (!ulTrim) {
          const probe = i + 1;
          if (probe < lines.length && lines[probe].trim() !== "" && getLineIndent(lines[probe]) > ulBaseIndent) {
            ulBlockLines.push(ulRaw);
            hasNested = true;
            i++;
            continue;
          }
          break;
        }
        const ulInd = getLineIndent(ulRaw);
        if (ulInd > ulBaseIndent) {
          ulBlockLines.push(ulRaw);
          hasNested = true;
          i++;
          continue;
        }
        if (ulInd === ulBaseIndent && /^[-*•]\s+/.test(ulTrim)) {
          ulBlockLines.push(ulRaw);
          i++;
          continue;
        }
        break;
      }

      if (!hasNested) {
        const rawBullets = ulBlockLines.map((ln) => /^[-*•]\s+(.+)$/.exec(ln.trim())[1]);
        const parsedBullets = rawBullets.map((txt) => ({ raw: txt, kv: parseBulletKv(txt) }));
        const kvHits = parsedBullets.filter((b) => Boolean(b.kv)).length;
        if (opts.kvBullets !== false && kvHits >= 1 && kvHits / parsedBullets.length >= 0.6) {
          out.push(
            '<div class="dm-kv-list">' +
              parsedBullets
                .map((b) => {
                  if (b.kv) {
                    const tone = getKvLabelTone(b.kv.key);
                    const isLongKey = b.kv.key.length > 10 || /[（(]/.test(b.kv.key);
                    return (
                      '<div class="dm-kv' + (isLongKey ? " dm-kv-stacked" : "") + '">' +
                        '<span class="dm-kv-label ' + tone + '">' + esc(b.kv.key) + "</span>" +
                        '<span class="dm-kv-val">' + renderFieldChips(b.kv.key, b.kv.val, renderInlineMarkdown, esc) + "</span>" +
                      "</div>"
                    );
                  }
                  return '<div class="dm-plain-bullet">· ' + renderInlineMarkdown(b.raw, esc) + "</div>";
                })
                .join("") +
            "</div>"
          );
        } else {
          out.push(
            '<ul class="dm-ul">' +
              rawBullets.map((txt) => "<li>" + renderInlineMarkdown(txt, esc) + "</li>").join("") +
            "</ul>"
          );
        }
      } else {
        const nestedGroups = [];
        for (let gi = 0; gi < ulBlockLines.length; gi++) {
          const gl = ulBlockLines[gi];
          const gt = gl.trim();
          if (!gt) {
            if (nestedGroups.length > 0) nestedGroups[nestedGroups.length - 1].childLines.push(gl);
            continue;
          }
          if (getLineIndent(gl) === ulBaseIndent) {
            const gm = /^[-*•]\s+(.+)$/.exec(gt);
            if (gm) {
              nestedGroups.push({ text: gm[1], childLines: [] });
              continue;
            }
          }
          if (nestedGroups.length > 0) nestedGroups[nestedGroups.length - 1].childLines.push(gl);
        }
        const depth = (opts._depth || 0) + 1;
        out.push(
          '<ul class="dm-ul">' +
            nestedGroups
              .map((grp) => {
                let liHtml = renderInlineMarkdown(grp.text, esc);
                const childBody = trimBlankBounds(dedentBlockLines(grp.childLines));
                if (childBody && depth <= 4) {
                  liHtml += '<div class="dm-nested-body">' + renderMarkdown(childBody, esc, Object.assign({}, opts, { _depth: depth })) + "</div>";
                }
                return "<li>" + liHtml + "</li>";
              })
              .join("") +
          "</ul>"
        );
      }
      continue;
    }

    // 7. Ordered list
    const olFirst = /^(\d+)[.、．]\s+(.+)$/.exec(trimmed);
    if (olFirst) {
      const olBaseIndent = getLineIndent(raw);
      const startNum = Number(olFirst[1]);
      const olEntries = [];
      while (i < lines.length) {
        const olRaw = lines[i];
        const olTrim = olRaw.trim();
        if (getLineIndent(olRaw) !== olBaseIndent) break;
        const olMatch = /^(\d+)[.、．]\s+(.+)$/.exec(olTrim);
        if (!olMatch) break;
        const entry = { text: olMatch[2], childLines: [] };
        i++;
        while (i < lines.length) {
          const chRaw = lines[i];
          const chTrim = chRaw.trim();
          if (!chTrim) {
            const chProbe = i + 1;
            if (chProbe < lines.length && lines[chProbe].trim() !== "" && getLineIndent(lines[chProbe]) > olBaseIndent) {
              entry.childLines.push(chRaw);
              i++;
              continue;
            }
            break;
          }
          if (getLineIndent(chRaw) > olBaseIndent) {
            entry.childLines.push(chRaw);
            i++;
            continue;
          }
          break;
        }
        olEntries.push(entry);
        if (i < lines.length && lines[i].trim() === "") {
          const nextProbe = i + 1;
          if (
            nextProbe < lines.length &&
            getLineIndent(lines[nextProbe]) === olBaseIndent &&
            /^\d+[.、．]\s+/.test(lines[nextProbe].trim())
          ) {
            i = nextProbe;
            continue;
          }
          break;
        }
      }
      const olDepth = (opts._depth || 0) + 1;
      const olItemsHtml = olEntries
        .map((ent) => {
          let itemHtml = renderInlineMarkdown(ent.text, esc);
          const childBody = trimBlankBounds(dedentBlockLines(ent.childLines));
          if (childBody && olDepth <= 4) {
            itemHtml += '<div class="dm-nested-body">' + renderMarkdown(childBody, esc, Object.assign({}, opts, { _depth: olDepth })) + "</div>";
          }
          return "<li>" + itemHtml + "</li>";
        })
        .join("");
      const startAttr = startNum > 1 ? ' start="' + startNum + '"' : "";
      out.push('<ol class="dm-ol"' + startAttr + ">" + olItemsHtml + "</ol>");
      continue;
    }

    // 7.5 Subrule heading line (第1条规则：...)
    const subRule = SUBRULE_LINE_REGEX.exec(trimmed);
    if (subRule) {
      const rNum = subRule[1] || subRule[2];
      const rTitle = subRule[3].replace(/\*\*$/, "").trim();
      out.push(
        '<div class="dm-subrule-head">' +
          '<span class="dm-role-badge">规则 ' + esc(rNum) + "</span>" +
          '<span class="dm-subrule-title">' + renderInlineMarkdown(rTitle, esc) + "</span>" +
        "</div>"
      );
      i++;
      continue;
    }

    // 8. Structured Key-Value line
    const kv = KV_LINE_REGEX.exec(trimmed);
    if (kv) {
      const displayKey = kv[1].trim();
      const kvVal = kv[3] != null ? kv[3].trim() : "";
      const kvTone = getKvLabelTone(kv[2] || displayKey);
      if (kvVal) {
        const isLongKey = displayKey.length > 10 || /[（(]/.test(displayKey);
        out.push(
          '<div class="dm-kv' + (isLongKey ? " dm-kv-stacked" : "") + '">' +
            '<span class="dm-kv-label ' + kvTone + '">' + esc(displayKey) + "</span>" +
            '<span class="dm-kv-val">' + renderFieldChips(kv[2] || displayKey, kvVal, renderInlineMarkdown, esc) + "</span>" +
          "</div>"
        );
      } else {
        out.push(
          '<div class="dm-kv dm-kv-header-only">' +
            '<span class="dm-kv-label ' + kvTone + '">' + esc(displayKey) + "</span>" +
          "</div>"
        );
      }
      i++;
      continue;
    }

    // 9. Paragraph
    const paraLines = [];
    while (i < lines.length) {
      const curRaw = lines[i];
      const nextRaw = i + 1 < lines.length ? lines[i + 1] : null;
      if (isBlockBoundary(curRaw, nextRaw)) break;
      paraLines.push(curRaw.trim());
      i++;
    }
    if (paraLines.length > 0) {
      out.push(
        '<p class="dm-p">' +
          paraLines.map((pl) => renderInlineMarkdown(pl, esc)).join("<br />") +
        "</p>"
      );
    } else {
      i++;
    }
  }

  return out.join("");
}

  /* ---- src/core/parser.js ---- */
/**
 * Structural parser for Dify agent replies:
 * - Heading cleaning & glued-heading repair
 * - Directive attachment to sections
 * - Leading thinking/tool process step parsing
 * - Inline callout & trailing guidance extraction
 */



const CIRCLED_NUMS = "①②③④⑤⑥⑦⑧⑨⑩";
const TRAILING_GUIDANCE_REGEX =
  /^(?:您把上面|请按序号|请直接回复|请逐条|确认后我|回复确认后|确认答复后|确认后请|下一步(?:操作)?[：:])/;

function cleanHeadingTitle(raw) {
  let t = String(raw || "").trim();
  t = t.replace(/^\*\*|\*\*$/g, "").trim();
  t = stripHeadingBrackets(t);
  t = t
    .replace(
      /^(?:[一二三四五六七八九十]+[、.．]|[（(][一二三四五六七八九十\d]+[）)]|\d+[.、．\)）]|[①②③④⑤⑥⑦⑧⑨⑩])\s*/,
      ""
    )
    .trim();
  t = t.replace(/^[\s*_◈▲✦✓•·§!→⇄◎\-:：]+/, "").trim();
  return t;
}

function normalizeGluedHeadings(text) {
  const src = stripKnownHiddenComments(text).replace(/\r\n/g, "\n");
  const headingWords =
    "(?:审核结论|完整审核报告|退回建议话术|研判结论|研判与依据详情|问题描述情况|待补充的工单信息|场景甄别确认|信息补充说明|信息补充引导|历史相似场景参考|场景方向引导|场景补充引导|核实信息梳理与确认说明|核实情况确认|核实说明与追问|反馈核对与确认说明|建议补充核实的信息|一段话回单参考模板|为您整理的一段话回单|回单预检结果|整体结论|总体结论|核心结论|优化方案|知识库优化方案|存在的问题|修改建议|规则与口径解析|依据解读|需要您确认|补充提醒|更新后的内容|交付结果|问题描述与原因说明一致性分析|暂未进入工单研判|规则背景与现状梳理|整改路径|案例总结|待确认的工单字段|发布前逻辑一致性评测|异常与核实时间线对照|系统与核实时间线对照|时间线逻辑审核|佐证材料补充建议|为您生成的原因说明|工单异常情况简明说明|缺失信息与闭环风险提示|合理修改建议|已核实与待补条件|重点提醒与问题|待补充的原因说明|完整预检详情)";
  const re = new RegExp("([^\\n#\\s])\\s*(#{2,4}\\s*" + headingWords + ")", "g");
  const lines = src.split("\n");
  const out = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^\s*```/.test(ln)) {
      inFence = !inFence;
      out.push(ln);
      continue;
    }
    if (inFence) {
      out.push(ln);
      continue;
    }
    out.push(ln.replace(re, "$1\n\n$2"));
  }
  return out.join("\n");
}

/* ---- Process Step Parsing ---- */
function stripTrailingDanglingStreamMarks(text) {
  return String(text || "")
    .replace(/(?:\s*\n)?\s*>\s*(?:\*{1,2})?\s*$/, "")
    .replace(/([………。！？；])\s*>\s*$/, "$1")
    .trim();
}

function parseProcessStepLine(rawLine) {
  let s = String(rawLine || "").trim();
  if (!s) return null;
  let isQuoted = false;
  while (/^>\s*/.test(s)) {
    isQuoted = true;
    s = s.replace(/^>\s*/, "").trim();
  }
  s = s.replace(/^[-*•]\s+/, "").trim();
  if (!s) return null;

  const m =
    /^(?:\*\*)?(?:(?:步骤|第)\s*(\d+)\s*[步.·:：]?|([①②③④⑤⑥⑦⑧⑨⑩])|(\d+)\s*[.、·\)）])\s*([^|*：:\n]{2,18}?)(?:\*\*)?\s*[|｜：:]\s*(.+)$/.exec(
      s
    );
  if (m) {
    const numStr = m[1] || m[3] || (m[2] ? String(CIRCLED_NUMS.indexOf(m[2]) + 1) : "");
    return {
      explicit: true,
      quoted: isQuoted,
      num: numStr,
      stage: m[4].replace(/\*\*/g, "").trim(),
      desc: m[5].trim()
    };
  }

  const m2 = /^(?:\*\*)([^|*：:\n]{2,16}?)(?:\*\*)\s*[|｜：:]\s*(.+)$/.exec(s);
  if (m2 && (isQuoted || /^(?:受理|核对|推进|研判|梳理|核查|复核|整理|检索|分析|采纳|续接|盘点|审单|预检)/.test(m2[1]))) {
    return {
      explicit: true,
      quoted: isQuoted,
      num: "",
      stage: m2[1].trim(),
      desc: m2[2].trim()
    };
  }
  return null;
}

function inferProcessStageTitle(text, idx) {
  const s = String(text || "");
  if (/采纳.*意见|重新研判|干预/.test(s)) return "采纳意见并研判";
  if (/续接|继续.*研判/.test(s)) return "续接工单研判";
  if (/已收到.*(?:工单|待测)|受理/.test(s)) return "受理与规则核对";
  if (/已收到.*(?:需求|要求|修改|新建|整理|案例|问题|咨询)/.test(s)) return "受理与现状核查";
  if (/问题描述已核对|规则核对完成|规则触发情况已核对|推进工单研判/.test(s)) return "推进工单研判";
  if (/检索.*相似|历史.*案例|相似场景/.test(s)) return "检索历史相似场景";
  if (/审核|核验|回单质量|佐证/.test(s)) return "审核与要点核验";
  if (/工单研判已|初步结论|梳理.*现状|核实.*依据|政策依据|管理制度/.test(s)) return "梳理现状与核查依据";
  if (/已整理.*完成|复核|校准|继续.*整理/.test(s)) return "核对与校准";
  return "处理进展 " + (idx + 1);
}

function normCompare(s) {
  return String(s || "")
    .replace(/[\s，,。\.：:；;、|｜“”"'‘’（）()\[\]【】…\-—_]+/g, "")
    .toLowerCase();
}

function appendDedupedStep(steps, stepObj) {
  if (!stepObj || !String(stepObj.desc || "").trim()) return;
  for (let i = steps.length - 1; i >= 0; i--) {
    const prev = steps[i];
    const d1 = normCompare(prev.desc);
    const d2 = normCompare(stepObj.desc);
    const s1 = normCompare(prev.stage);
    const s2 = normCompare(stepObj.stage);
    const minLen = Math.min(d1.length, d2.length);
    const dup =
      d1 === d2 ||
      (minLen >= 10 && (d1.startsWith(d2) || d2.startsWith(d1))) ||
      (s1 && s2 && s1 === s2 && (i === steps.length - 1 || (minLen >= 8 && d1.slice(0, 8) === d2.slice(0, 8))));
    if (dup) {
      if (String(stepObj.desc).length >= String(prev.desc).length) {
        prev.desc = stepObj.desc;
        if (stepObj.explicit) {
          prev.stage = stepObj.stage;
          prev.explicit = true;
        }
      }
      return;
    }
  }
  steps.push(stepObj);
}

function parseProcessSteps(rawText) {
  const normalized = stripTrailingDanglingStreamMarks(
    stripKnownHiddenComments(rawText)
      .replace(/\r\n/g, "\n")
      .replace(/([^\n])\s*(>\s*\*\*[①②③④⑤⑥⑦⑧⑨⑩\d])/g, "$1\n$2")
  );
  if (!normalized) return [];
  const lines = normalized.split("\n");
  const steps = [];
  let buf = [];

  function flushBuf() {
    const joined = buf.join(" ").trim();
    buf = [];
    if (!joined) return;
    const clean = stripTrailingDanglingStreamMarks(joined.replace(/^>\s*/gm, "").trim());
    if (!clean) return;
    appendDedupedStep(steps, {
      explicit: false,
      num: String(steps.length + 1),
      stage: inferProcessStageTitle(clean, steps.length),
      desc: clean
    });
  }

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    if (!ln) {
      flushBuf();
      continue;
    }
    if (/^>\s*(?:\*{1,2})?$/.test(ln)) continue;
    const parsed = parseProcessStepLine(ln);
    if (parsed) {
      flushBuf();
      appendDedupedStep(steps, {
        explicit: true,
        num: parsed.num || String(steps.length + 1),
        stage: parsed.stage,
        desc: stripTrailingDanglingStreamMarks(parsed.desc)
      });
    } else {
      buf.push(ln);
    }
  }
  flushBuf();
  for (let k = 0; k < steps.length; k++) {
    steps[k].num = String(k + 1);
  }
  return steps;
}

function looksLikeProcessProgressText(text) {
  const raw = stripTrailingDanglingStreamMarks(text);
  if (!raw) return false;
  const steps = parseProcessSteps(raw);
  if (steps.length > 0 && steps.some((st) => st.explicit)) return true;
  return /(?:^|\n)(?:>\s*)?(?:\*\*)?(?:已收到|好的[，,]|收到[，,。]|我先|先为您|先盘点|盘点到|问题描述已核对|规则核对完成|工单研判已|初稿已出|正在为您|我先为您|接下来|下面开始|下面为您|正在检索|正在核验|《[^》]+》已(?:整理|核对|完成|符合))/.test(
    raw
  );
}

/* ---- Section & Directive Parsing ---- */
function matchSectionHeading(trimmedLine, matcherFn) {
  // 1. Markdown heading # .. #### (top-level section headings)
  const hm = /^(#{1,3})\s+(.+)$/.exec(trimmedLine);
  if (hm) {
    const title = cleanHeadingTitle(hm[2]);
    const matched = matcherFn ? matcherFn(title) : null;
    return {
      level: hm[1].length,
      rawHeading: trimmedLine,
      title,
      matched
    };
  }
  // 2. Standalone bold heading **审核结论** if matched by preset
  const bm = /^\*\*([^*:\n]{2,28})\*\*[：:]?$/.exec(trimmedLine);
  if (bm && matcherFn) {
    const title = cleanHeadingTitle(bm[1]);
    const matched = matcherFn(title);
    if (matched) {
      return {
        level: 3,
        rawHeading: trimmedLine,
        title,
        matched
      };
    }
  }
  return null;
}

/**
 * Splits a normalized markdown message into:
 * - preamble: leading text before the first top-level section or directive block
 * - sections: ordered list of { title, level, body, directive, matched, startLine, endLine, isLast }
 */
function parseMessageSections(normalizedText, presetMatcher) {
  const lines = String(normalizedText || "").replace(/\r\n/g, "\n").split("\n");
  const markers = [];
  let inFence = false;
  let pendingDirective = null;
  let pendingDirectiveLine = -1;

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^```/.test(t)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    if (!t) continue;

    const dir = parseDirectiveLine(t);
    if (dir) {
      // If a previous directive was not attached to a heading, flush it as a standalone directive section
      if (pendingDirective) {
        markers.push({
          lineIdx: pendingDirectiveLine,
          contentStart: pendingDirectiveLine + 1,
          level: 3,
          title: pendingDirective.props.title || "",
          directive: pendingDirective,
          matched: null
        });
      }
      pendingDirective = dir;
      pendingDirectiveLine = i;
      continue;
    }

    const heading = matchSectionHeading(t, presetMatcher);
    if (heading && (heading.matched || heading.level <= 3)) {
      markers.push({
        lineIdx: pendingDirective ? pendingDirectiveLine : i,
        contentStart: i + 1,
        level: heading.level,
        title: (pendingDirective && pendingDirective.props.title) || heading.title,
        rawTitle: heading.title,
        directive: pendingDirective,
        matched: heading.matched
      });
      pendingDirective = null;
      pendingDirectiveLine = -1;
      continue;
    }

    // Non-heading line encountered right after a directive -> standalone directive section!
    if (pendingDirective) {
      markers.push({
        lineIdx: pendingDirectiveLine,
        contentStart: pendingDirectiveLine + 1,
        level: 3,
        title: pendingDirective.props.title || "",
        rawTitle: pendingDirective.props.title || "",
        directive: pendingDirective,
        matched: null
      });
      pendingDirective = null;
      pendingDirectiveLine = -1;
    }
  }

  // Trailing standalone directive at end of document
  if (pendingDirective) {
    markers.push({
      lineIdx: pendingDirectiveLine,
      contentStart: pendingDirectiveLine + 1,
      level: 3,
      title: pendingDirective.props.title || "",
      rawTitle: pendingDirective.props.title || "",
      directive: pendingDirective,
      matched: null
    });
  }

  if (markers.length === 0) {
    return {
      preamble: trimBlankBounds(lines),
      sections: []
    };
  }

  const preamble = trimBlankBounds(lines.slice(0, markers[0].lineIdx));
  const sections = markers.map((mk, idx) => {
    const endLine = idx + 1 < markers.length ? markers[idx + 1].lineIdx : lines.length;
    const body = trimBlankBounds(lines.slice(mk.contentStart, endLine));
    return {
      index: idx,
      level: mk.level,
      title: mk.title,
      rawTitle: mk.rawTitle || mk.title,
      body,
      directive: mk.directive,
      matched: mk.matched,
      isLast: idx === markers.length - 1
    };
  });

  return { preamble, sections };
}

/* ---- Inline Callout & Tip Helpers ---- */
function parseChatLinePrefix(trimmedLine) {
  if (!trimmedLine) return null;
  if (/^(?:#{1,6}\s+|```|>\s?|\|)/.test(trimmedLine)) return null;
  if (/^\d+[.、．]\s+/.test(trimmedLine)) return null;

  const hasBullet = /^[-*•]\s+/.test(trimmedLine);
  let work = hasBullet ? trimmedLine.replace(/^[-*•]\s+/, "").trim() : trimmedLine;
  work = work.replace(/^\*\*([^*：:\n]{1,36}[：:])\*\*/, "$1");

  const colonM = /^(?:\*\*)?([^：:\n]{1,36}?)(?:\*\*)?\s*([：:])\s*(.*)$/.exec(work);
  if (colonM) {
    const rawLabel = colonM[1].replace(/\*\*/g, "").trim();
    const sep = colonM[2];
    const val = colonM[3].trim();
    if (
      rawLabel &&
      !/^https?$/i.test(rawLabel) &&
      (sep === "：" || !/^\d+$/.test(val.slice(0, 2))) &&
      !/[。！？；;]/.test(rawLabel) &&
      !(sep === ":" && /\s/.test(rawLabel) && !/^方案\s*[A-Za-z0-9一二三]+$/.test(rawLabel))
    ) {
      return {
        hasBullet,
        rawLabel,
        baseLabel: stripKvQualifiers(rawLabel),
        val
      };
    }
  }

  const schemeM = /^(?:\*\*)?(方案\s*[A-Za-z0-9一二三]+)(?:\*\*)?\s+(.+)$/.exec(work);
  if (schemeM) {
    return {
      hasBullet,
      rawLabel: schemeM[1].trim(),
      baseLabel: schemeM[1].trim(),
      val: schemeM[2].trim()
    };
  }
  return null;
}

function classifyCalloutType(parsed, parentSectionTone) {
  if (!parsed) return null;
  const lbl = parsed.baseLabel || parsed.rawLabel;
  if (/^(?:需要您定|需要您确认|待您确认|待确认|请确认|确认项|需确认|提问|待拍板|请选择)/.test(lbl)) {
    return parentSectionTone === "question" ? null : "question";
  }
  if (/^(?:修改建议|建议|优化建议|参考建议|推荐方案|建议方案|处理建议|改进建议)$/.test(lbl) || /^方案\s*[A-Za-z0-9一二三]+$/.test(lbl)) {
    return parentSectionTone === "suggestion" ? null : "suggestion";
  }
  if (/^(?:存在的问题|问题|主要问题|不足|重点不足|冲突|冲突点|分歧|口径分歧|风险|风险提醒|影响|矛盾)$/.test(lbl) || /实际会出现|但实际/.test(lbl)) {
    return parentSectionTone === "conflict" ? null : "conflict";
  }
  if (/^(?:补充提醒|格式提醒|格式提示|轻提示|提示|温馨提示|操作提示|注)$/.test(lbl)) {
    return parentSectionTone === "tip" ? null : "tip";
  }
  return null;
}

function extractInlineTipSentence(text) {
  const src = String(text || "");
  const re = /(?:另有(?:一句)?\s*|附\s*[：:]?\s*|注\s*[：:]?\s*)?(补充提醒|格式提醒|格式提示|温馨提示)\s*[：:]\s*([^。\n]+。?)/;
  const m = re.exec(src);
  if (!m) return { mainText: src, tipText: "", tipLabel: "", tipBody: "" };
  const fullMatch = m[0];
  const tipLabel = m[1];
  const tipBody = m[2].trim();
  const tipText = tipLabel + "：" + tipBody;
  const before = src.slice(0, m.index).replace(/[ \t]+$/, "");
  const after = src.slice(m.index + fullMatch.length).replace(/^[ \t]+/, "");
  const joined =
    before && after
      ? before + (before.endsWith("\n") || after.startsWith("\n") ? "" : "\n") + after
      : before || after;
  return {
    mainText: joined.replace(/\n{3,}/g, "\n\n").trim(),
    tipText,
    tipLabel,
    tipBody
  };
}

function extractTrailingGuidance(text) {
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  let end = lines.length - 1;
  while (end >= 0 && lines[end].trim() === "") end--;
  if (end < 0) return { mainText: "", trailingTip: "" };

  let inFence = false;
  for (let f = 0; f <= end; f++) {
    if (/^```/.test(lines[f].trim())) inFence = !inFence;
  }
  if (inFence) return { mainText: text, trailingTip: "" };

  const lastTrim = lines[end].trim();
  if (TRAILING_GUIDANCE_REGEX.test(lastTrim)) {
    return {
      mainText: trimBlankBounds(lines.slice(0, end)),
      trailingTip: lastTrim
    };
  }
  return { mainText: text, trailingTip: "" };
}

  /* ---- src/core/registry.js ---- */
/**
 * Configuration-driven Block & Preset Registry.
 * Allows registering new atomic UI blocks or agent presets at runtime.
 */

const blockRegistry = new Map();
const presetRegistry = new Map();

function registerBlock(type, renderer) {
  const key = String(type || "").trim();
  if (!key) throw new Error("registerBlock: block type must be a non-empty string");
  if (typeof renderer !== "function") {
    throw new Error(`registerBlock("${key}"): renderer must be a function`);
  }
  blockRegistry.set(key, renderer);
  return key;
}

function getBlock(type) {
  return blockRegistry.get(String(type || "").trim()) || null;
}

function listBlocks() {
  return Array.from(blockRegistry.keys());
}

function registerPreset(name, config) {
  const key = String(name || "").trim();
  if (!key) throw new Error("registerPreset: preset name must be a non-empty string");
  if (!config || typeof config !== "object") {
    throw new Error(`registerPreset("${key}"): config must be an object`);
  }
  const normalized = Object.assign(
    {
      name: key,
      label: config.label || key,
      description: config.description || "",
      sections: [],
      decorators: { citations: true, statusChips: true, delivery: false },
      splitCodeDelivery: false,
      collapseLongCode: false,
      defaultSectionBlock: "sem-section"
    },
    config
  );
  presetRegistry.set(key, normalized);
  return normalized;
}

function getPreset(name) {
  if (!name) return presetRegistry.get("auto") || null;
  if (typeof name === "object") return name;
  return presetRegistry.get(String(name).trim()) || presetRegistry.get("auto") || null;
}

function listPresets() {
  return Array.from(presetRegistry.values()).map((p) => ({
    name: p.name,
    label: p.label,
    description: p.description
  }));
}

/**
 * Resolves a section title against a preset's declarative `sections` rules.
 * Each rule supports: { match: RegExp | string | Function, block: string, props?: object }
 */
function matchPresetSection(preset, cleanTitle) {
  if (!preset || !Array.isArray(preset.sections)) return null;
  const title = String(cleanTitle || "").trim();
  if (!title) return null;

  for (let i = 0; i < preset.sections.length; i++) {
    const rule = preset.sections[i];
    if (!rule || !rule.match) continue;
    let matched = false;
    if (rule.match instanceof RegExp) {
      matched = rule.match.test(title);
    } else if (typeof rule.match === "string") {
      matched = title === rule.match || title.includes(rule.match);
    } else if (typeof rule.match === "function") {
      matched = Boolean(rule.match(title));
    }
    if (matched) {
      return {
        block: rule.block || preset.defaultSectionBlock || "sem-section",
        props: Object.assign({}, rule.props || {})
      };
    }
  }
  return null;
}

  /* ---- src/core/interactions.js ---- */
/**
 * Event Delegation Engine: bindInteractions(containerEl, handlers)
 * One-line attachment for all interactive behaviors inside rendered messages:
 * - One-click copy with visual feedback (navigator.clipboard + textarea fallback)
 * - Checklist toggling with live progress badge & progress bar updates
 * - Historical scenario selection ("按此场景填写")
 * - Custom draft / block action buttons ("填入回单框", "提交预检", "填入退回意见", etc.)
 * - Collapsible report / process timeline toggle notifications
 */

function fallbackCopyText(text) {
  if (typeof document === "undefined") return false;
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand && document.execCommand("copy");
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch (_) {
    return false;
  }
}

async function copyTextToClipboard(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      return fallbackCopyText(text);
    }
  }
  return fallbackCopyText(text);
}

function bindInteractions(containerEl, handlers = {}) {
  if (!containerEl || typeof containerEl.addEventListener !== "function") {
    return function noopUnbind() {};
  }

  const h = handlers || {};

  function emit(actionName, payload, specificHandler) {
    if (typeof specificHandler === "function") {
      try {
        specificHandler(payload);
      } catch (_) {}
    }
    if (typeof h.onAction === "function") {
      try {
        h.onAction(actionName, payload);
      } catch (_) {}
    }
  }

  function syncChecklistCardUi(card) {
    if (!card) return null;
    const checkboxes = Array.from(card.querySelectorAll('input[data-dm-check-item="true"]'));
    const totalCount = checkboxes.length;
    const checkedCount = checkboxes.filter((cb) => cb.checked).length;
    const pct = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;
    const isComplete = totalCount > 0 && checkedCount === totalCount;

    const progressLabel = card.getAttribute("data-dm-progress-label") || "已核实";
    const progressEl = card.querySelector('[data-dm-checklist-progress="true"]');
    if (progressEl) {
      progressEl.textContent = isComplete
        ? "全部完成 " + checkedCount + "/" + totalCount
        : progressLabel + " " + checkedCount + "/" + totalCount;
      if (isComplete) progressEl.classList.add("is-complete");
      else progressEl.classList.remove("is-complete");
    }

    const barEl = card.querySelector('[data-dm-checklist-bar="true"]');
    if (barEl) {
      barEl.style.width = pct + "%";
    }

    const items = checkboxes.map((cb) => {
      const idx = Number(cb.getAttribute("data-dm-check-index") || 0);
      const row = cb.closest(".dm-checklist-item");
      const noteEl = row ? row.querySelector('[data-dm-check-input="true"]') : null;
      const note = noteEl && typeof noteEl.value === "string" ? noteEl.value.trim() : "";
      return {
        index: idx,
        title: cb.getAttribute("data-dm-check-title") || "",
        text: cb.getAttribute("data-dm-check-text") || "",
        checked: Boolean(cb.checked),
        note
      };
    });

    const filledCount = items.filter((it) => it.note.length > 0).length;
    const filledHintEl = card.querySelector('[data-dm-checklist-filled="true"]');
    if (filledHintEl) {
      filledHintEl.textContent =
        filledCount > 0
          ? "已填写 " + filledCount + "/" + totalCount + " 项补充反馈，可点击右侧按钮提交再次核实"
          : "在各项下方填写核实情况，支持逐条补充后一键提交核实";
    }

    return {
      title: card.getAttribute("data-dm-checklist-title") || "",
      checkedCount,
      filledCount,
      totalCount,
      completed: isComplete,
      items
    };
  }

  function formatChecklistFeedbackText(state) {
    const lines = [];
    const filledItems = state.items.filter((it) => it.note.length > 0 || it.checked);
    if (filledItems.length === 0) return "";
    lines.push("以下是针对「" + (state.title || "建议补充核实的信息") + "」逐项核实后的补充反馈，请结合工单明细重新核实并推进：");
    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i];
      if (!it.note && !it.checked) continue;
      const label = it.title || ("核实项" + (i + 1));
      if (it.note) {
        lines.push((i + 1) + ". **" + label + "**：" + it.note);
      } else if (it.checked) {
        lines.push((i + 1) + ". **" + label + "**：已核实确认");
      }
    }
    const pendingItems = state.items.filter((it) => !it.note && !it.checked);
    if (pendingItems.length > 0) {
      lines.push("（注：其余 " + pendingItems.length + " 项暂未补充，如仍为必填请明确提示。）");
    }
    return lines.join("\n");
  }

  function handleClick(ev) {
    const target = ev.target && typeof ev.target.closest === "function"
      ? ev.target.closest("[data-dm-action]")
      : null;
    if (!target || !containerEl.contains(target)) return;

    const action = target.getAttribute("data-dm-action");
    if (!action) return;

    const rawPayload = target.getAttribute("data-dm-payload");
    const payload = decodePayload(rawPayload);

    // 1. Copy action
    if (action === "copy") {
      let copyText = target.getAttribute("data-dm-copy-text");
      if (copyText == null) {
        const card = target.closest('[data-dm-block="draft-card"]');
        const bodyEl = card && card.querySelector(".dm-draft-body");
        copyText = bodyEl ? bodyEl.textContent || "" : payload.text || "";
      }

      copyTextToClipboard(copyText).then((copied) => {
        const labelEl = target.querySelector("[data-dm-copy-label]") || target;
        const origText = target.getAttribute("data-dm-orig-label") || labelEl.textContent || "一键复制";
        target.setAttribute("data-dm-orig-label", origText);
        target.classList.add("is-copied");
        labelEl.textContent = copied ? "✓ 已复制" : "已触发复制";

        if (target._dmCopyTimer) clearTimeout(target._dmCopyTimer);
        target._dmCopyTimer = setTimeout(() => {
          target.classList.remove("is-copied");
          labelEl.textContent = origText;
        }, 1800);

        emit("copy", Object.assign({}, payload, { text: copyText, copied }), h.onCopy);
      });
      return;
    }

    // 2. Scenario view switch (cards <-> horizontal comparison matrix)
    if (action === "switch-scenario-view") {
      const wrap = target.closest('[data-dm-block="scenario-cards"]');
      const nextView = target.getAttribute("data-dm-scenario-target") || "cards";
      if (wrap) {
        wrap.setAttribute("data-dm-scenario-view", nextView);
        const tabs = wrap.querySelectorAll('[data-dm-action="switch-scenario-view"]');
        tabs.forEach((btn) => {
          if (btn.getAttribute("data-dm-scenario-target") === nextView) {
            btn.classList.add("is-active");
          } else {
            btn.classList.remove("is-active");
          }
        });
      }
      emit("switch-scenario-view", { view: nextView }, h.onCustomAction);
      return;
    }

    // 3. Scenario selection action
    if (action === "select-scenario") {
      const wrap = target.closest('[data-dm-block="scenario-cards"]');
      const idxAttr =
        (target.closest("[data-dm-scenario-index]") &&
          target.closest("[data-dm-scenario-index]").getAttribute("data-dm-scenario-index")) ||
        String(payload.index || "");
      if (wrap) {
        wrap.querySelectorAll(".is-selected").forEach((el) => el.classList.remove("is-selected"));
        if (idxAttr) {
          wrap.querySelectorAll('[data-dm-scenario-index="' + idxAttr + '"]').forEach((el) => {
            el.classList.add("is-selected");
          });
        }
      }
      emit("select-scenario", payload, h.onSelectScenario);
      return;
    }

    // 4. Checklist feedback submit / fill
    if (action === "submit-checklist-feedback" || action === "fill-checklist-feedback") {
      const card = target.closest('[data-dm-block="checklist-card"]');
      const state = syncChecklistCardUi(card);
      if (!state) return;
      const formattedText = formatChecklistFeedbackText(state);
      const outPayload = Object.assign({}, state, {
        action,
        formattedText
      });
      if (action === "submit-checklist-feedback") {
        emit("checklist-submit", outPayload, h.onChecklistSubmit || h.onCustomAction);
      } else {
        emit("checklist-fill", outPayload, h.onChecklistFill || h.onCustomAction);
      }
      return;
    }

    // 5. Dual-timeline confirmation & supplement actions
    if (action === "confirm-timeline") {
      target.classList.add("is-confirmed");
      emit("confirm-timeline", Object.assign({}, payload, { action }), h.onConfirmTimeline || h.onCustomAction);
      return;
    }
    if (action === "supplement-timeline") {
      emit("supplement-timeline", Object.assign({}, payload, { action }), h.onSupplementTimeline || h.onCustomAction);
      return;
    }

    // 6. Generic / custom action buttons (fill-draft, precheck-draft, fill-reject, etc.)
    emit(action, Object.assign({}, payload, { action }), h.onCustomAction);
  }

  function handleChange(ev) {
    const input = ev.target;
    if (!input || !input.matches || !input.matches('input[data-dm-check-item="true"]')) return;
    if (!containerEl.contains(input)) return;

    const li = input.closest(".dm-checklist-item");
    if (li) {
      if (input.checked) li.classList.add("is-checked");
      else li.classList.remove("is-checked");
    }

    const card = input.closest('[data-dm-block="checklist-card"]');
    const state = syncChecklistCardUi(card);
    if (!state) return;

    const payload = Object.assign({}, state, {
      changedItem: {
        index: Number(input.getAttribute("data-dm-check-index") || 0),
        title: input.getAttribute("data-dm-check-title") || "",
        text: input.getAttribute("data-dm-check-text") || "",
        checked: Boolean(input.checked)
      }
    });

    emit("checklist-change", payload, h.onChecklistChange);
  }

  function handleInput(ev) {
    const el = ev.target;
    if (!el || !el.matches || !el.matches('[data-dm-check-input="true"]')) return;
    if (!containerEl.contains(el)) return;

    // Auto-grow textarea height smoothly up to 120px
    if (el.tagName === "TEXTAREA" && el.style) {
      el.style.height = "auto";
      if (el.scrollHeight > 0) {
        el.style.height = Math.min(el.scrollHeight, 120) + "px";
      }
    }

    const val = String(el.value || "").trim();
    const li = el.closest(".dm-checklist-item");
    const cb = li ? li.querySelector('input[data-dm-check-item="true"]') : null;
    if (li) {
      if (val) li.classList.add("has-note");
      else li.classList.remove("has-note");
    }
    // Auto-check checkbox when user writes concrete feedback
    if (cb && val && !cb.checked) {
      cb.checked = true;
      if (li) li.classList.add("is-checked");
    }

    const card = el.closest('[data-dm-block="checklist-card"]');
    const state = syncChecklistCardUi(card);
    if (state && typeof h.onChecklistInput === "function") {
      emit("checklist-input", state, h.onChecklistInput);
    }
  }

  function handleKeydown(ev) {
    const el = ev.target;
    if (!el || !el.matches || !el.matches('[data-dm-check-input="true"]')) return;
    if (!containerEl.contains(el)) return;
    if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      const card = el.closest('[data-dm-block="checklist-card"]');
      const submitBtn = card && card.querySelector('[data-dm-action="submit-checklist-feedback"]');
      if (submitBtn && typeof submitBtn.click === "function") {
        submitBtn.click();
      }
    }
  }

  function handleToggle(ev) {
    const details = ev.target;
    if (!details || details.tagName !== "DETAILS" || !containerEl.contains(details)) return;
    const blockType = details.getAttribute("data-dm-block");
    if (blockType !== "collapsible-report" && blockType !== "process-timeline") return;
    const payload = {
      block: blockType,
      title: details.getAttribute("data-dm-title") || "",
      open: Boolean(details.open)
    };
    emit("toggle", payload, h.onToggle);
  }

  containerEl.addEventListener("click", handleClick);
  containerEl.addEventListener("change", handleChange);
  containerEl.addEventListener("input", handleInput);
  containerEl.addEventListener("keydown", handleKeydown);
  containerEl.addEventListener("toggle", handleToggle, true);

  return function unbind() {
    containerEl.removeEventListener("click", handleClick);
    containerEl.removeEventListener("change", handleChange);
    containerEl.removeEventListener("input", handleInput);
    containerEl.removeEventListener("keydown", handleKeydown);
    containerEl.removeEventListener("toggle", handleToggle, true);
  };
}

  /* ---- src/blocks/callout.js ---- */
/**
 * Block #8: callout (内联高亮提示盒)
 * Tones: conflict (红冲突) | question (琥珀待确认) | suggestion (蓝建议) | tip (靛蓝提醒)
 */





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

function renderSubCalloutHtml(subType, parsed, followLines, ctx) {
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
function renderBodyWithInlineCallouts(bodyText, parentTone, ctx) {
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
function renderCalloutBlock(section, ctx) {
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

  /* ---- src/blocks/citation-chips.js ---- */
/**
 * Block #10: citation-chips (行内装饰器与引用交付块)
 * Showcases or explicitly renders 《制度文件名》 capsules, status badges,
 * field chips, and KB update delivery summary bars.
 */



function renderCitationChipsBlock(section, ctx) {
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

  /* ---- src/blocks/process-timeline.js ---- */
/**
 * Block #9: process-timeline (思考与工具执行过程折叠卡片)
 * Live streaming: pulsing teal dot + active spinner step + open drawer.
 * Completed: green check circle + summary count + gracefully collapsed drawer.
 */



function renderProcessTimelineBlock(section, ctx) {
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

  /* ---- src/blocks/dual-timeline.js ---- */
/**
 * Block #11: dual-timeline (系统视角 vs 用户核实 严格按日期对齐双视角时间线对比卡)
 * Designed for 「异常与核实时间线对照」 / 「系统与核实时间线对照」:
 * - Top horizontal swimlane: real sorted dates only, with continuous unbroken vertical dashed lines
 *   connecting each top date pill straight through both system and verified lanes at every key node.
 * - Bottom vertical timeline comparison: centered vertical date spine (系统视角 | 纵向日期轴 | 用户核实),
 *   strictly aligned row-by-row by date; unmatched sides stay completely blank (zero clutter).
 * - Top-right compact AI review badge only (no redundant full-width banner).
 * - Calm, low-alarm reminder cards for 「时间线核对提示」 & 「佐证材料参考（可选补充 · 非必须）」,
 *   with key dates, durations, material names, and optional disclaimers highlighted in bold.
 */




function parseSourceTag(rawText) {
  let text = String(rawText || "").trim();
  let source = "";
  const m = /(?:〔|\[|【|\()来源[：:]\s*([^〕\]】\)]+)(?:〕|\]|】|\))\s*$/.exec(text);
  if (m) {
    source = m[1].trim();
    text = text.slice(0, m.index).trim();
  }
  let sourceTone = "l2";
  if (/系统数据|工单明细|明细|L1|第一类|1类/.test(source)) {
    sourceTone = "l1";
  } else if (/人工|口述|现场|L3|第三类|3类/.test(source)) {
    sourceTone = "l3";
  } else if (source) {
    sourceTone = "l2";
  }
  return { text, source, sourceTone };
}

function parseDateToken(raw) {
  const s = String(raw || "").trim();
  let m = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const mm = String(mo).padStart(2, "0");
      const dd = String(d).padStart(2, "0");
      return { ms: Date.UTC(y, mo - 1, d), label: `${y}-${mm}-${dd}`, precision: "day" };
    }
  }
  m = /(\d{4})[-/.年](\d{1,2})(?:月)?(?:\s|$|[^\d])/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12) {
      const mm = String(mo).padStart(2, "0");
      return { ms: Date.UTC(y, mo - 1, 1), label: `${y}-${mm}`, precision: "month" };
    }
  }
  return null;
}

function parseTimeSpan(timeLabel, title) {
  const raw = String(timeLabel || "").trim();
  const rangeM = /^(.+?)\s*(?:~|～|至|——|—|--|\s+-\s+|\s+到\s+)\s*(.+)$/.exec(raw);
  let start = null;
  let end = null;
  let isRange = /(?:【|\[)(?:错误|错录|正确|应有|修正|更正|整改)?(?:区间|有效期)(?:】|\])/.test(`${raw} ${title}`);
  let inverted = false;

  if (rangeM) {
    start = parseDateToken(rangeM[1]);
    end = parseDateToken(rangeM[2]);
    isRange = true;
    if (start && end && end.ms < start.ms) {
      inverted = true;
      const tmp = start;
      start = end;
      end = tmp;
    }
  } else {
    start = parseDateToken(raw);
    end = start;
  }

  const startMs = start ? start.ms : null;
  const endMs = end ? end.ms : startMs;
  const startLabel = start ? start.label : "";
  const endLabel = end ? end.label : startLabel;
  const isTrueRange = Boolean(isRange && startMs != null && endMs != null && endMs > startMs);
  const canonicalTime =
    isTrueRange
      ? `${startLabel} ~ ${endLabel}`
      : startLabel || raw || "时间节点";

  return {
    startMs,
    endMs,
    startLabel,
    endLabel,
    isRange: isTrueRange || Boolean(isRange && rangeM),
    inverted,
    canonicalTime
  };
}

function stripRedundantAiNotice(text) {
  return String(text || "")
    .replace(/\s*(?:⚠|⚠️)?\s*(?:\*\*)?(?:以上时间线|以上内容|以上提醒|以上审核)[^。\n]*AI[^。\n]*[。.]?/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isClosingGuideLine(line) {
  const s = String(line || "").trim();
  if (!s) return false;
  return /^(?:请您?核对上述|核对无误后请|如确认无误|确认无误后|如需补充截图|请点击下方确认)/.test(s);
}

function classifyTimelineSemantic(rawTitle, cleanTitle, detail, isRange) {
  const tagText = String(rawTitle || "");
  const titleText = String(cleanTitle || "");
  const detailText = String(detail || "");
  const stripNeg = (s) =>
    s.replace(
      /(?:无|未见|未发现|不存在|并非|不是)(?:明显)?(?:时间)?(?:倒挂|冲突|矛盾|异常|错误|错录|违规|伪整改|风险|体外循环)/g,
      ""
    );
  const safeTitle = stripNeg(titleText);
  const safeDetail = stripNeg(detailText);

  let semanticKind = "default";
  if (/(?:【|\[)(?:错误|错录)(?:区间|有效期)(?:】|\])/.test(tagText)) {
    semanticKind = "error";
  } else if (/(?:【|\[)(?:正确|应有)(?:区间|有效期)(?:】|\])/.test(tagText)) {
    semanticKind = "correct";
  } else if (/(?:【|\[)(?:修正|更正|整改)(?:区间|周期)(?:】|\])/.test(tagText)) {
    semanticKind = "fix";
  } else if (isRange) {
    if (/(?:错误修正|错误更正|差错修正|差错更正|差错整改|修正|更正|整改|纠偏|还原闭环|处置闭环)/.test(safeTitle)) {
      semanticKind = "fix";
    } else if (/(?:正确(?:有效期|有效期限|到期|周期|区间|期限)?|应有(?:有效期|有效期限|周期|期限|区间)|原[^\s，。]*有效(?:期|限)|真实有效(?:期|限)|实际有效(?:期|限))/.test(safeTitle)) {
      semanticKind = "correct";
    } else if (/(?:错误(?:有效期|有效期限|到期|台账|区间|期间|记录)?|错录|错置|误录|失效区间)/.test(safeTitle)) {
      semanticKind = "error";
    } else if (/(?:更正|修正|整改|纠偏)/.test(safeDetail) && !/(?:原[^\s，。]*到期|错录|错置|错误变为)/.test(safeTitle)) {
      semanticKind = "fix";
    } else if (/(?:正确(?:有效期|到期)|原[^\s，。]*到期(?:日期)?应为|应有(?:有效期|周期))/.test(safeDetail)) {
      semanticKind = "correct";
    } else if (/(?:错录为|错置为|错误变为|误录为)/.test(safeDetail)) {
      semanticKind = "error";
    }
  } else {
    if (/(?:更正完成|更正办结|修正完成|修正办结|错误修正|完成更正|还原到期|整改完成|闭环消除|更正闭环|修正闭环)/.test(safeTitle)) {
      semanticKind = "fix";
    } else if (/(?:检出异常|筛选检出|错误变为|错录|错置|缺陷致[^\s，。]*错)/.test(safeTitle)) {
      semanticKind = "error";
    } else if (/(?:原[^\s，。]*立户|正确[^\s，。]*生效|原[^\s，。]*建档)/.test(safeTitle)) {
      semanticKind = "correct";
    }
  }

  let semanticLabel = isRange ? "状态区间" : "";
  if (isRange) {
    const hasValidityWord = /有效期|有效期限|到期/.test(`${safeTitle} ${safeDetail}`);
    if (semanticKind === "error") {
      semanticLabel = hasValidityWord ? "错误有效期" : "错录区间";
    } else if (semanticKind === "correct") {
      semanticLabel = hasValidityWord ? "正确有效期" : "正确区间";
    } else if (semanticKind === "fix") {
      semanticLabel = "错误修正";
    }
  }

  return { semanticKind, semanticLabel };
}

function parseTimelineItem(rawLine, orderIdx) {
  const cleaned = String(rawLine || "")
    .trim()
    .replace(/^[-*•]\s+/, "")
    .replace(/^\d+[.、．]\s+/, "")
    .trim();
  if (!cleaned) return null;

  const { text: withoutSource, source, sourceTone } = parseSourceTag(cleaned);
  let time = "";
  let title = "";
  let detail = withoutSource;

  const pipeM = /^(?:\*\*)?([^｜|]{1,42}?)(?:\*\*)?\s*[｜|]\s*(.+)$/.exec(withoutSource);
  if (pipeM) {
    time = pipeM[1].replace(/\*\*/g, "").trim();
    const rest = pipeM[2].trim();
    const colonM = /^(?:\*\*)?([^：:]{1,36}?)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(rest);
    if (colonM) {
      title = colonM[1].replace(/\*\*/g, "").trim();
      detail = colonM[2].trim();
    } else {
      title = rest.replace(/\*\*/g, "").trim();
      detail = "";
    }
  } else {
    const kvM = /^(?:\*\*)?([^：:\-—]{1,34}?)(?:\*\*)?\s*(?:[：:]|\s+[-—]\s+)\s*(.+)$/.exec(withoutSource);
    if (kvM) {
      time = kvM[1].replace(/\*\*/g, "").trim();
      detail = kvM[2].trim();
    }
  }

  const span = parseTimeSpan(time, title);
  const cleanTitle = title
    .replace(/^(?:【|\[)(?:错误|错录|正确|应有|修正|更正|整改)?(?:区间|有效期|周期)(?:】|\])\s*/g, "")
    .trim();
  const { semanticKind, semanticLabel } = classifyTimelineSemantic(title, cleanTitle, detail, span.isRange);
  const textWithoutNegations = `${time} ${cleanTitle} ${detail}`.replace(
    /(?:无|未见|未发现|不存在|并非|不是)(?:明显)?(?:时间)?(?:倒挂|冲突|矛盾|异常|违规|伪整改|风险|体外循环)/g,
    ""
  );
  const isWarning =
    span.inverted ||
    /冲突|矛盾|倒挂|伪整改|违规|体外循环/.test(textWithoutNegations);

  return {
    time: span.canonicalTime,
    rawTime: time || "时间节点",
    title: cleanTitle,
    detail,
    source,
    sourceTone,
    isRange: span.isRange,
    semanticKind,
    semanticLabel,
    startMs: span.startMs,
    endMs: span.endMs,
    startLabel: span.startLabel,
    endLabel: span.endLabel,
    inverted: span.inverted,
    isWarning,
    orderIdx
  };
}

function parseDualTimelineBody(bodyText) {
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  const systemItems = [];
  const verifiedItems = [];
  const summaryLines = [];
  const logicReviewLines = [];
  const materialLines = [];
  const extraLines = [];

  let activeTrack = null;
  let itemOrder = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) continue;

    const stripped = t.replace(/^[-*•]\s+/, "").trim();

    if (/^(?:\*\*)?(?:AI\s*(?:内容)?审核(?:提醒|提示)|AI\s*生成提醒)(?:\*\*)?\s*[：:]/.test(stripped)) {
      continue;
    }

    const sumM =
      /^(?:\*\*)?(?:时间线概括|总体概括|概括说明|脉络概括|时间线总结|一句话概括)(?:\*\*)?\s*[：:]\s*(.*)$/.exec(
        stripped
      );
    if (sumM) {
      activeTrack = "summary";
      if (sumM[1].trim()) summaryLines.push(sumM[1].trim());
      continue;
    }

    const logicM =
      /^(?:\*\*)?(?:时间线逻辑审核|时间线逻辑核对|时间线审核|时间线核对提示|逻辑与佐证校验提示|逻辑与佐证提示|逻辑问题与佐证提示|逻辑与材料风险提示|逻辑校验与风险提示|风险与逻辑提示|逻辑检测提示|佐证与逻辑校验)(?:\*\*)?\s*[：:]\s*(.*)$/.exec(
        stripped
      );
    if (logicM) {
      activeTrack = "logic";
      if (logicM[1].trim()) logicReviewLines.push(logicM[1].trim());
      continue;
    }

    const matM =
      /^(?:\*\*)?(?:佐证材料补充建议|佐证材料参考|材料补充建议|建议补充佐证材料|佐证补充建议|材料与佐证建议|可选佐证材料)(?:\*\*)?\s*[：:]\s*(.*)$/.exec(
        stripped
      );
    if (matM) {
      activeTrack = "material";
      if (matM[1].trim()) materialLines.push(matM[1].trim());
      continue;
    }

    const headingCandidate = t
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*•]\s+/, "")
      .replace(/^\*\*|\*\*$/g, "")
      .replace(/[：:]\s*$/, "")
      .trim();

    if (
      /^(?:系统视角时间线|系统认为的时间线|系统看到的时间线|产生异常的时间线|异常产生时间线|异常发生时间线|异常时间线)(?:（[^）]*）|\([^)]*\))?$/.test(
        headingCandidate
      )
    ) {
      activeTrack = "system";
      continue;
    }
    if (
      /^(?:用户核实时间线|用户解释的时间线|实际核实时间线|核实到的时间线|核实时间线|核查与处置时间线|核实处置时间线|核查时间线)(?:（[^）]*）|\([^)]*\))?$/.test(
        headingCandidate
      )
    ) {
      activeTrack = "verified";
      continue;
    }

    if (activeTrack === "system") {
      const item = parseTimelineItem(t, itemOrder++);
      if (item) systemItems.push(item);
    } else if (activeTrack === "verified") {
      const item = parseTimelineItem(t, itemOrder++);
      if (item) verifiedItems.push(item);
    } else if (activeTrack === "summary") {
      if (isClosingGuideLine(stripped)) {
        activeTrack = null;
        extraLines.push(stripped);
      } else {
        summaryLines.push(stripped);
      }
    } else if (activeTrack === "logic") {
      if (isClosingGuideLine(stripped)) {
        activeTrack = null;
        extraLines.push(stripped);
      } else {
        logicReviewLines.push(stripped);
      }
    } else if (activeTrack === "material") {
      if (isClosingGuideLine(stripped)) {
        activeTrack = null;
        extraLines.push(stripped);
      } else {
        materialLines.push(stripped);
      }
    } else {
      extraLines.push(stripped);
    }
  }

  return {
    systemItems,
    verifiedItems,
    summaryText: stripRedundantAiNotice(summaryLines.join("\n")),
    logicReviewText: stripRedundantAiNotice(logicReviewLines.join("\n")),
    materialText: stripRedundantAiNotice(materialLines.join("\n")),
    extraText: extraLines.join("\n").trim()
  };
}

/**
 * Computes strictly monotonic x-positions (%) for every distinct real date across both tracks.
 * Guarantees readable minimum spacing so adjacent dates (e.g. 05-05 & 05-06) each get their own
 * distinct vertical dashed guide line, date pill, and non-overlapping node markers.
 */
function computeDatePositions(uniqueDates) {
  const n = uniqueDates.length;
  const posMap = new Map();
  if (n === 0) return posMap;
  if (n === 1) {
    posMap.set(uniqueDates[0].ms, 50);
    return posMap;
  }

  const padL = 8;
  const padR = 8;
  const usable = 100 - padL - padR; // 84%
  const gapCount = n - 1;
  const minGap = Math.min(20, (usable / gapCount) * 0.66);
  const extraPool = Math.max(0, usable - minGap * gapCount);

  const deltas = [];
  let totalDelta = 0;
  for (let i = 0; i < gapCount; i++) {
    const d = Math.max(1, uniqueDates[i + 1].ms - uniqueDates[i].ms);
    deltas.push(d);
    totalDelta += d;
  }

  let cursor = padL;
  posMap.set(uniqueDates[0].ms, Math.round(cursor * 10) / 10);
  for (let i = 0; i < gapCount; i++) {
    const step = minGap + (totalDelta > 0 ? (deltas[i] / totalDelta) * extraPool : 0);
    cursor += step;
    const clamped = i === gapCount - 1 ? 100 - padR : Math.min(100 - padR, cursor);
    posMap.set(uniqueDates[i + 1].ms, Math.round(clamped * 10) / 10);
  }
  return posMap;
}

/**
 * Greedy interval packing: assigns overlapping range bars within the same lane to distinct
 * horizontal sub-tracks (longer spans on upper tracks, nested shorter spans like 错误修正 below).
 */
function packBarsIntoTracks(barDefs) {
  const ordered = barDefs
    .slice()
    .sort((a, b) => a.startP - b.startP || (b.endP - b.startP) - (a.endP - a.startP) || a.orderIdx - b.orderIdx);
  const trackEndPoints = [];
  for (const bar of ordered) {
    let assigned = -1;
    for (let t = 0; t < trackEndPoints.length; t++) {
      if (trackEndPoints[t] <= bar.startP - 1.2) {
        assigned = t;
        trackEndPoints[t] = bar.endP;
        break;
      }
    }
    if (assigned === -1) {
      assigned = trackEndPoints.length;
      trackEndPoints.push(bar.endP);
    }
    bar.trackIdx = assigned;
  }
  return { bars: ordered, trackCount: trackEndPoints.length };
}

/**
 * Builds horizontal swimlane comparison chart with:
 * - Continuous unbroken vertical dashed lines from every real date badge straight through all lanes.
 * - Semantic color & style distinction for 错误有效期 (red dashed), 正确有效期 (emerald), 错误修正 (blue).
 * - Automatic multi-track vertical stacking when ranges overlap in the same lane (zero overlap!).
 */
function renderSwimlaneComparisonChart(systemItems, verifiedItems, esc) {
  const dateMap = new Map();
  const semanticSet = new Set();
  for (const item of systemItems.concat(verifiedItems)) {
    if (item.startMs != null && !dateMap.has(item.startMs)) {
      dateMap.set(item.startMs, item.startLabel);
    }
    if (item.endMs != null && !dateMap.has(item.endMs)) {
      dateMap.set(item.endMs, item.endLabel);
    }
    if (item.semanticKind && item.semanticKind !== "default") {
      semanticSet.add(item.semanticKind);
    }
  }

  const uniqueDates = Array.from(dateMap.entries())
    .map(([ms, label]) => ({ ms, label }))
    .sort((a, b) => a.ms - b.ms);

  if (uniqueDates.length < 2) return "";

  const posMap = computeDatePositions(uniqueDates);
  const getPos = (ms) => (posMap.has(ms) ? posMap.get(ms) : 50);

  // Continuous unbroken vertical dashed lines spanning across ruler + system lane + verified lane
  const vlinesLayerHtml =
    '<div class="dm-swim-vlines-layer" aria-hidden="true">' +
      uniqueDates
        .map((d) => {
          const x = getPos(d.ms);
          return '<span class="dm-swim-vline" style="left:' + x + '%" data-dm-vline-date="' + escapeAttr(d.label) + '"></span>';
        })
        .join("") +
    "</div>";

  const rulerTicksHtml = uniqueDates
    .map((d, idx) => {
      const x = getPos(d.ms);
      const edgeCls = idx === 0 ? " is-first" : idx === uniqueDates.length - 1 ? " is-last" : "";
      return (
        '<span class="dm-swim-tick' + edgeCls + '" style="left:' + x + '%" data-dm-date="' + escapeAttr(d.label) + '">' +
          '<span class="dm-swim-tick-label">' + esc(d.label) + "</span>" +
          '<span class="dm-swim-tick-anchor" aria-hidden="true"></span>' +
        "</span>"
      );
    })
    .join("");

  const buildLaneLayout = (items, kind) => {
    const sorted = items
      .slice()
      .sort((a, b) => (a.startMs ?? Infinity) - (b.startMs ?? Infinity) || a.orderIdx - b.orderIdx);
    if (sorted.length === 0) {
      return {
        height: 68,
        html:
          '<div class="dm-swim-canvas is-' + kind + '" style="height:68px">' +
            '<div class="dm-swim-axis-line" aria-hidden="true"></div>' +
            '<div class="dm-swim-empty">待补充时间节点</div>' +
          "</div>"
      };
    }

    const barDefs = [];
    const pinDefs = [];

    for (let i = 0; i < sorted.length; i++) {
      const it = sorted[i];
      if (it.startMs == null) continue;
      const startP = getPos(it.startMs);
      const endP = it.endMs != null ? getPos(it.endMs) : startP;
      const label = it.title || it.detail.slice(0, 14) || it.time;

      if (it.isRange && endP > startP + 1) {
        const rawWidthP = Math.round((endP - startP) * 10) / 10;
        const widthP = Math.max(2, Math.min(rawWidthP, Math.round((98 - startP) * 10) / 10));
        barDefs.push({ it, startP, endP: startP + widthP, widthP, label, orderIdx: it.orderIdx, trackIdx: 0 });
      } else {
        pinDefs.push({ it, startP, label });
      }
    }

    const packed = packBarsIntoTracks(barDefs);
    const isMultiTrack = packed.trackCount >= 2;
    const bandTopPad = 10;
    const bandHeight = 26;
    const bandGap = 8;

    let laneHeight = 68;
    let axisTopCss = "50%";
    let hasPinStrip = false;
    let pinStripCenterPx = 0;

    if (isMultiTrack) {
      const barsBottom = bandTopPad + packed.trackCount * bandHeight + (packed.trackCount - 1) * bandGap;
      if (pinDefs.length > 0) {
        hasPinStrip = true;
        pinStripCenterPx = barsBottom + 24;
        laneHeight = pinStripCenterPx + 24;
        axisTopCss = pinStripCenterPx + "px";
      } else {
        laneHeight = barsBottom + 12;
      }
    }

    const barsHtml = packed.bars
      .map((b) => {
        const semCls = b.it.semanticKind !== "default" ? " is-sem-" + b.it.semanticKind : "";
        const warnCls = b.it.isWarning && b.it.semanticKind === "default" ? " is-warn" : "";
        const topStyle = isMultiTrack
          ? ";top:" + (bandTopPad + b.trackIdx * (bandHeight + bandGap)) + "px"
          : "";
        const tagPrefix =
          b.it.semanticKind !== "default" && b.widthP >= 16
            ? '<span class="dm-swim-bar-badge">' + esc(b.it.semanticLabel) + "</span>"
            : "";
        const displayLabel =
          b.widthP < 16 && b.it.semanticKind !== "default"
            ? b.it.semanticLabel
            : b.label;
        return (
          '<div class="dm-swim-bar ' + (kind === "system" ? "is-system" : "is-verified") + semCls + warnCls + (isMultiTrack ? " is-stacked" : "") + '" ' +
            'style="left:' + b.startP + "%;width:" + b.widthP + "%" + topStyle + '" ' +
            'data-dm-bar-track="' + b.trackIdx + '" ' +
            'data-dm-semantic="' + escapeAttr(b.it.semanticKind) + '" ' +
            'title="' + escapeAttr(`${b.it.time}｜${b.it.semanticLabel ? "[" + b.it.semanticLabel + "] " : ""}${b.label}${b.it.detail ? "：" + b.it.detail : ""}`) + '">' +
            '<span class="dm-swim-bar-end is-start" aria-hidden="true"></span>' +
            tagPrefix +
            '<span class="dm-swim-bar-label">' + esc(displayLabel) + "</span>" +
            '<span class="dm-swim-bar-end is-end" aria-hidden="true"></span>' +
          "</div>"
        );
      })
      .join("");

    const pinsHtml = pinDefs
      .map((p, pinIdx) => {
        const staggerCls = pinIdx % 2 === 1 ? " is-alt" : "";
        const edgeCls = p.startP <= 15 ? " is-edge-left" : p.startP >= 85 ? " is-edge-right" : "";
        const semCls = p.it.semanticKind !== "default" ? " is-sem-" + p.it.semanticKind : "";
        const warnCls = p.it.isWarning && p.it.semanticKind === "default" ? " is-warn" : "";
        const pinTopStyle = hasPinStrip ? ";top:" + pinStripCenterPx + "px" : "";
        return (
          '<div class="dm-swim-pin ' + (kind === "system" ? "is-system" : "is-verified") + semCls + warnCls + staggerCls + edgeCls + '" ' +
            'style="left:' + p.startP + "%" + pinTopStyle + '" ' +
            'data-dm-date="' + escapeAttr(p.it.startLabel || p.it.time) + '" ' +
            'data-dm-semantic="' + escapeAttr(p.it.semanticKind) + '" ' +
            'title="' + escapeAttr(`${p.it.time}｜${p.label}${p.it.detail ? "：" + p.it.detail : ""}`) + '">' +
            '<span class="dm-swim-pin-dot" aria-hidden="true"></span>' +
            '<span class="dm-swim-pin-tag">' + esc(p.label.slice(0, 12)) + "</span>" +
          "</div>"
        );
      })
      .join("");

    const axisLineHtml =
      !isMultiTrack || hasPinStrip
        ? '<div class="dm-swim-axis-line" style="top:' + axisTopCss + '" aria-hidden="true"></div>'
        : "";

    return {
      height: laneHeight,
      html:
        '<div class="dm-swim-canvas is-' + kind + (isMultiTrack ? " is-multi-track" : "") + '" style="height:' + laneHeight + 'px" data-dm-bar-tracks="' + packed.trackCount + '">' +
          axisLineHtml +
          barsHtml +
          pinsHtml +
        "</div>"
    };
  };

  const sysLane = buildLaneLayout(systemItems, "system");
  const verLane = buildLaneLayout(verifiedItems, "verified");

  const hasSemanticOverlay = semanticSet.has("error") || semanticSet.has("correct") || semanticSet.has("fix");
  const legendItems = [];
  if (semanticSet.has("error")) {
    legendItems.push('<span class="dm-swim-legend-item is-error"><i class="dm-swim-legend-swatch" aria-hidden="true"></i>错误有效期 / 错录区间</span>');
  }
  if (semanticSet.has("correct")) {
    legendItems.push('<span class="dm-swim-legend-item is-correct"><i class="dm-swim-legend-swatch" aria-hidden="true"></i>正确有效期 / 应有周期</span>');
  }
  if (semanticSet.has("fix")) {
    legendItems.push('<span class="dm-swim-legend-item is-fix"><i class="dm-swim-legend-swatch" aria-hidden="true"></i>错误修正 / 整改闭环</span>');
  }
  const legendHtml = legendItems.length > 0
    ? '<div class="dm-swim-legend" data-dm-swim-legend="true">' + legendItems.join("") + "</div>"
    : "";

  const verifiedSubText = hasSemanticOverlay ? "正确周期与修正" : "实际事件还原";
  const minWidthPx = uniqueDates.length > 5 ? uniqueDates.length * 130 : 0;
  const innerStyle = minWidthPx > 0 ? ' style="min-width:' + minWidthPx + 'px"' : "";

  return (
    '<div class="dm-swim-chart" data-dm-swimlane="true">' +
      '<div class="dm-swim-chart-head">' +
        '<span class="dm-swim-chart-title">可视化时间轴对比（关键节点按日期虚线垂直对齐）</span>' +
        '<span class="dm-swim-diff-pill">共 ' + uniqueDates.length + " 个关键日期</span>" +
      "</div>" +
      legendHtml +
      '<div class="dm-swim-scroll">' +
        '<div class="dm-swim-board"' + innerStyle + ">" +
          '<div class="dm-swim-labels">' +
            '<div class="dm-swim-ruler-label">关键日期</div>' +
            '<div class="dm-swim-row-label is-system" style="height:' + sysLane.height + 'px"><strong>系统视角</strong><span>台账所见状态</span></div>' +
            '<div class="dm-swim-row-label is-verified" style="height:' + verLane.height + 'px"><strong>核实视角</strong><span>' + verifiedSubText + "</span></div>" +
          "</div>" +
          '<div class="dm-swim-stage">' +
            vlinesLayerHtml +
            '<div class="dm-swim-ruler-track" data-dm-ruler="true">' +
              rulerTicksHtml +
            "</div>" +
            sysLane.html +
            verLane.html +
          "</div>" +
        "</div>" +
      "</div>" +
    "</div>"
  );
}

function buildAlignedDateRows(systemItems, verifiedItems) {
  const buckets = new Map();

  const addToBucket = (item, track) => {
    let key;
    if (item.isRange && item.startMs != null && item.endMs != null && item.endMs > item.startMs) {
      key = `R:${item.startLabel}~${item.endLabel}`;
    } else if (item.startMs != null) {
      key = `P:${item.startLabel}`;
    } else {
      key = `T:${item.time}`;
    }

    if (!buckets.has(key)) {
      buckets.set(key, {
        key,
        displayDate: item.time,
        startLabel: item.startLabel,
        endLabel: item.endLabel,
        isRange: Boolean(item.isRange && item.startMs != null && item.endMs != null && item.endMs > item.startMs),
        startMs: item.startMs,
        endMs: item.endMs,
        firstOrder: item.orderIdx,
        system: [],
        verified: []
      });
    }
    const bucket = buckets.get(key);
    bucket[track].push(item);
  };

  for (const it of systemItems) addToBucket(it, "system");
  for (const it of verifiedItems) addToBucket(it, "verified");

  const rows = Array.from(buckets.values());
  rows.sort((a, b) => {
    const aHas = a.startMs != null;
    const bHas = b.startMs != null;
    if (aHas && bHas) {
      if (a.startMs !== b.startMs) return a.startMs - b.startMs;
      if (a.isRange !== b.isRange) return a.isRange ? 1 : -1;
      const aEnd = a.endMs ?? a.startMs;
      const bEnd = b.endMs ?? b.startMs;
      if (aEnd !== bEnd) return aEnd - bEnd;
    } else if (aHas !== bHas) {
      return aHas ? -1 : 1;
    }
    return a.firstOrder - b.firstOrder;
  });

  return rows;
}

function renderEventCards(items, kind, esc, decorators) {
  return items
    .map((item) => {
      const srcBadge = item.source
        ? '<span class="dm-dt-source tone-' + escapeAttr(item.sourceTone) + '">' + esc(item.source) + "</span>"
        : "";
      const semPillCls = item.semanticKind && item.semanticKind !== "default" ? " is-" + item.semanticKind : "";
      const spanPill = item.isRange
        ? '<span class="dm-dt-span-pill' + semPillCls + '">' + esc(item.semanticLabel || "状态区间") + "</span>"
        : "";
      const titleHtml = item.title
        ? '<div class="dm-dt-node-title">' + applyDecorators(renderInlineMarkdown(item.title, esc), decorators) + "</div>"
        : "";
      const detailHtml = item.detail
        ? '<div class="dm-dt-node-detail">' + applyDecorators(renderInlineMarkdown(item.detail, esc), decorators) + "</div>"
        : "";
      const metaBar =
        spanPill || srcBadge
          ? '<div class="dm-dt-node-top">' + spanPill + srcBadge + "</div>"
          : "";
      const semCardCls = item.semanticKind && item.semanticKind !== "default" ? " is-sem-" + item.semanticKind : "";
      return (
        '<div class="dm-dt-node-card is-' + (kind === "system" ? "system" : "verified") +
          (item.isRange ? " is-range" : "") + semCardCls + (item.isWarning && item.semanticKind === "default" ? " is-warn" : "") + '" ' +
          'data-dm-semantic="' + escapeAttr(item.semanticKind || "default") + '">' +
          metaBar +
          titleHtml +
          detailHtml +
        "</div>"
      );
    })
    .join("");
}

/**
 * Renders centered vertical timeline comparison:
 *   Left = 系统视角时间线  |  Center = 纵向日期时间轴  |  Right = 用户核实时间线
 * Strict blank rule: when a date only exists on one side, the opposite cell stays cleanly blank.
 */
function renderDateAlignedComparison(systemTitle, verifiedTitle, systemItems, verifiedItems, esc, decorators) {
  const rows = buildAlignedDateRows(systemItems, verifiedItems);

  const headerHtml =
    '<div class="dm-dt-grid-head is-center-axis">' +
      '<div class="dm-dt-col-track-head is-anomaly" data-dm-track="anomaly">' +
        '<span class="dm-dt-track-badge" aria-hidden="true">系</span>' +
        '<span class="dm-dt-track-title">' + esc(systemTitle) + "</span>" +
        '<span class="dm-dt-track-count">' + systemItems.length + " 项</span>" +
      "</div>" +
      '<div class="dm-dt-col-date-head">纵向日期轴</div>' +
      '<div class="dm-dt-col-track-head is-verified" data-dm-track="verified">' +
        '<span class="dm-dt-track-badge" aria-hidden="true">实</span>' +
        '<span class="dm-dt-track-title">' + esc(verifiedTitle) + "</span>" +
        '<span class="dm-dt-track-count">' + verifiedItems.length + " 项</span>" +
      "</div>" +
    "</div>";

  if (rows.length === 0) {
    return (
      '<div class="dm-dt-aligned is-center-axis" data-dm-date-aligned="true">' +
        headerHtml +
        '<div class="dm-dt-empty">正在按日期整理双视角时间线…</div>' +
      "</div>"
    );
  }

  const rowsHtml = rows
    .map((row) => {
      const hasLeft = row.system.length > 0;
      const hasRight = row.verified.length > 0;
      const sysCell = hasLeft
        ? '<div class="dm-dt-lane-cell is-system" data-dm-lane-label="' + escapeAttr(systemTitle) + '">' +
            renderEventCards(row.system, "system", esc, decorators) +
          "</div>"
        : '<div class="dm-dt-lane-cell is-system is-blank" data-dm-empty-side="system" aria-hidden="true"></div>';
      const verCell = hasRight
        ? '<div class="dm-dt-lane-cell is-verified" data-dm-lane-label="' + escapeAttr(verifiedTitle) + '">' +
            renderEventCards(row.verified, "verified", esc, decorators) +
          "</div>"
        : '<div class="dm-dt-lane-cell is-verified is-blank" data-dm-empty-side="verified" aria-hidden="true"></div>';

      const rowKindCls = row.isRange ? " is-range-row" : " is-point-row";
      const sideCls = (hasLeft ? " has-left" : "") + (hasRight ? " has-right" : "");
      const rowItems = row.system.concat(row.verified);
      const rowSemKinds = new Set(rowItems.map((x) => x.semanticKind).filter((k) => k && k !== "default"));
      const rowSemCls = rowSemKinds.size === 1 ? " is-sem-" + Array.from(rowSemKinds)[0] : "";

      const dateTextHtml = row.isRange && row.startLabel && row.endLabel
        ? '<span class="dm-dt-date-pill is-range">' + esc(row.startLabel) + '<br /><span class="dm-dt-date-tilde">~</span> ' + esc(row.endLabel) + "</span>"
        : '<span class="dm-dt-date-pill">' + esc(row.displayDate) + "</span>";

      return (
        '<div class="dm-dt-aligned-row is-center-axis' + rowKindCls + sideCls + rowSemCls + '" data-dm-date-row="' + escapeAttr(row.displayDate) + '">' +
          sysCell +
          '<div class="dm-dt-axis-cell">' +
            (hasLeft ? '<span class="dm-dt-connector is-left" aria-hidden="true"></span>' : "") +
            '<div class="dm-dt-axis-node">' +
              '<span class="dm-dt-spine-dot' + (row.isRange ? " is-range" : "") + '" aria-hidden="true"></span>' +
              dateTextHtml +
            "</div>" +
            (hasRight ? '<span class="dm-dt-connector is-right" aria-hidden="true"></span>' : "") +
          "</div>" +
          verCell +
        "</div>"
      );
    })
    .join("");

  return (
    '<div class="dm-dt-aligned is-center-axis" data-dm-date-aligned="true">' +
      headerHtml +
      '<div class="dm-dt-aligned-body">' + rowsHtml + "</div>" +
    "</div>"
  );
}

function renderDualTimelineBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = props.title || section.title || "系统与核实时间线对照";
  const parsed = parseDualTimelineBody(section.body || "");
  const decorators = ctx && ctx.decorators;
  const isStreaming = Boolean(ctx && ctx.isStreaming);

  const systemTitle = props.systemTitle || props.anomalyTitle || "系统视角时间线";
  const verifiedTitle = props.verifiedTitle || "用户核实时间线";

  const checkText = `${parsed.logicReviewText} ${parsed.materialText}`.replace(
    /(?:无|未见|未发现|不存在|并非|不是)(?:明显)?(?:时间)?(?:倒挂|冲突|矛盾|断裂|不一致|误差|错误|伪整改|体外循环)/g,
    ""
  );
  const hasActualConflict = /冲突|矛盾|倒挂|伪整改|断裂|不一致|算错|误差|错误/.test(checkText);
  const logicToneCls = hasActualConflict ? "is-caution" : "is-calm";

  const swimlaneHtml = renderSwimlaneComparisonChart(parsed.systemItems, parsed.verifiedItems, esc);

  const summaryHtml = parsed.summaryText
    ? '<div class="dm-dt-summary">' +
        '<span class="dm-dt-summary-label">脉络概括</span>' +
        '<div class="dm-dt-summary-text">' +
          applyDecorators(
            parsed.summaryText
              .split("\n")
              .map((ln) => renderInlineMarkdown(ln, esc))
              .join("<br />"),
            decorators
          ) +
        "</div>" +
      "</div>"
    : "";

  const logicHtml = parsed.logicReviewText
    ? '<div class="dm-dt-alert ' + logicToneCls + '" data-dm-alert="logic-review">' +
        '<div class="dm-dt-alert-head">' +
          '<span class="dm-dt-alert-icon" aria-hidden="true">' + (hasActualConflict ? "!" : "i") + "</span>" +
          '<span class="dm-dt-alert-title">时间线核对提示</span>' +
          '<span class="dm-dt-alert-tag">' + (hasActualConflict ? "请重点核对" : "核对参考") + "</span>" +
        "</div>" +
        '<div class="dm-dt-alert-body">' +
          emphasizeKeyNoticeHtml(
            applyDecorators(
              parsed.logicReviewText
                .split("\n")
                .map((ln) => renderInlineMarkdown(ln, esc))
                .join("<br />"),
              decorators
            )
          ) +
        "</div>" +
      "</div>"
    : "";

  const materialHtml = parsed.materialText
    ? '<div class="dm-dt-alert is-material-calm" data-dm-alert="material-advice">' +
        '<div class="dm-dt-alert-head">' +
          '<span class="dm-dt-alert-icon" aria-hidden="true">📎</span>' +
          '<span class="dm-dt-alert-title">佐证材料参考</span>' +
          '<span class="dm-dt-alert-tag">可选补充 · 非必须</span>' +
        "</div>" +
        '<div class="dm-dt-alert-body">' +
          emphasizeKeyNoticeHtml(
            applyDecorators(
              parsed.materialText
                .split("\n")
                .map((ln) => renderInlineMarkdown(ln, esc))
                .join("<br />"),
              decorators
            )
          ) +
        "</div>" +
      "</div>"
    : "";

  const alertsWrapHtml =
    logicHtml || materialHtml
      ? '<div class="dm-dt-alerts-grid">' + logicHtml + materialHtml + "</div>"
      : "";

  const extraHtml =
    parsed.extraText && parsed.systemItems.length === 0 && parsed.verifiedItems.length === 0
      ? '<div class="dm-dt-extra">' + applyDecorators(renderInlineMarkdown(parsed.extraText, esc), decorators) + "</div>"
      : "";

  const payload = {
    title,
    systemCount: parsed.systemItems.length,
    verifiedCount: parsed.verifiedItems.length,
    summary: parsed.summaryText,
    logicReview: parsed.logicReviewText,
    materialAdvice: parsed.materialText,
    hasSevereRisk: hasActualConflict
  };

  const showActions = props.showActions !== false && !isStreaming;
  const confirmLabel = props.confirmLabel || "确认无误，生成原因说明";
  const supplementLabel = props.supplementLabel || "补充佐证信息或材料";

  const footerHtml = showActions
    ? '<div class="dm-dt-foot">' +
        '<span class="dm-dt-foot-hint">核对时间线无误后点击确认生成原因说明；有缺口可继续输入文字或粘贴截图补充</span>' +
        '<div class="dm-dt-foot-actions">' +
          '<button type="button" class="dm-btn" data-dm-action="supplement-timeline" data-dm-payload="' + encodePayload(payload) + '">' +
            "<span>" + esc(supplementLabel) + "</span>" +
          "</button>" +
          '<button type="button" class="dm-btn dm-btn-primary" data-dm-action="confirm-timeline" data-dm-payload="' + encodePayload(payload) + '">' +
            "<span>✓ " + esc(confirmLabel) + "</span>" +
          "</button>" +
        "</div>" +
      "</div>"
    : "";

  return (
    '<section class="dm-dual-timeline" data-dm-block="dual-timeline" data-dm-risk="' + (hasActualConflict ? "caution" : "calm") + '">' +
      '<div class="dm-dt-head">' +
        '<div class="dm-dt-head-left">' +
          '<span class="dm-dt-badge">双视角时间线对比</span>' +
          '<span class="dm-dt-title">' + esc(title) + "</span>" +
        "</div>" +
        '<span class="dm-ai-notice-pill" data-dm-ai-notice="true" title="时间线与核对提示由 AI 辅助整理，请业务人员核对时间节点与客观事实后再确认生成">AI 生成 · 请注意审核</span>' +
      "</div>" +
      extraHtml +
      swimlaneHtml +
      renderDateAlignedComparison(systemTitle, verifiedTitle, parsed.systemItems, parsed.verifiedItems, esc, decorators) +
      summaryHtml +
      alertsWrapHtml +
      footerHtml +
    "</section>"
  );
}

  /* ---- src/blocks/verdict-banner.js ---- */
/**
 * Block #1: verdict-banner (状态结论摘要卡)
 * Status tones:
 *   pass (绿通过) | reject (红驳回) | hit (蓝已触发) | pending (琥珀待补) | clear (灰未触发)
 * Features: status pill + multi-colored content type capsules + concise summary.
 */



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

function renderVerdictBannerBlock(section, ctx) {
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

  /* ---- src/blocks/metric-grid.js ---- */
/**
 * Block #3: metric-grid (自适应 2/3/4 列结论卡片网格)
 * Specialized support for 研判四宫格 (有无异常 / 是否整改 / 问题分类 / 责任归属)
 * plus automatic fallback to general 2/3/4 column key-value metric grids.
 */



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

function extractJudgeVerdictCards(bodyText) {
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

function renderMetricGridHtml(cards, cols, esc = escapeHtml) {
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

function renderMetricGridBlock(section, ctx) {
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

  /* ---- src/blocks/collapsible-report.js ---- */
/**
 * Block #2: collapsible-report (可展开完整报告卡)
 * - Default collapsed (<details>), rotating chevron & auto-extracted dimension pills.
 * - Streaming-safe: when isStreaming && section.isLast, shows pulsing "正在生成分析详情…"
 *   live state, then smoothly settles into a collapsed drawer once stream finishes.
 */




function extractDimensionPills(bodyText, props) {
  if (Array.isArray(props.dimensions) && props.dimensions.length > 0) {
    return props.dimensions.slice(0, 5);
  }
  const lines = String(bodyText || "").replace(/\r\n/g, "\n").split("\n");
  const dims = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^```/.test(t)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !t) continue;

    // #### 维度标题 or 1. **维度标题**：...
    const h4 = /^#{4,6}\s+(.+)$/.exec(t);
    if (h4) {
      const clean = stripHeadingBrackets(h4[1])
        .replace(/^(?:\d+[.、．]|[一二三四五六七八九十]+[、.．])\s*/, "")
        .replace(/\*\*/g, "")
        .split(/[：:（(]/)[0]
        .trim();
      if (clean && clean.length <= 16 && !dims.includes(clean)) dims.push(clean);
      continue;
    }
    const boldNum = /^(?:\d+[.、．]|[-*•])\s+\*\*([^*\n：:]{2,14})\*\*/.exec(t);
    if (boldNum) {
      const clean = boldNum[1].trim();
      if (clean && !dims.includes(clean)) dims.push(clean);
    }
  }
  return dims;
}

function renderCollapsibleReportBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = props.title || section.title || "完整分析报告";
  const body = String(section.body || "").trim();
  const isStreaming = Boolean(ctx && ctx.isStreaming);
  const isActivelyStreaming = isStreaming && Boolean(section.isLast);

  // Streaming active state: calm status bar + optional live preview
  if (isActivelyStreaming) {
    const streamingLabel = props.streamingLabel || "正在生成分析详情…";
    const previewHtml = body
      ? applyDecorators(renderMarkdown(normalizePlainKvLines(body), esc, { isStreaming: true }), ctx && ctx.decorators)
      : '<div class="dm-empty">正在逐项输出核查细节，完成后自动收纳为折叠详情…</div>';

    return (
      '<div class="dm-collapsible-report is-streaming" data-dm-block="collapsible-report" data-dm-streaming="true">' +
        '<div class="dm-report-streaming-bar">' +
          '<span class="dm-report-head-left">' +
            '<span class="dm-pulse-dot" aria-hidden="true"></span>' +
            '<span class="dm-report-title">' + esc(title) + "</span>" +
          "</span>" +
          '<span class="dm-report-streaming-status">' + esc(streamingLabel) + "</span>" +
        "</div>" +
        '<div class="dm-report-streaming-preview">' + previewHtml + "</div>" +
      "</div>"
    );
  }

  const defaultOpen =
    props.defaultOpen !== undefined
      ? Boolean(props.defaultOpen)
      : Boolean(ctx && ctx.options && ctx.options.defaultCollapseOpen);
  const openAttr = defaultOpen ? " open" : "";

  const dims = extractDimensionPills(body, props);
  const visibleDims = dims.slice(0, 4);
  const extraCount = dims.length > 4 ? dims.length - 4 : 0;

  const dimsHtml =
    visibleDims.length > 0
      ? '<span class="dm-report-dims">' +
        visibleDims.map((d) => '<span class="dm-report-dim-pill">' + esc(d) + "</span>").join("") +
        (extraCount > 0 ? '<span class="dm-report-dim-pill">+' + extraCount + "</span>" : "") +
        "</span>"
      : "";

  const bodyHtml = body
    ? renderBodyWithInlineCallouts(body, "report", ctx)
    : '<div class="dm-empty">（暂无详情内容）</div>';

  return (
    '<details class="dm-collapsible-report" data-dm-block="collapsible-report" data-dm-title="' + escapeAttr(title) + '"' + openAttr + ">" +
      '<summary class="dm-report-head">' +
        '<span class="dm-report-head-left">' +
          '<span class="dm-report-icon" aria-hidden="true">▤</span>' +
          '<span class="dm-report-title">' + esc(title) + "</span>" +
          dimsHtml +
        "</span>" +
        '<span class="dm-report-head-right">' +
          '<span class="dm-report-toggle-hint"><span class="dm-hint-closed">展开详情</span><span class="dm-hint-open">收起</span></span>' +
          '<span class="dm-report-chevron" aria-hidden="true">▾</span>' +
        "</span>" +
      "</summary>" +
      '<div class="dm-report-body">' + bodyHtml + "</div>" +
    "</details>"
  );
}

  /* ---- src/blocks/scenario-cards.js ---- */
/**
 * Block #4: scenario-cards (历史相似场景卡片组)
 * Each card displays:
 *   - Title + associated rule capsules
 *   - 3-row structured layout: 问题情况 / 根因原因 / 处置措施
 *   - 「按此场景填写」 action button triggering onAction("select-scenario", payload)
 */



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
    let cleanTitle = String(title || "").replace(/\*\*/g, "").replace(/^【|】$/g, "").trim();
    const inlineRules = [];
    // Extract leading inline rule qualifier like "(对应第1、2条规则)：场景名" or "（对应第N条规则）: 场景名"
    const leadRuleM = /^[（(]([^）)\n]{2,28})[）)]\s*[：:.\-—]?\s*(.+)$/.exec(cleanTitle);
    if (leadRuleM && /规则|全部/.test(leadRuleM[1])) {
      inlineRules.push(...splitRules(leadRuleM[1]));
      cleanTitle = leadRuleM[2].trim();
    } else {
      // Also support trailing "(对应第N条规则)"
      const tailRuleM = /^(.+?)\s*[（(]([^）)\n]{2,28})[）)]$/.exec(cleanTitle);
      if (tailRuleM && /规则|全部/.test(tailRuleM[2])) {
        inlineRules.push(...splitRules(tailRuleM[2]));
        cleanTitle = tailRuleM[1].trim();
      }
    }
    current = {
      index: scenarios.length + 1,
      title: cleanTitle,
      rules: inlineRules,
      problem: "",
      rootCause: "",
      measure: "",
      basis: "",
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

    const basisM = /^(?:\*\*)?(?:参考依据|判断依据|政策依据|制度依据|规则依据)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(stripped);
    if (basisM) {
      current.basis = current.basis ? current.basis + " " + basisM[1].trim() : basisM[1].trim();
      continue;
    }

    current.extraLines.push(stripped);
  }

  if (current) scenarios.push(current);
  return scenarios.filter((sc) => sc.problem || sc.rootCause || sc.measure || sc.basis || sc.extraLines.length > 0);
}

function renderScenarioCardsBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = props.title || section.title || "历史相似场景参考";
  const body = String(section.body || "").trim();
  const actionLabel =
    (ctx && ctx.options && ctx.options.scenarioActionLabel) || props.actionLabel || "按此场景填写";
  const scenarios = parseScenarios(body);

  const canMatrix = scenarios.length >= 2;
  const defaultView =
    canMatrix && (props.defaultView === "matrix" || (ctx && ctx.options && ctx.options.scenarioView === "matrix"))
      ? "matrix"
      : "cards";

  const viewToggleHtml = canMatrix
    ? '<div class="dm-scenario-view-switch" role="group" aria-label="场景对比视图切换">' +
        '<button type="button" class="dm-view-tab' + (defaultView === "cards" ? " is-active" : "") + '" data-dm-action="switch-scenario-view" data-dm-scenario-target="cards">卡片并排</button>' +
        '<button type="button" class="dm-view-tab' + (defaultView === "matrix" ? " is-active" : "") + '" data-dm-action="switch-scenario-view" data-dm-scenario-target="matrix">横向对比矩阵</button>' +
      "</div>"
    : "";

  const headerHtml =
    props.showHeader === false || !title
      ? ""
      : '<div class="dm-sem-head dm-scenario-section-head">' +
          '<span class="dm-sem-badge" style="color:var(--dm-color-brand)">' +
            '<span class="dm-sem-icon" aria-hidden="true">◈</span>' +
            "<span>" + esc(title) + "</span>" +
          "</span>" +
          '<span class="dm-sem-rule" style="background:linear-gradient(90deg, rgba(11,122,105,0.58) 0%, rgba(11,122,105,0.12) 100%)" aria-hidden="true"></span>' +
          viewToggleHtml +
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
        basis: sc.basis,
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
      if (sc.basis) {
        rows.push(
          '<div class="dm-scenario-row">' +
            '<span class="dm-scenario-row-label row-basis">参考依据</span>' +
            '<span class="dm-scenario-row-val">' + applyDecorators(renderInlineMarkdown(sc.basis, esc), ctx && ctx.decorators) + "</span>" +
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

  // Build horizontal comparison matrix when >=2 scenarios exist
  let matrixHtml = "";
  if (canMatrix) {
    const dimDefs = [
      {
        key: "rules",
        label: "对应规则",
        cls: "row-rule",
        hasAny: scenarios.some((sc) => sc.rules.length > 0),
        renderCell: (sc) =>
          sc.rules.length > 0
            ? sc.rules.map((r) => '<span class="dm-scenario-rule-pill">' + esc(r) + "</span>").join(" ")
            : '<span class="dm-matrix-empty">—</span>'
      },
      {
        key: "problem",
        label: "问题情况",
        cls: "row-problem",
        hasAny: scenarios.some((sc) => Boolean(sc.problem)),
        renderCell: (sc) =>
          sc.problem
            ? applyDecorators(renderInlineMarkdown(sc.problem, esc), ctx && ctx.decorators)
            : '<span class="dm-matrix-empty">—</span>'
      },
      {
        key: "rootCause",
        label: "根因原因",
        cls: "row-cause",
        hasAny: scenarios.some((sc) => Boolean(sc.rootCause)),
        renderCell: (sc) =>
          sc.rootCause
            ? applyDecorators(renderInlineMarkdown(sc.rootCause, esc), ctx && ctx.decorators)
            : '<span class="dm-matrix-empty">—</span>'
      },
      {
        key: "measure",
        label: "处置措施",
        cls: "row-measure",
        hasAny: scenarios.some((sc) => Boolean(sc.measure)),
        renderCell: (sc) =>
          sc.measure
            ? applyDecorators(renderInlineMarkdown(sc.measure, esc), ctx && ctx.decorators)
            : '<span class="dm-matrix-empty">—</span>'
      },
      {
        key: "basis",
        label: "参考依据",
        cls: "row-basis",
        hasAny: scenarios.some((sc) => Boolean(sc.basis)),
        renderCell: (sc) =>
          sc.basis
            ? applyDecorators(renderInlineMarkdown(sc.basis, esc), ctx && ctx.decorators)
            : '<span class="dm-matrix-empty">—</span>'
      }
    ].filter((d) => d.hasAny);

    const headCols = scenarios
      .map((sc, idx) => {
        const payload = {
          index: idx + 1,
          title: sc.title,
          rules: sc.rules,
          problem: sc.problem,
          rootCause: sc.rootCause,
          measure: sc.measure,
          basis: sc.basis,
          rawText: sc.rawLines.join("\n")
        };
        return (
          '<th class="dm-matrix-col-head" data-dm-scenario-index="' + (idx + 1) + '">' +
            '<div class="dm-matrix-col-title-row">' +
              '<span class="dm-scenario-index">场景 ' + (idx + 1) + "</span>" +
              '<button type="button" class="dm-btn dm-btn-brand dm-btn-xs" data-dm-action="select-scenario" data-dm-payload="' + encodePayload(payload) + '">' +
                "<span>" + esc(actionLabel) + "</span>" +
              "</button>" +
            "</div>" +
            '<div class="dm-matrix-col-name">' + esc(sc.title) + "</div>" +
          "</th>"
        );
      })
      .join("");

    const bodyRows = dimDefs
      .map((dim) => {
        const cells = scenarios
          .map((sc) => '<td class="dm-matrix-cell">' + dim.renderCell(sc) + "</td>")
          .join("");
        return (
          "<tr>" +
            '<th scope="row" class="dm-matrix-dim-cell"><span class="dm-scenario-row-label ' + dim.cls + '">' + esc(dim.label) + "</span></th>" +
            cells +
          "</tr>"
        );
      })
      .join("");

    matrixHtml =
      '<div class="dm-scenario-matrix-wrap">' +
        '<table class="dm-scenario-matrix">' +
          "<thead><tr><th class=\"dm-matrix-corner\">对比维度</th>" + headCols + "</tr></thead>" +
          "<tbody>" + bodyRows + "</tbody>" +
        "</table>" +
      "</div>";
  }

  return (
    '<section class="dm-scenario-wrap" data-dm-block="scenario-cards" data-dm-scenario-view="' + defaultView + '">' +
      headerHtml +
      '<div class="dm-scenario-list' + (canMatrix ? " dm-scenario-grid" : "") + '">' + cardsHtml + "</div>" +
      matrixHtml +
    "</section>"
  );
}

  /* ---- src/blocks/checklist-card.js ---- */
/**
 * Block #5: checklist-card (交互勾选清单卡)
 * Designed for 「建议补充核实的信息」「待补充的工单信息」.
 * Supports checkboxes, required/optional tags, and live progress badge (e.g. 已核实 2/4).
 */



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

function extractChecklistShortTitle(text) {
  const clean = String(text || "").replace(/\*\*/g, "").trim();
  const colonIdx = clean.search(/[：:]/);
  if (colonIdx > 0 && colonIdx <= 28) {
    return clean.slice(0, colonIdx).trim();
  }
  return clean.length > 24 ? clean.slice(0, 24) + "…" : clean;
}

function renderChecklistCardBlock(section, ctx) {
  const esc = (ctx && ctx.escapeHtml) || escapeHtml;
  const props = section.props || {};
  const title = props.title || section.title || "待核实事项清单";
  const progressLabel = props.label || props.progressLabel || (/待补充|缺失/.test(title) ? "已补充" : "已核实");
  const tone = props.tone || (/待补充|缺失/.test(title) ? "warning" : "brand");
  const optsEditable = ctx && ctx.options && ctx.options.editableChecklist;
  const editable =
    optsEditable !== undefined
      ? Boolean(optsEditable)
      : props.editable !== undefined
        ? Boolean(props.editable)
        : false;
  const inputPlaceholder =
    props.inputPlaceholder || "填写本项核实到的实际情况、流程编号或办理时间（选填，填写后自动勾选）…";
  const submitLabel = props.submitLabel || "提交补充信息并核实";
  const fillLabel = props.fillLabel || "填入下方输入框";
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
      const shortTitle = extractChecklistShortTitle(it.text);
      const inputHtml = editable
        ? '<div class="dm-checklist-input-wrap">' +
            '<textarea class="dm-checklist-input" rows="1" data-dm-check-input="true" data-dm-check-index="' +
              it.index +
              '" data-dm-check-title="' +
              escapeAttr(shortTitle) +
              '" data-dm-check-text="' +
              escapeAttr(it.text) +
              '" placeholder="' +
              escapeAttr(inputPlaceholder) +
              '"></textarea>' +
          "</div>"
        : "";
      return (
        '<li class="' + itemCls + '" data-dm-check-row="' + it.index + '">' +
          '<label class="dm-checklist-label">' +
            '<input type="checkbox" class="dm-checklist-checkbox" data-dm-check-item="true" data-dm-check-index="' +
              it.index +
              '" data-dm-check-title="' +
              escapeAttr(shortTitle) +
              '" data-dm-check-text="' +
              escapeAttr(it.text) +
              '"' +
              checkedAttr +
            " />" +
            '<span class="dm-checklist-content">' + tagHtml + contentHtml + "</span>" +
          "</label>" +
          inputHtml +
        "</li>"
      );
    })
    .join("");

  const leadHtml = parsed.leadText
    ? '<div class="dm-checklist-lead">' +
      applyDecorators(renderInlineMarkdown(parsed.leadText, esc), ctx && ctx.decorators) +
      "</div>"
    : "";

  const footHtml = editable
    ? '<div class="dm-checklist-foot">' +
        '<span class="dm-checklist-foot-hint" data-dm-checklist-filled="true">在各项下方填写核实情况，支持逐条补充后一键提交核实</span>' +
        '<div class="dm-checklist-foot-actions">' +
          '<button type="button" class="dm-btn" data-dm-action="fill-checklist-feedback">' +
            "<span>" + esc(fillLabel) + "</span>" +
          "</button>" +
          '<button type="button" class="dm-btn dm-btn-primary" data-dm-action="submit-checklist-feedback">' +
            "<span>" + esc(submitLabel) + "</span>" +
          "</button>" +
        "</div>" +
      "</div>"
    : "";

  return (
    '<section class="dm-checklist-card tone-' + esc(tone) + (editable ? " is-editable" : "") + '" data-dm-block="checklist-card" data-dm-checklist-title="' + escapeAttr(title) + '" data-dm-progress-label="' + escapeAttr(progressLabel) + '" data-dm-editable="' + (editable ? "1" : "0") + '">' +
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
      footHtml +
    "</section>"
  );
}

  /* ---- src/blocks/draft-card.js ---- */
/**
 * Block #6: draft-card (模板/话术交付卡)
 * Designed for 「一段话回单参考模板」「为您整理的一段话回单」「退回建议话术」.
 * Built-in top-right one-click copy button with instant feedback + configurable action buttons.
 */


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

function renderDraftCardBlock(section, ctx) {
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

  /* ---- src/blocks/sem-section.js ---- */
/**
 * Block #7: sem-section (通用语义分割栏目)
 * Inherits and generalizes workbench `chat-sem-block`:
 *   icon + colored semantic badge + optional index chip + optional title + gradient divider + body.
 */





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

function renderSemSectionBlock(section, ctx) {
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

  /* ---- src/blocks/index.js ---- */
/**
 * Registers all 10 built-in atomic message blocks into the registry.
 */












function registerBuiltinBlocks() {
  registerBlock("verdict-banner", renderVerdictBannerBlock);
  registerBlock("collapsible-report", renderCollapsibleReportBlock);
  registerBlock("metric-grid", renderMetricGridBlock);
  registerBlock("scenario-cards", renderScenarioCardsBlock);
  registerBlock("checklist-card", renderChecklistCardBlock);
  registerBlock("draft-card", renderDraftCardBlock);
  registerBlock("sem-section", renderSemSectionBlock);
  registerBlock("callout", renderCalloutBlock);
  registerBlock("process-timeline", renderProcessTimelineBlock);
  registerBlock("citation-chips", renderCitationChipsBlock);
  registerBlock("dual-timeline", renderDualTimelineBlock);
}

  /* ---- src/presets/order-audit.js ---- */
/**
 * Preset 1: order-audit (稽查审单研判助理)
 */

const orderAuditPreset = {
  name: "order-audit",
  label: "稽查审单研判助理",
  description: "面向工单审核与自动研判：结论摘要卡 + 默认折叠详报 + 退回话术卡 + 研判四宫格 + 折叠依据详情。",
  splitLabels: { left: "客观核验与完整报告", right: "审单结论、修改建议与研判" },
  decorators: { citations: true, statusChips: true, delivery: false },
  splitCodeDelivery: false,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:待补充的原因说明|待确认的工单字段|缺失原因说明)/,
      block: "callout",
      props: { tone: "question", splitColumn: "right" }
    },
    {
      match: /^(?:审核结论|审核结果|审单结论|初步审核结论|回单审核结论)/,
      block: "verdict-banner",
      props: { aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:缺失信息与闭环风险提示|缺失与闭环风险提示|缺失信息、材料与逻辑闭环风险提示|风险与缺失提示)/,
      block: "callout",
      props: { tone: "conflict", badge: "缺失与闭环风险提示", aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:合理修改建议|修改建议|补充修改建议|基于研判规则库的修改建议)/,
      block: "callout",
      props: { tone: "suggestion", badge: "合理修改建议", splitColumn: "right" }
    },
    {
      match: /^(?:完整审核报告|详细审核报告|审核详情|审核明细报告|审核报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成分析详情…", splitColumn: "left" }
    },
    {
      match: /^(?:退回建议话术|驳回建议话术|退回话术|退回整改话术|建议退回话术)/,
      block: "draft-card",
      props: {
        tone: "danger",
        badge: "退回话术",
        actions: ["fill-reject"],
        aiNotice: true,
        hint: "可直接一键复制或填入审单退回意见框；内容由 AI 生成，发送前请注意审核",
        splitColumn: "right"
      }
    },
    {
      match: /^(?:研判结论|工单研判结论|综合研判结论)/,
      block: "metric-grid",
      props: { cols: 4, showHeader: true, splitColumn: "right" }
    },
    {
      match: /^(?:研判与依据详情|研判详情|研判依据详情|依据与研判详情|完整研判报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成研判与依据详情…", splitColumn: "left" }
    },
    {
      match: /^(?:问题描述情况|规则触发情况)/,
      block: "verdict-banner",
      props: { splitColumn: "left" }
    },
    {
      match: /^(?:整改路径|整改建议|处置建议)/,
      block: "sem-section",
      props: { semanticKey: "remediation", splitColumn: "right" }
    },
    {
      match: /^(?:补充提醒|注意事项|操作提示|温馨提示)/,
      block: "callout",
      props: { tone: "tip", splitColumn: "right" }
    }
  ]
};

  /* ---- src/presets/field-guide.js ---- */
/**
 * Preset 2: field-guide (基层回单引导助理)
 */

const fieldGuidePreset = {
  name: "field-guide",
  label: "基层回单引导助理",
  description: "面向基层班组回单填写引导：触发摘要卡 + 后台隐式匹配后的一句定结论场景甄别确认 + 精准分层信息补充说明 + 核实确认说明 + 一段话回单交付卡 + 预检结论卡。",
  splitLabels: { left: "工单核验与事实基准", right: "场景甄别、信息补充与完整回单" },
  decorators: { citations: true, statusChips: true, delivery: false },
  splitCodeDelivery: false,
  collapseLongCode: false,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:问题描述情况|问题描述核查|规则触发情况|问题核查情况)/,
      block: "verdict-banner",
      props: {
        aiNotice: "以上问题描述由 AI 辅助整理，仅帮助了解当前异常情况，请注意审核核对客观字段与时长",
        splitColumn: "left"
      }
    },
    {
      match: /^(?:异常与核实时间线对照|系统与核实时间线对照|时间线对照|异常与核实时间线|双轨时间线对照|核实时间线对照)/,
      block: "dual-timeline",
      props: { splitColumn: "right" }
    },
    {
      match: /^(?:时间线逻辑审核|时间线逻辑核对|时间线审核提醒|时间线核对提示|逻辑与佐证校验提示|核实风险提醒)/,
      block: "callout",
      props: { tone: "tip", badge: "时间线核对提示", aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:佐证材料补充建议|佐证材料参考|材料补充建议|建议补充佐证材料)/,
      block: "callout",
      props: { tone: "info", badge: "佐证材料参考（可选非必须）", splitColumn: "right" }
    },
    {
      match: /^(?:为您生成的原因说明|生成的原因说明|原因说明草稿|通用原因说明|为您整理的一段话回单|整理后的回单内容)/,
      block: "draft-card",
      props: {
        tone: "brand",
        badge: "原因说明",
        actions: [],
        aiNotice: "以上原因说明由 AI 辅助生成，复制粘贴前请务必核对关键对象标识、单号、起止时间与差错影响周期",
        hint: "已按四大章节整理完成，点击右上角一键复制粘贴即可",
        splitColumn: "right"
      }
    },
    {
      match: /^(?:工单异常情况简明说明|工单有无异常简明说明|异常情况简明说明|工单异常简明判断)/,
      block: "callout",
      props: { tone: "info", badge: "工单异常简明说明", aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:场景甄别确认|一句定结论确认|场景判断确认|当前工单场景确认)/,
      block: "callout",
      props: { tone: "brand", badge: "场景甄别确认", splitColumn: "right" }
    },
    {
      match: /^(?:信息补充说明|信息补充引导|补充信息引导|进一步信息补充)/,
      block: "callout",
      props: { tone: "brand", badge: "信息补充说明", splitColumn: "right" }
    },
    {
      match: /^(?:场景方向引导|场景补充引导|围绕所选场景补充|请顺着以下方向补充)/,
      block: "callout",
      props: { tone: "brand", badge: "场景方向引导", splitColumn: "right" }
    },
    {
      match: /^(?:核实信息梳理与确认说明|核实情况确认|核实说明与追问|反馈核对与确认说明)/,
      block: "callout",
      props: { tone: "info", badge: "核实确认说明", splitColumn: "right" }
    },
    {
      match: /^(?:已核实与待补条件|待补充的核实条件|条件核对清单|必填条件清单)/,
      block: "checklist-card",
      props: { progressLabel: "已满足", tone: "warning", editable: true, splitColumn: "right" }
    },
    {
      match: /^(?:重点提醒与问题|风险与问题提醒|重要提醒与问题|问题与提醒|核对提醒与问题)/,
      block: "callout",
      props: { tone: "warning", badge: "重点提醒与问题", aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:待补充的工单信息|待补充信息|缺失工单信息|缺失字段清单|待补全字段)/,
      block: "checklist-card",
      props: { progressLabel: "已补充", tone: "warning", editable: true, splitColumn: "right" }
    },
    {
      match: /^(?:历史相似场景参考|历史相似场景|相似场景参考|典型相似案例|相似历史案例)/,
      block: "scenario-cards",
      props: { actionLabel: "按此场景填写", splitColumn: "left" }
    },
    {
      match: /^(?:建议补充核实的信息|建议核实信息|需核实事项|现场核实清单|建议核实清单)/,
      block: "checklist-card",
      props: { progressLabel: "已核实", tone: "brand", editable: true, splitColumn: "right" }
    },
    {
      match: /^(?:一段话回单参考模板|回单参考模板|回单话术参考)/,
      block: "draft-card",
      props: {
        tone: "brand",
        badge: "回单模板",
        actions: [],
        aiNotice: true,
        hint: "可直接一键复制粘贴；内容由 AI 生成，提交前请注意审核核对",
        splitColumn: "right"
      }
    },
    {
      match: /^(?:回单预检结果|预检结果|回单预检结论|预检结论)/,
      block: "verdict-banner",
      props: { aiNotice: true, splitColumn: "right" }
    },
    {
      match: /^(?:完整预检详情|预检明细报告|详细核验报告)/,
      block: "collapsible-report",
      props: { defaultOpen: false, streamingLabel: "正在生成预检详情…", splitColumn: "left" }
    },
    {
      match: /^(?:补充提醒|填写提示|注意事项|温馨提示)/,
      block: "callout",
      props: { tone: "tip", splitColumn: "right" }
    }
  ]
};

  /* ---- src/presets/kb-optimizer.js ---- */
/**
 * Preset 3: kb-optimizer (知识库优化助理)
 * Compatible with workbench 8 semantic sections + KB code block delivery & deduplication.
 */

const kbOptimizerPreset = {
  name: "kb-optimizer",
  label: "知识库优化助理",
  description: "兼容工作台 8 大语义栏目（整体结论/存在的问题/优化方案/规则解析/依据解读/待确认/补充提醒/更新后的内容）与知识库代码块折叠交付。",
  decorators: { citations: true, statusChips: true, delivery: true },
  splitCodeDelivery: true,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:更新后的内容|最终更新|最终结果|最终版本|交付结果|更新结果|变更摘要|变更汇总|生成结果|已完成更新)/,
      block: "sem-section",
      props: { semanticKey: "delivery", hideTitle: true }
    },
    {
      match: /^(?:发布前逻辑一致性评测|逻辑一致性评测|发布就绪评测|一致性评测)/,
      block: "sem-section",
      props: { semanticKey: "readiness", hideTitle: true }
    },
    {
      match: /^(?:优化方案|知识库优化方案|调整方案|修改方案|修订方案)/,
      block: "sem-section",
      props: { semanticKey: "plan", hideTitle: true }
    },
    {
      match: /^(?:修改建议|优化建议|参考建议|推荐方案|建议方案|改进建议|处理建议|建议)/,
      block: "sem-section",
      props: { semanticKey: "suggestion", hideTitle: true }
    },
    {
      match: /^(?:规则与口径解析|口径解析|规则解析|规则说明|背景梳理|规则背景与(?:触发)?现状梳理)/,
      block: "sem-section",
      props: { semanticKey: "rule_context", hideTitle: true }
    },
    {
      match: /^(?:依据解读|政策与制度依据|政策依据|制度依据|研判依据|依据说明|合规依据|政策引用)/,
      block: "sem-section",
      props: { semanticKey: "evidence", hideTitle: true }
    },
    {
      match: /^(?:需要您确认|待您确认|需要确认|请您确认|请您拍板|请回复确认|需确认事项|待确认|待拍板|提问|请确认|需要您定)/,
      block: "sem-section",
      props: { semanticKey: "question", hideTitle: true }
    },
    {
      match: /^(?:存在的问题|问题与不足|主要不足|主要问题|口径分歧|口径冲突|分歧与风险|冲突与风险|存在冲突|冲突事项|冲突点|口径不一致|不一致|风险提醒|影响提示|异常提醒|冲突|分歧|风险|不足)/,
      block: "sem-section",
      props: { semanticKey: "conflict", hideTitle: true }
    },
    {
      match: /^(?:补充提醒|格式提醒|格式提示|轻提示|提示|温馨提示|操作提示|下一步|回复方式|回复指引|注意事项)/,
      block: "sem-section",
      props: { semanticKey: "tip", hideTitle: true }
    },
    {
      match: /^(?:整体结论|总体结论|核心结论|测试结论|核查结论|结论|现状|陈述|概览|摘要|比对结果|保留说明|情况说明)/,
      block: "sem-section",
      props: { semanticKey: "statement", hideTitle: true }
    }
  ]
};

  /* ---- src/presets/order-test.js ---- */
/**
 * Preset 4: order-test (工单测试助理)
 * Compatible with all workbench order-test structured cards & verdict grid.
 */

const orderTestPreset = {
  name: "order-test",
  label: "工单测试助理",
  description: "兼容工作台全套工单测试卡片（暂未进入研判/问题描述触发横幅/一致性分析/研判四宫格/依据解读/整改路径/案例总结）。",
  splitLabels: { left: "规则触发与现状梳理", right: "一致性分析、研判结论与整改" },
  decorators: { citations: true, statusChips: true, delivery: false },
  splitCodeDelivery: false,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    {
      match: /^(?:暂未进入工单研判|暂停工单研判|未进入工单研判|暂不进入研判)/,
      block: "sem-section",
      props: { semanticKey: "gate_hold", hideTitle: true, splitColumn: "left" }
    },
    {
      match: /^(?:待确认的工单字段|工单字段确认|待核对字段|字段识别确认)/,
      block: "sem-section",
      props: { semanticKey: "question", badge: "待确认的工单字段", hideTitle: true, splitColumn: "left" }
    },
    {
      match: /^(?:问题描述与原因说明一致性(?:分析|比对|报告)?|原因说明一致性(?:分析|比对|报告)?|问题描述一致性(?:分析|比对))/,
      block: "sem-section",
      props: { semanticKey: "cause_consistency", hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:问题描述情况|问题描述结论|问题描述(?:核查)?|规则触发情况|触发核验结论)/,
      block: "sem-section",
      props: { semanticKey: "problem_desc", withTriggerBanner: true, hideTitle: true, splitColumn: "left" }
    },
    {
      match: /^(?:规则背景与(?:触发)?现状梳理|规则与现状梳理|触发规则现状梳理|现状梳理|规则与口径解析|规则说明)/,
      block: "sem-section",
      props: { semanticKey: "rule_context", hideTitle: true, splitColumn: "left" }
    },
    {
      match: /^(?:研判结论|工单研判结论|综合研判结论)/,
      block: "sem-section",
      props: { semanticKey: "judge_result", withVerdictGrid: true, cols: 4, hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:依据解读|政策与制度依据|政策依据|制度依据|分类与整改依据|研判依据|依据说明)/,
      block: "sem-section",
      props: { semanticKey: "evidence", hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:整改路径|整改建议与路径|整改措施与路径|整改方案|整改措施|处置路径)/,
      block: "sem-section",
      props: { semanticKey: "remediation", hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:案例总结|测试案例总结|待优化案例总结)/,
      block: "sem-section",
      props: { semanticKey: "case_handoff", hideTitle: true, splitColumn: "right" }
    },
    {
      match: /^(?:补充提醒|格式提醒|温馨提示|操作提示|注意事项)/,
      block: "sem-section",
      props: { semanticKey: "tip", hideTitle: true, splitColumn: "right" }
    }
  ]
};

  /* ---- src/presets/index.js ---- */
/**
 * Registers all 4 built-in domain presets + an `auto` smart fallback preset.
 */





const autoPreset = {
  name: "auto",
  label: "自动识别（全场景通用）",
  description: "自动识别审单研判、基层回单引导、工单测试与知识库优化等常见栏目并匹配最优积木。",
  decorators: { citations: true, statusChips: true, delivery: true },
  splitCodeDelivery: true,
  collapseLongCode: true,
  defaultSectionBlock: "sem-section",
  sections: [
    ...orderAuditPreset.sections.slice(0, 5),
    ...fieldGuidePreset.sections.slice(1, 6),
    ...orderTestPreset.sections,
    ...kbOptimizerPreset.sections
  ]
};

function registerBuiltinPresets() {
  registerPreset(orderAuditPreset.name, orderAuditPreset);
  registerPreset(fieldGuidePreset.name, fieldGuidePreset);
  registerPreset(kbOptimizerPreset.name, kbOptimizerPreset);
  registerPreset(orderTestPreset.name, orderTestPreset);
  registerPreset(autoPreset.name, autoPreset);
}

  /* ---- src/core/renderer.js ---- */
/**
 * Core message rendering pipeline: renderMessage(markdown, options) & mountMessage().
 * Orchestrates leading process timeline, preset section matching, explicit directive overrides,
 * KB delivery code splitting & deduplication, streaming-safe wrappers, and XSS protection.
 */






function deduplicateKbDeliveryBlocks(sections) {
  const deliveryIndices = [];
  for (let i = 0; i < sections.length; i++) {
    if (sections[i]._isDelivery) deliveryIndices.push(i);
  }
  if (deliveryIndices.length === 0) return sections;

  // Gather all segments across delivery sections to deduplicate repeated closed KB lib fences
  const mergedSegs = [];
  let lastProseCtx = "";
  const seenLibCount = {};
  let hasDup = false;

  for (let d = 0; d < deliveryIndices.length; d++) {
    const sec = sections[deliveryIndices[d]];
    const segs = splitTopLevelSegments(sec.body || "");
    for (let s = 0; s < segs.length; s++) {
      const sg = segs[s];
      if (sg.kind === "code") {
        const libTitle = inferCodeDeliveryTitle(lastProseCtx, sg.text);
        if (sg.closed !== false && isKnownDeliveryLibTitle(libTitle)) {
          seenLibCount[libTitle] = (seenLibCount[libTitle] || 0) + 1;
          if (seenLibCount[libTitle] >= 2) hasDup = true;
        }
        mergedSegs.push({ kind: "code", text: sg.text, closed: sg.closed, libTitle, order: d });
      } else {
        lastProseCtx = sg.text;
        mergedSegs.push({ kind: "prose", text: sg.text, order: d });
      }
    }
  }

  if (deliveryIndices.length < 2 && !hasDup) return sections;

  const lastCodeByLib = {};
  for (let i = 0; i < mergedSegs.length; i++) {
    const ms = mergedSegs[i];
    if (ms.kind === "code" && ms.closed !== false && isKnownDeliveryLibTitle(ms.libTitle)) {
      lastCodeByLib[ms.libTitle] = i;
    }
  }

  const lastOrder = deliveryIndices.length - 1;
  const finalParts = [];
  for (let i = 0; i < mergedSegs.length; i++) {
    const item = mergedSegs[i];
    if (item.kind === "code") {
      if (item.closed !== false && lastCodeByLib[item.libTitle] !== undefined && lastCodeByLib[item.libTitle] !== i) {
        continue;
      }
      finalParts.push(item.text);
    } else if (item.order === lastOrder) {
      finalParts.push(item.text);
    }
  }

  const keepIdx = deliveryIndices[deliveryIndices.length - 1];
  const result = [];
  for (let i = 0; i < sections.length; i++) {
    if (i === keepIdx) {
      result.push(Object.assign({}, sections[i], { body: finalParts.join("\n\n") }));
    } else if (!sections[i]._isDelivery) {
      result.push(sections[i]);
    }
  }
  return result;
}

function renderBlockByType(blockType, sectionData, ctx) {
  const fn = getBlock(blockType) || getBlock("sem-section");
  if (!fn) {
    return applyDecorators(renderMarkdown(sectionData.body || "", ctx.escapeHtml, { isStreaming: ctx.isStreaming }), ctx.decorators);
  }
  return fn(sectionData, ctx);
}

function wrapOutput(innerHtml, options, presetName) {
  if (options.wrapRoot === false) return innerHtml;
  const isCompact = Boolean(options.compact || options.theme === "compact");
  const clsParts = ["dm-root"];
  if (isCompact) clsParts.push("dm-compact");
  if (options.className) clsParts.push(String(options.className).trim());
  const streamCaret =
    options.isStreaming && options.showStreamingCaret !== false && !options.activeThought
      ? '<div class="dm-streaming-indicator"><span class="dm-stream-caret" aria-hidden="true"></span><span>正在生成…</span></div>'
      : "";
  return (
    '<div class="' +
    escapeAttr(clsParts.join(" ")) +
    '" data-dm-preset="' +
    escapeAttr(presetName || "auto") +
    '">' +
    innerHtml +
    streamCaret +
    "</div>"
  );
}

function renderMessage(markdown, options = {}) {
  const opts = options || {};
  const preset = getPreset(opts.preset || "auto");
  const presetName = (preset && preset.name) || "auto";
  const esc = escapeHtml;
  const isStreaming = Boolean(opts.isStreaming);
  const activeThought = String(opts.activeThought || "").trim();

  const normalized = normalizeGluedHeadings(String(markdown == null ? "" : markdown)).trim();
  const decorators =
    opts.decorators !== undefined
      ? opts.decorators
      : (preset && preset.decorators) || { citations: true, statusChips: true, delivery: false };

  const baseCtx = {
    escapeHtml: esc,
    escapeAttr,
    isStreaming,
    activeThought,
    preset,
    options: opts,
    decorators,
    collapseLongCode: Boolean(preset && preset.collapseLongCode),
    hasFormalResult: false
  };

  // Empty input with active thought -> show live process timeline
  if (!normalized) {
    if (activeThought) {
      const liveHtml = renderBlockByType(
        "process-timeline",
        { title: "思考与处理过程", body: "", props: { activeThought, isStreaming: true, hasResult: false } },
        baseCtx
      );
      const html = wrapOutput('<div class="dm-stack">' + liveHtml + "</div>", opts, presetName);
      if (opts.container) mountRenderedHtml(opts.container, html, opts);
      return html;
    }
    const emptyHtml = wrapOutput('<div class="dm-empty">（空）</div>', opts, presetName);
    if (opts.container) mountRenderedHtml(opts.container, emptyHtml, opts);
    return emptyHtml;
  }

  // Pure status placeholders
  if (normalized === "正在思考与生成..." || normalized === "（已停止生成）") {
    const statusHtml = wrapOutput('<p class="dm-status-hint">' + esc(normalized) + "</p>", opts, presetName);
    if (opts.container) mountRenderedHtml(opts.container, statusHtml, opts);
    return statusHtml;
  }

  // Request exception notice
  if (normalized.startsWith("[请求异常]")) {
    const errBlock = renderBlockByType(
      "callout",
      { title: "请求异常提醒", body: normalized, props: { tone: "conflict", badge: "异常提醒" } },
      baseCtx
    );
    const errHtml = wrapOutput('<div class="dm-stack">' + errBlock + "</div>", opts, presetName);
    if (opts.container) mountRenderedHtml(opts.container, errHtml, opts);
    return errHtml;
  }

  const parsed = parseMessageSections(normalized, (title) => matchPresetSection(preset, title));
  const hasSections = parsed.sections.length > 0;
  baseCtx.hasFormalResult = hasSections;

  const renderedBlocks = [];
  const renderedEntries = [];
  const pushBlock = (html, splitCol = "full") => {
    if (!html) return;
    renderedBlocks.push(html);
    renderedEntries.push({ html, splitCol });
  };

  // 1. Handle Preamble (leading text before first section or entire message when no sections)
  if (parsed.preamble) {
    if (hasSections) {
      const preSegs = splitTopLevelSegments(parsed.preamble);
      const leadProseParts = [];
      let prevProse = "";

      const flushLead = () => {
        const joined = leadProseParts.join("\n\n").trim();
        leadProseParts.length = 0;
        if (!joined) return;
        const steps = parseProcessSteps(joined);
        const isProcessLike =
          steps.some((st) => st.explicit) || looksLikeProcessProgressText(joined) || Boolean(activeThought);

        if (isProcessLike) {
          if (opts.omitLeadingProcess) return;
          pushBlock(
            renderBlockByType(
              "process-timeline",
              {
                title: "思考与处理过程",
                body: joined,
                props: { isStreaming, hasResult: true, activeThought }
              },
              baseCtx
            ),
            "full"
          );
        } else {
          const tipRes = extractInlineTipSentence(joined);
          if (tipRes.mainText) {
            pushBlock(
              '<div class="dm-natural-flow">' +
                applyDecorators(renderMarkdown(normalizePlainKvLines(tipRes.mainText), esc, { isStreaming }), decorators) +
              "</div>",
              "full"
            );
          }
          if (tipRes.tipText) {
            pushBlock(
              renderBlockByType(
                "callout",
                { title: tipRes.tipLabel || "补充提醒", body: tipRes.tipBody || tipRes.tipText, props: { tone: "tip" } },
                baseCtx
              ),
              "right"
            );
          }
        }
      };

      for (let i = 0; i < preSegs.length; i++) {
        const sg = preSegs[i];
        if (preset && preset.splitCodeDelivery && sg.kind === "code" && isSubstantialCodeFence(sg.text)) {
          prevProse = leadProseParts.join("\n");
          flushLead();
          pushBlock(
            renderBlockByType(
              "sem-section",
              {
                title: inferCodeDeliveryTitle(prevProse, sg.text),
                body: sg.text,
                props: { semanticKey: "delivery", hideTitle: false }
              },
              baseCtx
            ),
            "full"
          );
        } else {
          leadProseParts.push(sg.text);
        }
      }
      flushLead();
    } else {
      // No top-level sections: check if pure process steps, natural prose+code, or plain markdown
      const segs = splitTopLevelSegments(parsed.preamble);
      const hasCode = segs.some((sg) => sg.kind === "code");
      const steps = parseProcessSteps(parsed.preamble);
      const hasExplicitProcess = steps.some((st) => st.explicit);

      if (!hasCode && (hasExplicitProcess || (isStreaming && looksLikeProcessProgressText(parsed.preamble)))) {
        if (!opts.omitLeadingProcess) {
          pushBlock(
            renderBlockByType(
              "process-timeline",
              {
                title: "思考与处理过程",
                body: parsed.preamble,
                props: { isStreaming, hasResult: false, activeThought }
              },
              baseCtx
            ),
            "full"
          );
        }
      } else {
        if (activeThought) {
          pushBlock(
            renderBlockByType(
              "process-timeline",
              { title: "思考与处理过程", body: "", props: { isStreaming: true, hasResult: false, activeThought } },
              baseCtx
            ),
            "full"
          );
        }
        const naturalBody = applyDecorators(
          renderMarkdown(normalizePlainKvLines(parsed.preamble), esc, {
            isStreaming,
            collapseLongCode: Boolean(preset && preset.collapseLongCode)
          }),
          decorators
        );
        pushBlock('<div class="dm-natural-flow">' + naturalBody + "</div>", "full");
      }
    }
  } else if (activeThought && !hasSections) {
    pushBlock(
      renderBlockByType(
        "process-timeline",
        { title: "思考与处理过程", body: "", props: { isStreaming: true, hasResult: false, activeThought } },
        baseCtx
      ),
      "full"
    );
  }

  // 2. Render Structured Sections (with optional KB delivery deduplication)
  if (hasSections) {
    const preparedSections = parsed.sections.map((sec) => {
      const isDelivery = Boolean(
        (sec.matched && sec.matched.props && sec.matched.props.semanticKey === "delivery") ||
          (sec.directive && sec.directive.props && sec.directive.props.semanticKey === "delivery")
      );
      return Object.assign({}, sec, { _isDelivery: isDelivery });
    });

    const finalSections =
      preset && preset.splitCodeDelivery ? deduplicateKbDeliveryBlocks(preparedSections) : preparedSections;

    // Recompute isLast after potential deduplication
    for (let s = 0; s < finalSections.length; s++) {
      finalSections[s].isLast = s === finalSections.length - 1;
    }

    const trailingTips = [];

    for (let s = 0; s < finalSections.length; s++) {
      const sec = finalSections[s];
      const directiveBlock = sec.directive && sec.directive.blockType;
      const presetBlock = sec.matched && sec.matched.block;
      const blockType = directiveBlock || presetBlock || (preset && preset.defaultSectionBlock) || "sem-section";

      const mergedProps = Object.assign(
        {},
        (sec.matched && sec.matched.props) || {},
        (sec.directive && sec.directive.props) || {}
      );

      let secBody = sec.body || "";

      // Extract trailing conversational guidance on the very last section (only for non-draft/non-report blocks)
      if (
        sec.isLast &&
        secBody &&
        blockType === "sem-section" &&
        mergedProps.semanticKey !== "delivery" &&
        mergedProps.semanticKey !== "tip"
      ) {
        const tg = extractTrailingGuidance(secBody);
        if (tg.trailingTip) {
          secBody = tg.mainText;
          trailingTips.push(tg.trailingTip);
        }
      }

      const splitCol = mergedProps.splitColumn || "left";

      // Split substantial KB code blocks inside non-delivery sections when preset.splitCodeDelivery is enabled
      if (
        preset &&
        preset.splitCodeDelivery &&
        blockType === "sem-section" &&
        mergedProps.semanticKey !== "delivery" &&
        secBody
      ) {
        const segs = splitTopLevelSegments(secBody);
        const hasSplitCode = segs.some((sg) => sg.kind === "code" && isSubstantialCodeFence(sg.text));
        if (hasSplitCode) {
          const proseParts = [];
          let lastProse = "";
          for (let i = 0; i < segs.length; i++) {
            const sg = segs[i];
            if (sg.kind === "code" && isSubstantialCodeFence(sg.text)) {
              if (proseParts.length > 0) {
                pushBlock(
                  renderBlockByType(
                    blockType,
                    Object.assign({}, sec, { body: proseParts.join("\n\n"), props: mergedProps }),
                    baseCtx
                  ),
                  splitCol
                );
                proseParts.length = 0;
              }
              pushBlock(
                renderBlockByType(
                  "sem-section",
                  {
                    title: inferCodeDeliveryTitle(lastProse, sg.text),
                    body: sg.text,
                    props: { semanticKey: "delivery", hideTitle: false },
                    isLast: sec.isLast && i === segs.length - 1
                  },
                  baseCtx
                ),
                "full"
              );
            } else {
              lastProse = sg.text;
              proseParts.push(sg.text);
            }
          }
          if (proseParts.length > 0) {
            pushBlock(
              renderBlockByType(
                blockType,
                Object.assign({}, sec, { body: proseParts.join("\n\n"), props: mergedProps }),
                baseCtx
              ),
              splitCol
            );
          }
          continue;
        }
      }

      pushBlock(
        renderBlockByType(
          blockType,
          Object.assign({}, sec, { body: secBody, props: mergedProps }),
          baseCtx
        ),
        splitCol
      );
    }

    for (let t = 0; t < trailingTips.length; t++) {
      pushBlock(
        renderBlockByType(
          "callout",
          { title: "回复指引", body: trailingTips[t], props: { tone: "tip", badge: "回复指引" } },
          baseCtx
        ),
        "right"
      );
    }
  }

  let stackHtml = "";
  if (opts.layout === "split") {
    const fullTop = renderedEntries.filter((e) => e.splitCol === "full").map((e) => e.html);
    const leftCols = renderedEntries.filter((e) => e.splitCol === "left").map((e) => e.html);
    const rightCols = renderedEntries.filter((e) => e.splitCol === "right").map((e) => e.html);

    if (leftCols.length > 0 && rightCols.length > 0) {
      const splitLabels = (preset && preset.splitLabels) || {
        left: "事实核验与参考",
        right: "核实填报与结论"
      };
      const topHtml = fullTop.length > 0 ? '<div class="dm-split-top dm-stack">' + fullTop.join("") + "</div>" : "";
      stackHtml =
        topHtml +
        '<div class="dm-split-layout" data-dm-layout="split">' +
          '<div class="dm-split-col dm-split-col-left">' +
            '<div class="dm-split-col-head"><span class="dm-split-col-dot is-left"></span><span>' + esc(splitLabels.left) + "</span></div>" +
            '<div class="dm-stack">' + leftCols.join("") + "</div>" +
          "</div>" +
          '<div class="dm-split-col dm-split-col-right">' +
            '<div class="dm-split-col-head"><span class="dm-split-col-dot is-right"></span><span>' + esc(splitLabels.right) + "</span></div>" +
            '<div class="dm-stack">' + rightCols.join("") + "</div>" +
          "</div>" +
        "</div>";
    } else {
      stackHtml = '<div class="dm-stack">' + renderedBlocks.filter(Boolean).join("") + "</div>";
    }
  } else {
    stackHtml = '<div class="dm-stack">' + renderedBlocks.filter(Boolean).join("") + "</div>";
  }

  const finalHtml = wrapOutput(stackHtml, opts, presetName);

  if (opts.container) {
    mountRenderedHtml(opts.container, finalHtml, opts);
  }
  return finalHtml;
}

const boundCleanups = new WeakMap();

function mountRenderedHtml(containerEl, html, opts) {
  if (!containerEl || typeof containerEl !== "object") return null;
  containerEl.innerHTML = html;
  const prevCleanup = boundCleanups.get(containerEl);
  if (typeof prevCleanup === "function") prevCleanup();
  const unbind = bindInteractions(containerEl, {
    onAction: opts.onAction,
    onCopy: opts.onCopy,
    onChecklistChange: opts.onChecklistChange,
    onChecklistInput: opts.onChecklistInput,
    onChecklistSubmit: opts.onChecklistSubmit,
    onChecklistFill: opts.onChecklistFill,
    onSelectScenario: opts.onSelectScenario,
    onToggle: opts.onToggle,
    onConfirmTimeline: opts.onConfirmTimeline,
    onSupplementTimeline: opts.onSupplementTimeline,
    onCustomAction: opts.onCustomAction
  });
  boundCleanups.set(containerEl, unbind);
  return unbind;
}

function mountMessage(containerEl, markdown, options = {}) {
  const html = renderMessage(markdown, Object.assign({}, options, { container: null }));
  return mountRenderedHtml(containerEl, html, options);
}

  /* ---- src/adapters/vue3.js ---- */
/**
 * Lightweight Vue 3 Adapter for dify-agent-message-kit.
 * Zero hard bundler dependency on "vue":
 *  - In Vite / Webpack Vue 3 apps: call `createDifyMessageView(h)` with `import { h } from 'vue'`
 *    or import the ready-made SFC `DifyMessageView.vue`.
 *  - In CDN / global Vue 3 apps (`window.Vue`): use `DifyMessageView` directly.
 */


const COMPONENT_PROPS = {
  content: { type: String, default: "" },
  preset: { type: [String, Object], default: "auto" },
  isStreaming: { type: Boolean, default: false },
  activeThought: { type: String, default: "" },
  compact: { type: Boolean, default: false },
  defaultCollapseOpen: { type: Boolean, default: false },
  omitLeadingProcess: { type: Boolean, default: false },
  showStreamingCaret: { type: Boolean, default: true },
  className: { type: String, default: "" }
};

const COMPONENT_EMITS = ["action", "copy", "checklist-change", "select-scenario", "toggle"];

function buildComponentDefinition(hFn) {
  const def = {
    name: "DifyMessageView",
    props: COMPONENT_PROPS,
    emits: COMPONENT_EMITS,
    computed: {
      renderedHtml() {
        return renderMessage(this.content, {
          preset: this.preset,
          isStreaming: this.isStreaming,
          activeThought: this.activeThought,
          compact: this.compact,
          defaultCollapseOpen: this.defaultCollapseOpen,
          omitLeadingProcess: this.omitLeadingProcess,
          showStreamingCaret: this.showStreamingCaret,
          className: this.className
        });
      }
    },
    mounted() {
      this._dmBind();
    },
    beforeUnmount() {
      if (typeof this._dmUnbind === "function") {
        this._dmUnbind();
        this._dmUnbind = null;
      }
    },
    methods: {
      _dmBind() {
        if (typeof this._dmUnbind === "function") {
          this._dmUnbind();
        }
        const host = this.$refs && this.$refs.hostEl;
        if (!host) return;
        this._dmUnbind = bindInteractions(host, {
          onAction: (action, payload) => this.$emit("action", { action, payload }),
          onCopy: (payload) => this.$emit("copy", payload),
          onChecklistChange: (payload) => this.$emit("checklist-change", payload),
          onSelectScenario: (payload) => this.$emit("select-scenario", payload),
          onToggle: (payload) => this.$emit("toggle", payload)
        });
      }
    }
  };

  if (typeof hFn === "function") {
    def.render = function render() {
      return hFn("div", {
        ref: "hostEl",
        class: "dm-vue-host",
        innerHTML: this.renderedHtml
      });
    };
  } else {
    def.render = function render() {
      const globalH =
        typeof globalThis !== "undefined" && globalThis.Vue && typeof globalThis.Vue.h === "function"
          ? globalThis.Vue.h
          : null;
      if (globalH) {
        return globalH("div", {
          ref: "hostEl",
          class: "dm-vue-host",
          innerHTML: this.renderedHtml
        });
      }
      return null;
    };
    def.template = '<div ref="hostEl" class="dm-vue-host" v-html="renderedHtml"></div>';
  }

  return def;
}

function createDifyMessageView(hFn) {
  if (typeof hFn !== "function") {
    throw new Error("createDifyMessageView(h): please pass Vue 3's `h` render function.");
  }
  return buildComponentDefinition(hFn);
}

const DifyMessageView = buildComponentDefinition(null);

const DifyMessageKitPlugin = {
  install(app, options = {}) {
    const hFn = options && typeof options.h === "function" ? options.h : null;
    const comp = hFn ? createDifyMessageView(hFn) : DifyMessageView;
    app.component(options.name || "DifyMessageView", comp);
  }
};


const VERSION = "1.1.0";
registerBuiltinBlocks();
registerBuiltinPresets();


  return {
    VERSION,
    renderMessage,
    mountMessage,
    bindInteractions,
    registerPreset,
    getPreset,
    listPresets,
    registerBlock,
    getBlock,
    listBlocks,
    matchPresetSection,
    renderMarkdown,
    renderInlineMarkdown,
    normalizePlainKvLines,
    getKvLabelTone,
    applyDecorators,
    decorateCitations,
    decorateStatusChips,
    decorateDelivery,
    renderFieldChips,
    inferCodeDeliveryTitle,
    parseDirectiveLine,
    parseProcessSteps,
    parseMessageSections,
    cleanHeadingTitle,
    normalizeGluedHeadings,
    escapeHtml,
    escapeAttr,
    sanitizeUrl,
    renderVerdictBannerBlock,
    renderCollapsibleReportBlock,
    renderMetricGridBlock,
    extractJudgeVerdictCards,
    renderScenarioCardsBlock,
    renderChecklistCardBlock,
    renderDraftCardBlock,
    renderSemSectionBlock,
    renderCalloutBlock,
    renderProcessTimelineBlock,
    renderCitationChipsBlock,
    renderDualTimelineBlock,
    orderAuditPreset,
    fieldGuidePreset,
    kbOptimizerPreset,
    orderTestPreset,
    autoPreset,
    createDifyMessageView,
    DifyMessageView,
    DifyMessageKitPlugin
  };
});
