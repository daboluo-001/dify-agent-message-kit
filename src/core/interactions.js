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

    // 2. Scenario selection action
    if (action === "select-scenario") {
      const card = target.closest(".dm-scenario-card");
      const list = card && card.closest(".dm-scenario-list");
      if (list) {
        const cards = list.querySelectorAll(".dm-scenario-card.is-selected");
        cards.forEach((el) => el.classList.remove("is-selected"));
      }
      if (card) card.classList.add("is-selected");
      emit("select-scenario", payload, h.onSelectScenario);
      return;
    }

    // 3. Generic / custom action buttons (fill-draft, precheck-draft, fill-reject, etc.)
    emit(action, payload, h.onCustomAction);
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
    if (!card) return;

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

    const payload = {
      title: card.getAttribute("data-dm-checklist-title") || "",
      checkedCount,
      totalCount,
      completed: isComplete,
      changedItem: {
        index: Number(input.getAttribute("data-dm-check-index") || 0),
        text: input.getAttribute("data-dm-check-text") || "",
        checked: Boolean(input.checked)
      },
      items: checkboxes.map((cb) => ({
        index: Number(cb.getAttribute("data-dm-check-index") || 0),
        text: cb.getAttribute("data-dm-check-text") || "",
        checked: Boolean(cb.checked)
      }))
    };

    emit("checklist-change", payload, h.onChecklistChange);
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
  containerEl.addEventListener("toggle", handleToggle, true);

  return function unbind() {
    containerEl.removeEventListener("click", handleClick);
    containerEl.removeEventListener("change", handleChange);
    containerEl.removeEventListener("toggle", handleToggle, true);
  };
}
