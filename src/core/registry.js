/**
 * Configuration-driven Block & Preset Registry.
 * Allows registering new atomic UI blocks or agent presets at runtime.
 */

const blockRegistry = new Map();
const presetRegistry = new Map();

export function registerBlock(type, renderer) {
  const key = String(type || "").trim();
  if (!key) throw new Error("registerBlock: block type must be a non-empty string");
  if (typeof renderer !== "function") {
    throw new Error(`registerBlock("${key}"): renderer must be a function`);
  }
  blockRegistry.set(key, renderer);
  return key;
}

export function getBlock(type) {
  return blockRegistry.get(String(type || "").trim()) || null;
}

export function listBlocks() {
  return Array.from(blockRegistry.keys());
}

export function registerPreset(name, config) {
  const key = String(name || "").trim();
  if (!key) throw new Error("registerPreset: preset name must be a non-empty string");
  if (!config || typeof config !== "object") {
    throw new Error(`registerPreset("${key}"): config must be an object`);
  }
  const normalized = Object.assign(
    {
      name: key,
      label: config.label || key,
      description: config.description || "",
      sections: [],
      decorators: { citations: true, statusChips: true, delivery: false },
      splitCodeDelivery: false,
      collapseLongCode: false,
      defaultSectionBlock: "sem-section"
    },
    config
  );
  presetRegistry.set(key, normalized);
  return normalized;
}

export function getPreset(name) {
  if (!name) return presetRegistry.get("auto") || null;
  if (typeof name === "object") return name;
  return presetRegistry.get(String(name).trim()) || presetRegistry.get("auto") || null;
}

export function listPresets() {
  return Array.from(presetRegistry.values()).map((p) => ({
    name: p.name,
    label: p.label,
    description: p.description
  }));
}

/**
 * Resolves a section title against a preset's declarative `sections` rules.
 * Each rule supports: { match: RegExp | string | Function, block: string, props?: object }
 */
export function matchPresetSection(preset, cleanTitle) {
  if (!preset || !Array.isArray(preset.sections)) return null;
  const title = String(cleanTitle || "").trim();
  if (!title) return null;

  for (let i = 0; i < preset.sections.length; i++) {
    const rule = preset.sections[i];
    if (!rule || !rule.match) continue;
    let matched = false;
    if (rule.match instanceof RegExp) {
      matched = rule.match.test(title);
    } else if (typeof rule.match === "string") {
      matched = title === rule.match || title.includes(rule.match);
    } else if (typeof rule.match === "function") {
      matched = Boolean(rule.match(title));
    }
    if (matched) {
      return {
        block: rule.block || preset.defaultSectionBlock || "sem-section",
        props: Object.assign({}, rule.props || {})
      };
    }
  }
  return null;
}
