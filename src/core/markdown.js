/**
 * Streaming-safe structured Markdown renderer with strict XSS escaping.
 * Handles unclosed fences, partial GFM tables, nested lists, KV blocks,
 * subrules, blockquotes, and inline formatting cleanly.
 */

import { escapeHtml, escapeAttr, sanitizeUrl } from "./escape.js";
import { stripKvQualifiers, renderFieldChips, inferCodeBlockLabel } from "./decorators.js";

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

export function trimBlankBounds(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && String(lines[start] || "").trim() === "") start++;
  while (end > start && String(lines[end - 1] || "").trim() === "") end--;
  return lines.slice(start, end).join("\n");
}

export function stripHeadingBrackets(title) {
  const t = String(title || "").trim();
  const m = /^【([^】]+)】$/.exec(t);
  return m ? m[1].trim() : t;
}

export function getLineIndent(line) {
  const m = /^([ \t]*)/.exec(String(line || ""));
  return m ? m[1].replace(/\t/g, "  ").length : 0;
}

export function dedentBlockLines(lines) {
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

export function getKvLabelTone(label) {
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

export function isTableDelimiter(line) {
  const t = String(line || "").trim();
  return TABLE_DELIM_REGEX.test(t) || SINGLE_COL_DELIM_REGEX.test(t);
}

export function splitTableCells(line) {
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

export function parseBulletKv(itemText) {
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

export function normalizePlainKvLines(text) {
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

export function renderInlineMarkdown(rawText, esc = escapeHtml) {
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

export function splitTopLevelSegments(rawText) {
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

export function isSubstantialCodeFence(codeBlockText) {
  const innerLines = String(codeBlockText || "")
    .replace(/^```[^\n]*\n?/, "")
    .replace(/\n?```\s*$/, "")
    .split("\n");
  const joined = innerLines.join("\n");
  return innerLines.length >= 3 || joined.length >= 120 || /(?:稽查主题|主题编号|^##\s+)/m.test(joined);
}

export function renderMarkdown(bodyText, esc = escapeHtml, options = {}) {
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
