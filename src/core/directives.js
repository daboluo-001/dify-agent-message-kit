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

export function parseDirectiveLine(line) {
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

export function stripKnownHiddenComments(text) {
  return String(text || "").replace(/<!--\s*KB_TOOL_METRICS:[\s\S]*?-->/g, "");
}
