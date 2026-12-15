/**
 * Lightweight Vue 3 Adapter for dify-agent-message-kit.
 * Zero hard bundler dependency on "vue":
 *  - In Vite / Webpack Vue 3 apps: call `createDifyMessageView(h)` with `import { h } from 'vue'`
 *    or import the ready-made SFC `DifyMessageView.vue`.
 *  - In CDN / global Vue 3 apps (`window.Vue`): use `DifyMessageView` directly.
 */

import { renderMessage } from "../core/renderer.js";
import { bindInteractions } from "../core/interactions.js";

const COMPONENT_PROPS = {
  content: { type: String, default: "" },
  preset: { type: [String, Object], default: "auto" },
  isStreaming: { type: Boolean, default: false },
  activeThought: { type: String, default: "" },
  compact: { type: Boolean, default: false },
  defaultCollapseOpen: { type: Boolean, default: false },
  omitLeadingProcess: { type: Boolean, default: false },
  showStreamingCaret: { type: Boolean, default: true },
  className: { type: String, default: "" }
};

const COMPONENT_EMITS = ["action", "copy", "checklist-change", "select-scenario", "toggle"];

function buildComponentDefinition(hFn) {
  const def = {
    name: "DifyMessageView",
    props: COMPONENT_PROPS,
    emits: COMPONENT_EMITS,
    computed: {
      renderedHtml() {
        return renderMessage(this.content, {
          preset: this.preset,
          isStreaming: this.isStreaming,
          activeThought: this.activeThought,
          compact: this.compact,
          defaultCollapseOpen: this.defaultCollapseOpen,
          omitLeadingProcess: this.omitLeadingProcess,
          showStreamingCaret: this.showStreamingCaret,
          className: this.className
        });
      }
    },
    mounted() {
      this._dmBind();
    },
    beforeUnmount() {
      if (typeof this._dmUnbind === "function") {
        this._dmUnbind();
        this._dmUnbind = null;
      }
    },
    methods: {
      _dmBind() {
        if (typeof this._dmUnbind === "function") {
          this._dmUnbind();
        }
        const host = this.$refs && this.$refs.hostEl;
        if (!host) return;
        this._dmUnbind = bindInteractions(host, {
          onAction: (action, payload) => this.$emit("action", { action, payload }),
          onCopy: (payload) => this.$emit("copy", payload),
          onChecklistChange: (payload) => this.$emit("checklist-change", payload),
          onSelectScenario: (payload) => this.$emit("select-scenario", payload),
          onToggle: (payload) => this.$emit("toggle", payload)
        });
      }
    }
  };

  if (typeof hFn === "function") {
    def.render = function render() {
      return hFn("div", {
        ref: "hostEl",
        class: "dm-vue-host",
        innerHTML: this.renderedHtml
      });
    };
  } else {
    def.render = function render() {
      const globalH =
        typeof globalThis !== "undefined" && globalThis.Vue && typeof globalThis.Vue.h === "function"
          ? globalThis.Vue.h
          : null;
      if (globalH) {
        return globalH("div", {
          ref: "hostEl",
          class: "dm-vue-host",
          innerHTML: this.renderedHtml
        });
      }
      return null;
    };
    def.template = '<div ref="hostEl" class="dm-vue-host" v-html="renderedHtml"></div>';
  }

  return def;
}

export function createDifyMessageView(hFn) {
  if (typeof hFn !== "function") {
    throw new Error("createDifyMessageView(h): please pass Vue 3's `h` render function.");
  }
  return buildComponentDefinition(hFn);
}

export const DifyMessageView = buildComponentDefinition(null);

export const DifyMessageKitPlugin = {
  install(app, options = {}) {
    const hFn = options && typeof options.h === "function" ? options.h : null;
    const comp = hFn ? createDifyMessageView(hFn) : DifyMessageView;
    app.component(options.name || "DifyMessageView", comp);
  }
};
