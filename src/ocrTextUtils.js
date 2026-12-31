export const CUSTOM_DICTIONARY = [
  "about", "above", "account", "across", "action", "address", "after", "again", "against",
  "algorithm", "almost", "already", "always", "amount", "analysis", "another", "answer",
  "appear", "application", "april", "around", "article", "artificial", "because", "before",
  "being", "between", "billing", "business", "cannot", "center", "change", "chapter",
  "check", "client", "cloud", "column", "company", "complete", "computer", "concept",
  "confirm", "contact", "content", "continue", "correct", "could", "course", "create",
  "current", "customer", "database", "dataset", "december", "decision", "default", "definition",
  "deliver", "department", "describe", "design", "detail", "develop", "digital", "discount",
  "document", "download", "during", "editable", "education", "email", "encryption", "energy",
  "engine", "engineering", "enough", "ensure", "enter", "equal", "error", "estimate",
  "evaluate", "every", "example", "except", "expect", "explain", "export", "extract",
  "feature", "february", "feedback", "figure", "final", "finance", "first", "follow",
  "format", "function", "future", "general", "gradient", "handwriting", "handwritten", "header",
  "history", "however", "image", "important", "include", "income", "index", "information",
  "input", "inside", "instead", "intelligence", "invoice", "issue", "item", "january",
  "javascript", "journal", "kernel", "label", "language", "large", "later", "layout",
  "learning", "letter", "level", "library", "machine", "margin", "market", "matrix",
  "meaning", "measure", "meeting", "member", "message", "method", "minute", "missing",
  "model", "modern", "monday", "month", "morning", "network", "neural", "never",
  "normal", "notebook", "notes", "notice", "number", "object", "office", "often",
  "online", "option", "order", "original", "other", "output", "overall", "page",
  "paper", "paragraph", "partner", "pattern", "payment", "pending", "people", "percent",
  "period", "person", "phone", "picture", "place", "please", "point", "policy",
  "position", "possible", "practice", "precision", "prepare", "present", "price", "print",
  "printed", "process", "processing", "product", "project", "provide", "public", "python",
  "quality", "quarter", "question", "quick", "range", "react", "reading", "ready",
  "really", "reason", "recall", "receipt", "receive", "recent", "recognition", "record",
  "reduce", "reference", "region", "register", "regression", "regular", "related", "release",
  "remain", "remember", "remove", "report", "request", "require", "research", "result",
  "return", "review", "right", "sample", "schedule", "school", "science", "script",
  "search", "second", "section", "security", "select", "sentence", "separate", "server",
  "service", "session", "setting", "several", "should", "signature", "simple", "single",
  "small", "software", "solution", "source", "space", "special", "specific", "standard",
  "start", "state", "statement", "status", "still", "storage", "street", "string",
  "structure", "student", "study", "style", "subject", "submit", "subtotal", "summary",
  "support", "surface", "system", "table", "target", "template", "testing", "their",
  "there", "these", "thing", "think", "third", "those", "though", "three",
  "through", "thursday", "title", "today", "together", "tomorrow", "total", "training",
  "transfer", "transform", "tuesday", "under", "understand", "update", "upload", "useful",
  "using", "usually", "validation", "value", "version", "visual", "volume", "water",
  "wednesday", "weekday", "weekly", "where", "which", "while", "white", "whole",
  "window", "within", "without", "word", "worker", "working", "world", "would",
  "write", "written", "wrong", "years", "yesterday",
];

const DICTIONARY_SET = new Set(CUSTOM_DICTIONARY);

export const COMMON_OCR_REPLACEMENTS = [
  [/\bteh\b/gi, "the"],
  [/\bths\b/gi, "this"],
  [/\bthls\b/gi, "this"],
  [/\bth1s\b/gi, "this"],
  [/\bwlth\b/gi, "with"],
  [/\bw1th\b/gi, "with"],
  [/\bfrorn\b/gi, "from"],
  [/\b0f\b/gi, "of"],
  [/\bt0\b/gi, "to"],
  [/\b1n\b/gi, "in"],
  [/\bmachne\b/gi, "machine"],
  [/\bleaming\b/gi, "learning"],
  [/\bmoming\b/gi, "morning"],
  [/\bmodem\b/g, "modem"],
  [/\bretum\b/gi, "return"],
  [/\bpattem\b/gi, "pattern"],
  [/\bmodle\b/gi, "model"],
  [/\balgorthm\b/gi, "algorithm"],
  [/\balgoritm\b/gi, "algorithm"],
  [/\bdatasett\b/gi, "dataset"],
  [/\bdatabse\b/gi, "database"],
  [/\brecieve\b/gi, "receive"],
  [/\bseperate\b/gi, "separate"],
  [/\bdefinaton\b/gi, "definition"],
  [/\bclasification\b/gi, "classification"],
  [/\bneuraI\b/g, "neural"],
  [/\bintelligance\b/gi, "intelligence"],
  [/\binfomation\b/gi, "information"],
  [/\bdocurnent\b/gi, "document"],
];

export function levenshteinDistance(a, b) {
  const matrix = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

function matchCase(source, target) {
  if (!source) return target;
  if (source === source.toUpperCase() && /[A-Z]/.test(source)) {
    return target.toUpperCase();
  }
  if (source[0] === source[0].toUpperCase()) {
    return target.charAt(0).toUpperCase() + target.slice(1);
  }
  return target;
}

function isLikelyValidInflection(cleaned) {
  if (cleaned.endsWith("s") && DICTIONARY_SET.has(cleaned.slice(0, -1))) return true;
  if (cleaned.endsWith("es") && DICTIONARY_SET.has(cleaned.slice(0, -2))) return true;
  if (cleaned.endsWith("ed") && (DICTIONARY_SET.has(cleaned.slice(0, -2)) || DICTIONARY_SET.has(cleaned.slice(0, -1)))) return true;
  if (cleaned.endsWith("ing") && (DICTIONARY_SET.has(cleaned.slice(0, -3)) || DICTIONARY_SET.has(`${cleaned.slice(0, -3)}e`))) return true;
  if (cleaned.endsWith("er") && (DICTIONARY_SET.has(cleaned.slice(0, -2)) || DICTIONARY_SET.has(cleaned.slice(0, -1)))) return true;
  if (cleaned.endsWith("ly") && DICTIONARY_SET.has(cleaned.slice(0, -2))) return true;
  return false;
}

export function correctSingleWord(word) {
  if (!word || word.length < 5) return word;
  // Never rewrite tokens containing digits or underscores (IDs, prices, codes).
  if (/[\d_]/.test(word)) return word;
  const cleaned = word.toLowerCase().replace(/[^a-z]/g, "");
  if (cleaned.length < 5) return word;
  if (DICTIONARY_SET.has(cleaned) || isLikelyValidInflection(cleaned)) return word;

  let bestMatch = cleaned;
  let bestDistance = Infinity;
  let ties = 0;

  for (const dictWord of CUSTOM_DICTIONARY) {
    if (Math.abs(dictWord.length - cleaned.length) > 1) continue;
    const distance = levenshteinDistance(cleaned, dictWord);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestMatch = dictWord;
      ties = 1;
    } else if (distance === bestDistance) {
      ties += 1;
    }
  }

  // Only replace unambiguous distance-1 typos on words >= 6 chars (or >= 5 chars with exact stem).
  const maxAllowed = cleaned.length >= 6 ? 1 : 1;
  if (bestDistance <= maxAllowed && ties === 1) {
    return matchCase(word, bestMatch);
  }
  return word;
}

function replaceContextAwareWordConfusions(token) {
  // Only fix embedded digits inside pure-looking alphabetic words (e.g. "w0rld" -> "world"),
  // never inside standalone numbers, times, dates, currencies, or IDs like "2026" or "B2B".
  if (/^\d[\d.,:%/-]*$/.test(token)) return token;
  if (/^[A-Z0-9_-]+$/.test(token) && /\d/.test(token)) return token;

  let updated = token
    .replace(/(?<=[a-z]{2})0(?=[a-z])/gi, "o")
    .replace(/(?<=[a-z])0(?=[a-z]{2})/gi, "o")
    .replace(/(?<=[a-z]{2})1(?=[a-z]{2})/gi, "i");

  return updated;
}

export function autoCorrectText(text, { preserveLayout = false } = {}) {
  if (!text || !text.trim()) return "";
  let corrected = text.replace(/\r\n?/g, "\n");

  for (const [pattern, replacement] of COMMON_OCR_REPLACEMENTS) {
    corrected = corrected.replace(pattern, (matched) => matchCase(matched, replacement));
  }

  corrected = corrected
    .split(/(\s+)/)
    .map((segment) => {
      if (/^\s+$/.test(segment)) {
        return preserveLayout ? segment : segment.includes("\n") ? "\n".repeat(Math.min(2, (segment.match(/\n/g) || []).length)) : " ";
      }
      const punctuationStart = segment.match(/^[^a-zA-Z0-9]+/)?.[0] || "";
      const punctuationEnd = segment.match(/[^a-zA-Z0-9]+$/)?.[0] || "";
      const core = segment
        .slice(punctuationStart.length, segment.length - punctuationEnd.length);
      if (!core) return segment;
      const contextFixed = replaceContextAwareWordConfusions(core);
      const wordFixed = /^[a-zA-Z]+$/.test(contextFixed)
        ? correctSingleWord(contextFixed)
        : contextFixed;
      return punctuationStart + wordFixed + punctuationEnd;
    })
    .join("");

  corrected = corrected
    .replace(/\bi\b(?=\s+(?:am|have|will|can|was|think|need|want|had|do)\b)/g, "I")
    .replace(/\s+([,.;:!?])/g, "$1");

  return preserveLayout ? corrected : corrected.trim();
}

export function transformTextLocally(text, { mode = "fix-ocr" } = {}) {
  if (!text || !text.trim()) return "";

  if (mode === "preserve-layout") {
    return text
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => autoCorrectText(line, { preserveLayout: true }))
      .join("\n");
  }

  if (mode === "clean") {
    // Rejoin soft-wrapped lines inside paragraphs while keeping blank lines and bullet points.
    const normalized = text.replace(/\r\n?/g, "\n").replace(/-\n([a-z])/g, "$1");
    const paragraphs = normalized.split(/\n{2,}/);
    return paragraphs
      .map((para) => {
        const lines = para.split("\n").map((l) => l.trim()).filter(Boolean);
        const isList = lines.some((l) => /^([-*•]|\d+[.)])\s+/.test(l));
        if (isList) {
          return lines.map((l) => autoCorrectText(l)).join("\n");
        }
        return autoCorrectText(lines.join(" "));
      })
      .filter(Boolean)
      .join("\n\n");
  }

  if (mode === "formal") {
    const cleaned = transformTextLocally(text, { mode: "clean" });
    return cleaned
      .replace(/\bcan't\b/gi, "cannot")
      .replace(/\bwon't\b/gi, "will not")
      .replace(/\bdon't\b/gi, "do not")
      .replace(/\bdidn't\b/gi, "did not")
      .replace(/(^|[.!?]\s+)([a-z])/g, (_, prefix, ch) => prefix + ch.toUpperCase());
  }

  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => autoCorrectText(line, { preserveLayout: true }).trimEnd())
    .join("\n")
    .trim();
}
