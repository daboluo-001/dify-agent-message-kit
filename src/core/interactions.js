/**
 * Event Delegation Engine: bindInteractions(containerEl, handlers)
 * One-line attachment for all interactive behaviors inside rendered messages:
 * - One-click copy with visual feedback (navigator.clipboard + textarea fallback)
 * - Checklist toggling with live progress badge & progress bar updates
 * - Historical scenario selection ("按此场景填写")
 * - Custom draft / block action buttons ("填入回单框", "提交预检", "填入退回意见", etc.)
 * - Collapsible report / process timeline toggle notifications
 */

import { decodePayload } from "./escape.js";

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

export function bindInteractions(containerEl, handlers = {}) {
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
