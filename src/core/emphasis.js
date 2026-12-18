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

export function emphasizeKeyNoticeHtml(html) {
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
