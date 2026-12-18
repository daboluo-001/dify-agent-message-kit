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

import { escapeHtml, escapeAttr, encodePayload } from "../core/escape.js";
import { renderInlineMarkdown } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";
import { emphasizeKeyNoticeHtml } from "../core/emphasis.js";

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

export function renderDualTimelineBlock(section, ctx) {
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
