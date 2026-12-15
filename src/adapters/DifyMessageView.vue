<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { renderMessage, bindInteractions } from "../index.js";

const props = defineProps({
  content: { type: String, default: "" },
  preset: { type: [String, Object], default: "auto" },
  isStreaming: { type: Boolean, default: false },
  activeThought: { type: String, default: "" },
  compact: { type: Boolean, default: false },
  defaultCollapseOpen: { type: Boolean, default: false },
  omitLeadingProcess: { type: Boolean, default: false },
  showStreamingCaret: { type: Boolean, default: true },
  className: { type: String, default: "" }
});

const emit = defineEmits(["action", "copy", "checklist-change", "select-scenario", "toggle"]);

const hostEl = ref(null);
let unbind = null;

const renderedHtml = computed(() =>
  renderMessage(props.content, {
    preset: props.preset,
    isStreaming: props.isStreaming,
    activeThought: props.activeThought,
    compact: props.compact,
    defaultCollapseOpen: props.defaultCollapseOpen,
    omitLeadingProcess: props.omitLeadingProcess,
    showStreamingCaret: props.showStreamingCaret,
    className: props.className
  })
);

onMounted(() => {
  if (!hostEl.value) return;
  unbind = bindInteractions(hostEl.value, {
    onAction: (action, payload) => emit("action", { action, payload }),
    onCopy: (payload) => emit("copy", payload),
    onChecklistChange: (payload) => emit("checklist-change", payload),
    onSelectScenario: (payload) => emit("select-scenario", payload),
    onToggle: (payload) => emit("toggle", payload)
  });
});

onBeforeUnmount(() => {
  if (typeof unbind === "function") {
    unbind();
    unbind = null;
  }
});
</script>

<template>
  <div ref="hostEl" class="dm-vue-host" v-html="renderedHtml" />
</template>
