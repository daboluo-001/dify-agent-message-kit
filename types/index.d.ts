export type BuiltinBlockType =
  | "verdict-banner"
  | "collapsible-report"
  | "metric-grid"
  | "scenario-cards"
  | "checklist-card"
  | "draft-card"
  | "sem-section"
  | "callout"
  | "process-timeline"
  | "citation-chips";

export type BuiltinPresetName =
  | "order-audit"
  | "field-guide"
  | "kb-optimizer"
  | "order-test"
  | "auto";

export interface DecoratorConfig {
  citations?: boolean;
  statusChips?: boolean;
  delivery?: boolean;
}

export interface PresetSectionRule {
  match: RegExp | string | ((cleanTitle: string) => boolean);
  block: BuiltinBlockType | (string & {});
  props?: Record<string, unknown>;
}

export interface PresetConfig {
  name: string;
  label?: string;
  description?: string;
  sections: PresetSectionRule[];
  decorators?: DecoratorConfig | false;
  splitCodeDelivery?: boolean;
  collapseLongCode?: boolean;
  defaultSectionBlock?: BuiltinBlockType | (string & {});
}

export interface PresetSummary {
  name: string;
  label: string;
  description: string;
}

export interface SectionData {
  index?: number;
  level?: number;
  title: string;
  rawTitle?: string;
  body: string;
  props?: Record<string, unknown>;
  isLast?: boolean;
}

export interface RenderContext {
  escapeHtml: (str: unknown) => string;
  escapeAttr: (str: unknown) => string;
  isStreaming: boolean;
  activeThought: string;
  preset: PresetConfig | null;
  options: RenderMessageOptions;
  decorators: DecoratorConfig | false;
  collapseLongCode: boolean;
  hasFormalResult: boolean;
}

export type BlockRenderer = (section: SectionData, ctx: RenderContext) => string;

export interface CopyActionPayload {
  title: string;
  text: string;
  tone?: string;
  copied: boolean;
}

export interface ScenarioActionPayload {
  index: number;
  title: string;
  rules: string[];
  problem: string;
  rootCause: string;
  measure: string;
  rawText: string;
}

export interface ChecklistItemState {
  index: number;
  text: string;
  checked: boolean;
}

export interface ChecklistActionPayload {
  title: string;
  checkedCount: number;
  totalCount: number;
  completed: boolean;
  changedItem: ChecklistItemState;
  items: ChecklistItemState[];
}

export interface ToggleActionPayload {
  block: "collapsible-report" | "process-timeline";
  title: string;
  open: boolean;
}

export type ActionCallback = (action: string, payload: Record<string, unknown>) => void;

export interface InteractionHandlers {
  onAction?: ActionCallback;
  onCopy?: (payload: CopyActionPayload) => void;
  onChecklistChange?: (payload: ChecklistActionPayload) => void;
  onSelectScenario?: (payload: ScenarioActionPayload) => void;
  onToggle?: (payload: ToggleActionPayload) => void;
  onCustomAction?: (payload: Record<string, unknown>) => void;
}

export interface RenderMessageOptions extends InteractionHandlers {
  preset?: BuiltinPresetName | (string & {}) | PresetConfig;
  isStreaming?: boolean;
  activeThought?: string;
  compact?: boolean;
  theme?: "default" | "compact";
  className?: string;
  wrapRoot?: boolean;
  defaultCollapseOpen?: boolean;
  omitLeadingProcess?: boolean;
  showStreamingCaret?: boolean;
  decorators?: DecoratorConfig | false;
  container?: HTMLElement | null;
}

export interface ProcessStep {
  explicit: boolean;
  num: string;
  stage: string;
  desc: string;
}

export interface VerdictMetricCard {
  label: string;
  value: string;
  tone: string;
  note?: string;
}

export const VERSION: string;

export function renderMessage(markdown: string, options?: RenderMessageOptions): string;
export function mountMessage(
  containerEl: HTMLElement,
  markdown: string,
  options?: RenderMessageOptions
): () => void;
export function bindInteractions(
  containerEl: HTMLElement,
  handlers?: InteractionHandlers
): () => void;

export function registerBlock(type: string, renderer: BlockRenderer): string;
export function getBlock(type: string): BlockRenderer | null;
export function listBlocks(): string[];

export function registerPreset(name: string, config: PresetConfig): PresetConfig;
export function getPreset(name?: string | PresetConfig): PresetConfig | null;
export function listPresets(): PresetSummary[];
export function matchPresetSection(
  preset: PresetConfig | null,
  cleanTitle: string
): { block: string; props: Record<string, unknown> } | null;

export function renderMarkdown(
  bodyText: string,
  esc?: (str: unknown) => string,
  options?: { isStreaming?: boolean; collapseLongCode?: boolean; kvBullets?: boolean }
): string;
export function renderInlineMarkdown(rawText: string, esc?: (str: unknown) => string): string;
export function normalizePlainKvLines(text: string): string;
export function getKvLabelTone(label: string): string;

export function applyDecorators(html: string, config?: DecoratorConfig | false): string;
export function decorateCitations(html: string): string;
export function decorateStatusChips(html: string): string;
export function decorateDelivery(html: string): string;
export function renderFieldChips(
  label: string,
  valText: string,
  fallbackRender: (t: string, esc?: (s: unknown) => string) => string,
  esc?: (s: unknown) => string
): string;
export function inferCodeDeliveryTitle(prevProse: string, codeText: string): string;

export function parseDirectiveLine(line: string): {
  name: string;
  blockType: string;
  props: Record<string, unknown>;
} | null;
export function parseProcessSteps(rawText: string): ProcessStep[];
export function parseMessageSections(
  normalizedText: string,
  presetMatcher?: (title: string) => { block: string; props: Record<string, unknown> } | null
): { preamble: string; sections: SectionData[] };
export function cleanHeadingTitle(raw: string): string;
export function normalizeGluedHeadings(text: string): string;

export function escapeHtml(str: unknown): string;
export function escapeAttr(str: unknown): string;
export function sanitizeUrl(url: unknown): string;

export function extractJudgeVerdictCards(bodyText: string): {
  cards: VerdictMetricCard[];
  consumedIndices: Set<number>;
};

export const orderAuditPreset: PresetConfig;
export const fieldGuidePreset: PresetConfig;
export const kbOptimizerPreset: PresetConfig;
export const orderTestPreset: PresetConfig;
export const autoPreset: PresetConfig;

export function createDifyMessageView(hFn: (...args: unknown[]) => unknown): Record<string, unknown>;
export const DifyMessageView: Record<string, unknown>;
export const DifyMessageKitPlugin: {
  install(app: { component(name: string, comp: unknown): void }, options?: { h?: (...args: unknown[]) => unknown; name?: string }): void;
};
