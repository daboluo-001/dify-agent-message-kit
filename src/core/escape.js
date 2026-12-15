/**
 * Strict XSS escaping & safe attribute/URL utilities.
 */

export function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeAttr(str) {
  return escapeHtml(str).replace(/\n/g, "&#10;").replace(/\r/g, "");
}

export function sanitizeUrl(url) {
  const raw = String(url == null ? "" : url).trim();
  if (!raw) return "";
  // Strip control characters and whitespace tricks like "java\tscript:"
  const normalized = raw.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  if (
    normalized.startsWith("http://") ||
    normalized.startsWith("https://") ||
    normalized.startsWith("mailto:") ||
    normalized.startsWith("/") ||
    normalized.startsWith("#")
  ) {
    return raw;
  }
  return "";
}

export function encodePayload(obj) {
  try {
    return escapeAttr(JSON.stringify(obj));
  } catch (_) {
    return "{}";
  }
}

export function decodePayload(str) {
  if (!str) return {};
  try {
    return JSON.parse(str);
  } catch (_) {
    return {};
  }
}
