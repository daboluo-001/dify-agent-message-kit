/**
 * Structural parser for Dify agent replies:
 * - Heading cleaning & glued-heading repair
 * - Directive attachment to sections
 * - Leading thinking/tool process step parsing
 * - Inline callout & trailing guidance extraction
 */

import { stripHeadingBrackets, trimBlankBounds } from "./markdown.js";
import { stripKvQualifiers } from "./decorators.js";
import { parseDirectiveLine, stripKnownHiddenComments } from "./directives.js";

const CIRCLED_NUMS = "①②③④⑤⑥⑦⑧⑨⑩";
const TRAILING_GUIDANCE_REGEX =
  /^(?:您把上面|请按序号|请直接回复|请逐条|确认后我|回复确认后|确认答复后|确认后请|下一步(?:操作)?[：:])/;

export function cleanHeadingTitle(raw) {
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

export function normalizeGluedHeadings(text) {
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
export function stripTrailingDanglingStreamMarks(text) {
  return String(text || "")
    .replace(/(?:\s*\n)?\s*>\s*(?:\*{1,2})?\s*$/, "")
    .replace(/([………。！？；])\s*>\s*$/, "$1")
    .trim();
}

export function parseProcessStepLine(rawLine) {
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

export function parseProcessSteps(rawText) {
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

export function looksLikeProcessProgressText(text) {
  const raw = stripTrailingDanglingStreamMarks(text);
  if (!raw) return false;
  const steps = parseProcessSteps(raw);
  if (steps.length > 0 && steps.some((st) => st.explicit)) return true;
  return /(?:^|\n)(?:>\s*)?(?:\*\*)?(?:已收到|好的[，,]|收到[，,。]|我先|先为您|先盘点|盘点到|问题描述已核对|规则核对完成|工单研判已|初稿已出|正在为您|我先为您|接下来|下面开始|下面为您|正在检索|正在核验|《[^》]+》已(?:整理|核对|完成|符合))/.test(
    raw
  );
}

/* ---- Section & Directive Parsing ---- */
export function matchSectionHeading(trimmedLine, matcherFn) {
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
export function parseMessageSections(normalizedText, presetMatcher) {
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
export function parseChatLinePrefix(trimmedLine) {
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

export function classifyCalloutType(parsed, parentSectionTone) {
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

export function extractInlineTipSentence(text) {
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

export function extractTrailingGuidance(text) {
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
