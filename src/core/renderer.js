/**
 * Core message rendering pipeline: renderMessage(markdown, options) & mountMessage().
 * Orchestrates leading process timeline, preset section matching, explicit directive overrides,
 * KB delivery code splitting & deduplication, streaming-safe wrappers, and XSS protection.
 */

import { escapeHtml, escapeAttr } from "./escape.js";
import {
  renderMarkdown,
  normalizePlainKvLines,
  splitTopLevelSegments,
  isSubstantialCodeFence,
  trimBlankBounds
} from "./markdown.js";
import {
  applyDecorators,
  inferCodeDeliveryTitle,
  isKnownDeliveryLibTitle
} from "./decorators.js";
import {
  normalizeGluedHeadings,
  parseMessageSections,
  parseProcessSteps,
  looksLikeProcessProgressText,
  extractInlineTipSentence,
  extractTrailingGuidance
} from "./parser.js";
import { getBlock, getPreset, matchPresetSection } from "./registry.js";
import { bindInteractions } from "./interactions.js";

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

export function renderMessage(markdown, options = {}) {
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

export function mountMessage(containerEl, markdown, options = {}) {
  const html = renderMessage(markdown, Object.assign({}, options, { container: null }));
  return mountRenderedHtml(containerEl, html, options);
}
