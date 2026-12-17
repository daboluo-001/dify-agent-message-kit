/**
 * Block #11: dual-timeline (系统视角 vs 用户核实 双泳道可视化时间线对比卡)
 * Designed for 「异常与核实时间线对照」 / 「系统与核实时间线对照」:
 * - Visual swimlane comparison chart:
 *   Top lane  = 系统视角时间线 (system sees single stagnant state span + trigger nodes)
 *   Bottom lane = 用户核实时间线 (user/actual timeline reveals intermediate hidden events & resolution)
 * - Supports both date-proportional horizontal swimlanes (with interval Gantt bars)
 *   and responsive comparative lane fallback when timestamps are non-numeric
 * - Dedicated prominent alert boxes: 「时间线逻辑审核提醒」 & 「佐证材料补充建议」
 * - Prominent AI-generated review banner
 * - Built-in action buttons: Confirm to generate cause explanation / Supplement evidence
 */

import { escapeHtml, escapeAttr, encodePayload } from "../core/escape.js";
import { renderInlineMarkdown } from "../core/markdown.js";
import { applyDecorators } from "../core/decorators.js";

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

function parseIsoTimestamp(raw) {
  const s = String(raw || "").trim();
  // Match YYYY-MM-DD or YYYY/MM/DD or YYYY年MM月DD日
  let m = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return Date.UTC(y, mo - 1, d);
    }
  }
  // Match YYYY-MM or YYYY年MM月
  m = /(\d{4})[-/.年](\d{1,2})(?:月)?(?:\s|$|[^\d])/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12) {
      return Date.UTC(y, mo - 1, 15);
    }
  }
  return null;
}

function parseTimeSpan(timeLabel, title) {
  const raw = String(timeLabel || "").trim();
  // Split interval markers: ~, 至, —, --, 到, or " - "
  const rangeM = /^(.+?)\s*(?:~|～|至|——|—|--|\s+-\s+|\s+到\s+)\s*(.+)$/.exec(raw);
  let startMs = null;
  let endMs = null;
  let isRange = /【区间】|\[区间\]|期间|持续/.test(`${raw} ${title}`);
  if (rangeM) {
    startMs = parseIsoTimestamp(rangeM[1]);
    endMs = parseIsoTimestamp(rangeM[2]);
    isRange = true;
    if (startMs != null && endMs != null && endMs < startMs) {
      const tmp = startMs;
      startMs = endMs;
      endMs = tmp;
    }
  } else {
    startMs = parseIsoTimestamp(raw);
    endMs = startMs;
  }
  return { startMs, endMs, isRange };
}

function formatUtcDate(ms) {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseTimelineItem(rawLine) {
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
  const cleanTitle = title.replace(/^【区间】\s*|^\[区间\]\s*/g, "").trim();
  const isWarning = /冲突|矛盾|倒挂|缺失|未查到|待核|异常|违规|伪整改|风险|卡滞|故障|体外循环/.test(
    `${time} ${cleanTitle} ${detail}`
  );

  return {
    time: time || "时间节点",
    title: cleanTitle,
    detail,
    source,
    sourceTone,
    isRange: span.isRange,
    startMs: span.startMs,
    endMs: span.endMs,
    isWarning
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

  let activeTrack = null; // "system" | "verified" | "summary" | "logic" | "material" | null

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) continue;

    const stripped = t.replace(/^[-*•]\s+/, "").trim();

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
      /^(?:\*\*)?(?:时间线逻辑审核|时间线审核|逻辑与佐证校验提示|逻辑与佐证提示|逻辑问题与佐证提示|逻辑与材料风险提示|逻辑校验与风险提示|风险与逻辑提示|逻辑检测提示|佐证与逻辑校验)(?:\*\*)?\s*[：:]\s*(.*)$/.exec(
        stripped
      );
    if (logicM) {
      activeTrack = "logic";
      if (logicM[1].trim()) logicReviewLines.push(logicM[1].trim());
      continue;
    }

    const matM =
      /^(?:\*\*)?(?:佐证材料补充建议|材料补充建议|建议补充佐证材料|佐证补充建议|材料与佐证建议)(?:\*\*)?\s*[：:]\s*(.*)$/.exec(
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
      const item = parseTimelineItem(t);
      if (item) systemItems.push(item);
    } else if (activeTrack === "verified") {
      const item = parseTimelineItem(t);
      if (item) verifiedItems.push(item);
    } else if (activeTrack === "summary") {
      summaryLines.push(stripped);
    } else if (activeTrack === "logic") {
      logicReviewLines.push(stripped);
    } else if (activeTrack === "material") {
      materialLines.push(stripped);
    } else {
      extraLines.push(stripped);
    }
  }

  return {
    systemItems,
    verifiedItems,
    summaryText: summaryLines.join("\n").trim(),
    logicReviewText: logicReviewLines.join("\n").trim(),
    materialText: materialLines.join("\n").trim(),
    extraText: extraLines.join("\n").trim()
  };
}

/**
 * Builds visual proportional swimlane bar chart when at least 2 distinct dates are parsed
 * across system & verified timelines, visually contrasting "single stagnant system state span"
 * against "multiple user-explained events inside the same period".
 */
function renderSwimlaneComparisonChart(systemItems, verifiedItems, esc) {
  const allTimestamps = [];
  for (const item of systemItems.concat(verifiedItems)) {
    if (item.startMs != null) allTimestamps.push(item.startMs);
    if (item.endMs != null) allTimestamps.push(item.endMs);
  }
  if (allTimestamps.length < 2) return "";

  const minMs = Math.min(...allTimestamps);
  const maxMs = Math.max(...allTimestamps);
  const spanMs = maxMs - minMs;
  if (spanMs <= 0) return "";

  const pct = (ms) => {
    const raw = ((ms - minMs) / spanMs) * 84 + 8; // keep 8% padding left & right
    return Math.max(4, Math.min(96, Math.round(raw * 10) / 10));
  };

  const renderLaneTrack = (items, kind) => {
    if (items.length === 0) {
      return '<div class="dm-swim-empty">待补充时间节点</div>';
    }
    const bars = [];
    const pins = [];
    let pinIdx = 0;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.startMs == null) continue;
      const startP = pct(it.startMs);
      const endP = it.endMs != null ? pct(it.endMs) : startP;
      const label = it.title || it.detail.slice(0, 14) || it.time;

      if (it.isRange && endP > startP + 2) {
        const rawWidthP = Math.max(8, Math.round((endP - startP) * 10) / 10);
        // Keep the bar inside the track: startP + widthP must not exceed 98%.
        const widthP = Math.max(2, Math.min(rawWidthP, Math.round((98 - startP) * 10) / 10));
        bars.push(
          '<div class="dm-swim-bar ' + (kind === "system" ? "is-system" : "is-verified") + (it.isWarning ? " is-warn" : "") + '" ' +
            'style="left:' + startP + "%;width:" + widthP + '%" ' +
            'title="' + escapeAttr(`${it.time}｜${label}${it.detail ? "：" + it.detail : ""}`) + '">' +
            '<span class="dm-swim-bar-label">' + esc(label) + "</span>" +
          "</div>"
        );
      } else {
        const staggerCls = pinIdx % 2 === 1 ? " is-alt" : "";
        pinIdx++;
        pins.push(
          '<div class="dm-swim-pin ' + (kind === "system" ? "is-system" : "is-verified") + (it.isWarning ? " is-warn" : "") + staggerCls + '" ' +
            'style="left:' + startP + '%" ' +
            'title="' + escapeAttr(`${it.time}｜${label}${it.detail ? "：" + it.detail : ""}`) + '">' +
            '<span class="dm-swim-pin-dot" aria-hidden="true"></span>' +
            '<span class="dm-swim-pin-tag">' + esc(label.slice(0, 12)) + "</span>" +
          "</div>"
        );
      }
    }

    return (
      '<div class="dm-swim-canvas">' +
        '<div class="dm-swim-axis-line" aria-hidden="true"></div>' +
        bars.join("") +
        pins.join("") +
      "</div>"
    );
  };

  const midMs = Math.round((minMs + maxMs) / 2);
  const sysSpanCount = systemItems.filter((it) => it.isRange).length;
  const diffHint =
    sysSpanCount > 0 && verifiedItems.length > systemItems.length
      ? "对比发现：系统仅呈单一状态区间，核实过程还原了 " + verifiedItems.length + " 个实际事件节点"
      : "同一时间标尺下并行对比系统状态与实际核实过程";

  return (
    '<div class="dm-swim-chart" data-dm-swimlane="true">' +
      '<div class="dm-swim-chart-head">' +
        '<span class="dm-swim-chart-title">可视化时间轴对比（同一时间标尺）</span>' +
        '<span class="dm-swim-diff-pill">' + esc(diffHint) + "</span>" +
      "</div>" +
      '<div class="dm-swim-ruler">' +
        '<span>' + esc(formatUtcDate(minMs)) + "</span>" +
        '<span>' + esc(formatUtcDate(midMs)) + "</span>" +
        '<span>' + esc(formatUtcDate(maxMs)) + "</span>" +
      "</div>" +
      '<div class="dm-swim-row is-system">' +
        '<div class="dm-swim-row-label"><strong>系统视角</strong><span>台账所见状态</span></div>' +
        renderLaneTrack(systemItems, "system") +
      "</div>" +
      '<div class="dm-swim-row is-verified">' +
        '<div class="dm-swim-row-label"><strong>核实视角</strong><span>实际事件还原</span></div>' +
        renderLaneTrack(verifiedItems, "verified") +
      "</div>" +
    "</div>"
  );
}

function renderTrackColumn(kind, title, subtitle, items, esc, decorators) {
  const cls = kind === "system" ? "is-anomaly" : "is-verified";
  const badgeIcon = kind === "system" ? "系" : "实";
  const emptyText = kind === "system" ? "正在整理系统视角时间线…" : "正在整理用户核实时间线…";

  const nodesHtml =
    items.length > 0
      ? '<ol class="dm-dt-list">' +
        items
          .map((item) => {
            const srcBadge = item.source
              ? '<span class="dm-dt-source tone-' + escapeAttr(item.sourceTone) + '">' + esc(item.source) + "</span>"
              : "";
            const spanPill = item.isRange
              ? '<span class="dm-dt-span-pill">状态区间</span>'
              : "";
            const titleHtml = item.title
              ? '<div class="dm-dt-node-title">' + applyDecorators(renderInlineMarkdown(item.title, esc), decorators) + "</div>"
              : "";
            const detailHtml = item.detail
              ? '<div class="dm-dt-node-detail">' + applyDecorators(renderInlineMarkdown(item.detail, esc), decorators) + "</div>"
              : "";
            return (
              '<li class="dm-dt-node' + (item.isWarning ? " is-warn" : "") + (item.isRange ? " is-range" : "") + '">' +
                '<span class="dm-dt-dot" aria-hidden="true"></span>' +
                '<div class="dm-dt-node-card">' +
                  '<div class="dm-dt-node-top">' +
                    '<span class="dm-dt-time">' + esc(item.time) + "</span>" +
                    spanPill +
                    srcBadge +
                  "</div>" +
                  titleHtml +
                  detailHtml +
                "</div>" +
              "</li>"
            );
          })
          .join("") +
        "</ol>"
      : '<div class="dm-dt-empty">' + esc(emptyText) + "</div>";

  return (
    '<div class="dm-dt-track ' + cls + '" data-dm-track="' + escapeAttr(kind === "system" ? "anomaly" : "verified") + '">' +
      '<div class="dm-dt-track-head">' +
        '<span class="dm-dt-track-badge" aria-hidden="true">' + badgeIcon + "</span>" +
        '<div class="dm-dt-track-head-text">' +
          '<span class="dm-dt-track-title">' + esc(title) + "</span>" +
          '<span class="dm-dt-track-sub">' + esc(subtitle) + "</span>" +
        "</div>" +
        '<span class="dm-dt-track-count">' + items.length + " 项</span>" +
      "</div>" +
      nodesHtml +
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

  const hasSevereRisk = /冲突|矛盾|倒挂|伪整改|断裂|不一致|严重|高风险|不合规|体外循环|误差|错误/.test(
    `${parsed.logicReviewText} ${parsed.materialText}`
  );
  const logicToneCls = hasSevereRisk ? "is-danger" : "is-warning";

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
          '<span class="dm-dt-alert-icon" aria-hidden="true">⚠</span>' +
          '<span class="dm-dt-alert-title">时间线逻辑审核提醒</span>' +
          '<span class="dm-dt-alert-tag">' + (hasSevereRisk ? "重点核查" : "请核对") + "</span>" +
        "</div>" +
        '<div class="dm-dt-alert-body">' +
          applyDecorators(
            parsed.logicReviewText
              .split("\n")
              .map((ln) => renderInlineMarkdown(ln, esc))
              .join("<br />"),
            decorators
          ) +
        "</div>" +
      "</div>"
    : "";

  const materialHtml = parsed.materialText
    ? '<div class="dm-dt-alert is-material" data-dm-alert="material-advice">' +
        '<div class="dm-dt-alert-head">' +
          '<span class="dm-dt-alert-icon" aria-hidden="true">📎</span>' +
          '<span class="dm-dt-alert-title">佐证材料补充建议</span>' +
          '<span class="dm-dt-alert-tag">佐证核验</span>' +
        "</div>" +
        '<div class="dm-dt-alert-body">' +
          applyDecorators(
            parsed.materialText
              .split("\n")
              .map((ln) => renderInlineMarkdown(ln, esc))
              .join("<br />"),
            decorators
          ) +
        "</div>" +
      "</div>"
    : "";

  const alertsWrapHtml =
    logicHtml || materialHtml
      ? '<div class="dm-dt-alerts-grid">' + logicHtml + materialHtml + "</div>"
      : "";

  const aiBannerHtml =
    '<div class="dm-ai-audit-banner" data-dm-ai-notice="true">' +
      '<span class="dm-ai-audit-icon" aria-hidden="true">!</span>' +
      '<span class="dm-ai-audit-text"><strong>AI 生成内容审核提醒：</strong>以上双视角时间线、时长核算与逻辑提示均由 AI 辅助整理，请业务人员务必核对时间节点、单号及客观事实后再确认生成。</span>' +
    "</div>";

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
    hasSevereRisk
  };

  const showActions = props.showActions !== false && !isStreaming;
  const confirmLabel = props.confirmLabel || "确认无误，生成原因说明";
  const supplementLabel = props.supplementLabel || "补充佐证信息或材料";

  const footerHtml = showActions
    ? '<div class="dm-dt-foot">' +
        '<span class="dm-dt-foot-hint">核对时间线与上方审核提醒无误后点击确认生成原因说明；有缺口可继续输入文字或粘贴截图补充</span>' +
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
    '<section class="dm-dual-timeline" data-dm-block="dual-timeline" data-dm-risk="' + (hasSevereRisk ? "danger" : "warning") + '">' +
      '<div class="dm-dt-head">' +
        '<div class="dm-dt-head-left">' +
          '<span class="dm-dt-badge">双视角时间线对比</span>' +
          '<span class="dm-dt-title">' + esc(title) + "</span>" +
        "</div>" +
        '<span class="dm-ai-notice-pill">AI 生成 · 请注意审核</span>' +
      "</div>" +
      aiBannerHtml +
      extraHtml +
      swimlaneHtml +
      '<div class="dm-dt-tracks">' +
        renderTrackColumn("system", systemTitle, "系统根据台账与明细看到的状态", parsed.systemItems, esc, decorators) +
        renderTrackColumn("verified", verifiedTitle, "结合系统核查与人工了解还原的事件", parsed.verifiedItems, esc, decorators) +
      "</div>" +
      summaryHtml +
      alertsWrapHtml +
      footerHtml +
    "</section>"
  );
}
