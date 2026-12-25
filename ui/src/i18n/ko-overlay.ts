/**
 * Fork feature: Korean UI overlay.
 *
 * Paperclip's UI strings are hardcoded in English across ~1,000 component
 * files; the bundled i18next resources only cover a handful of keys.
 * Extracting every string into i18n keys (and keeping 40 locale files in
 * sync for locale-validation) is a huge, conflict-prone diff for a personal
 * fork, so instead this overlay translates rendered text at runtime:
 * text nodes and user-visible attributes whose trimmed content exactly
 * matches a dictionary entry are replaced with the Korean translation.
 *
 * Dictionaries live in ./ko-dict/*.json as flat { english: korean } maps,
 * split by source area so they can be maintained independently.
 *
 * Safety rules:
 * - Exact-match only; unknown or user-generated text is left untouched.
 * - Never translates inside code/pre/textarea/input/contenteditable or
 *   elements marked data-no-translate, so user content and code stay intact.
 * - Switching back to English reloads the page (original text is not kept).
 */

const STORAGE_KEY = "paperclip-ui-locale";

export type UiLocale = "ko" | "en";

export function getUiLocale(): UiLocale {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "en" ? "en" : "ko";
  } catch {
    return "ko";
  }
}

export function setUiLocale(locale: UiLocale) {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Storage unavailable; reload still applies the default.
  }
  window.location.reload();
}

const dictModules = import.meta.glob("./ko-dict/*.json", {
  eager: true,
  import: "default",
}) as Record<string, Record<string, string>>;

const dictionary: Record<string, string> = Object.assign({}, ...Object.values(dictModules));

const SKIP_SELECTOR =
  "script, style, code, pre, textarea, input, select, [contenteditable='true'], [data-no-translate]";

const TRANSLATABLE_ATTRIBUTES = ["placeholder", "title", "aria-label"] as const;

/**
 * Interpolated strings cannot be dictionary keys, so a small set of
 * high-frequency patterns (counts, relative time) is handled by regex.
 * Captured values (names, numbers) pass through unchanged.
 */
const PATTERNS: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
  [/^Edit concurrent runs for (.+)$/, (m) => `${m[1]} 동시 실행 수 편집`],
  [/^Concurrent runs for (.+)$/, (m) => `${m[1]} 동시 실행 수`],
  [/^Review plan revision (\d+)$/, (m) => `계획 ${m[1]}판 검토`],
  // Sub-task progress, and what is left under a parent that is already over.
  [/^(\d+) of (\d+) complete$/, (m) => `${m[2]}개 중 ${m[1]}개 완료`],
  [/^Task done · (\d+) still open$/, (m) => `끝난 작업 · ${m[1]}개 남음`],
  [/^Task cancelled · (\d+) still open$/, (m) => `취소한 작업 · ${m[1]}개 남음`],
  [/^No open subtasks$/, () => "열린 하위 작업 없음"],
  [/^(\d[\d,]*) agents?$/, (m) => `에이전트 ${m[1]}개`],
  [/^(\d[\d,]*) tasks?$/, (m) => `작업 ${m[1]}개`],
  [/^(\d[\d,]*) projects?$/, (m) => `프로젝트 ${m[1]}개`],
  [/^(\d[\d,]*) routines?$/, (m) => `루틴 ${m[1]}개`],
  [/^(\d[\d,]*) members?$/, (m) => `멤버 ${m[1]}명`],
  [/^(\d[\d,]*) comments?$/, (m) => `댓글 ${m[1]}개`],
  [/^(\d[\d,]*) files?$/, (m) => `파일 ${m[1]}개`],
  [/^(\d[\d,]*) runs?$/, (m) => `실행 ${m[1]}회`],
  [/^(\d[\d,]*) issues?$/, (m) => `이슈 ${m[1]}개`],
  // Daily charts: a day's total, and the period a change is compared with.
  [/^(\d+\/\d+): (\d[\d,]*) runs?$/, (m) => `${m[1]}: 실행 ${m[2]}회`],
  [/^(\d+\/\d+): (\d[\d,]*) tasks?$/, (m) => `${m[1]}: 작업 ${m[2]}개`],
  [/^vs (\d+\/\d+(?:–\d+\/\d+)?)$/, (m) => `${m[1]} 대비`],
  [/^([\d.]+) pp$/, (m) => `${m[1]}%p`],
  // Blocked tasks whose blockers are progressing read as waiting, not stuck.
  [/^Waiting · ([A-Z][A-Z0-9]*-\d+)$/, (m) => `대기 중 · ${m[1]}`],
  [/^Waiting · ([A-Z][A-Z0-9]*-\d+) \+(\d+)$/, (m) => `대기 중 · ${m[1]} 외 ${m[2]}건`],
  [/^Blocked · (?:covered by active dependency|waiting on active sub-task) ([A-Z][A-Z0-9]*-\d+)$/, (m) => `대기 중 · ${m[1]} 완료를 기다리는 중`],
  [/^Blocked · covered by (\d+) active dependencies$/, (m) => `대기 중 · 앞 작업 ${m[1]}개를 기다리는 중`],
  [/^Blocked · waiting on (\d+) active sub-tasks$/, (m) => `대기 중 · 하위 작업 ${m[1]}개를 기다리는 중`],
  [/^Resuming (\d+)\/(\d+)$/, (m) => `재개하는 중 ${m[1]}/${m[2]}`],
  // Audio attachment controls name their file.
  [/^Play (.+\.(?:mp3|m4a|ogg|wav|webm|aac|flac))$/i, (m) => `${m[1]} 재생`],
  [/^Pause (.+\.(?:mp3|m4a|ogg|wav|webm|aac|flac))$/i, (m) => `${m[1]} 일시 중지`],
  [/^(\d+)m ago$/, (m) => `${m[1]}분 전`],
  [/^(\d+)h ago$/, (m) => `${m[1]}시간 전`],
  [/^(\d+)d ago$/, (m) => `${m[1]}일 전`],
  [/^(\d+)w ago$/, (m) => `${m[1]}주 전`],
  [/^(\d+) minutes? ago$/, (m) => `${m[1]}분 전`],
  [/^(\d+) hours? ago$/, (m) => `${m[1]}시간 전`],
  [/^(\d+) days? ago$/, (m) => `${m[1]}일 전`],
  [/^in (\d+) minutes?$/, (m) => `${m[1]}분 후`],
  [/^in (\d+) hours?$/, (m) => `${m[1]}시간 후`],
  [/^in (\d+) days?$/, (m) => `${m[1]}일 후`],
];

function translateValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  // JSX collapses multiline text; dictionary keys are whitespace-normalized.
  const normalized = trimmed.replace(/\s+/g, " ");
  let translated = dictionary[trimmed] ?? dictionary[normalized];
  if (!translated) {
    for (const [pattern, render] of PATTERNS) {
      const match = normalized.match(pattern);
      if (match) {
        translated = render(match);
        break;
      }
    }
  }
  if (!translated || translated === trimmed) return null;
  // Preserve surrounding whitespace so inline layout does not shift.
  const leading = value.slice(0, value.length - value.trimStart().length);
  const trailing = value.slice(value.trimEnd().length);
  return `${leading}${translated}${trailing}`;
}

function isSkipped(node: Node): boolean {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return !!element?.closest(SKIP_SELECTOR);
}

function translateTextNode(node: Text) {
  if (isSkipped(node)) return;
  const next = translateValue(node.data);
  if (next !== null && next !== node.data) node.data = next;
}

function translateElement(element: Element) {
  if (element.closest(SKIP_SELECTOR)) return;
  for (const attribute of TRANSLATABLE_ATTRIBUTES) {
    const value = element.getAttribute(attribute);
    if (!value) continue;
    const next = translateValue(value);
    if (next !== null && next !== value) element.setAttribute(attribute, next);
  }
}

function translateSubtree(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  const element = root as Element;
  if (element.nodeType === Node.ELEMENT_NODE) translateElement(element);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let current = walker.nextNode();
  while (current) {
    if (current.nodeType === Node.TEXT_NODE) translateTextNode(current as Text);
    else translateElement(current as Element);
    current = walker.nextNode();
  }
}

let started = false;

export function startKoreanUiOverlay() {
  if (started || typeof window === "undefined") return;
  if (getUiLocale() !== "ko") return;
  started = true;

  document.documentElement.lang = "ko";

  const run = () => {
    if (document.body) translateSubtree(document.body);
  };
  if (document.body) run();
  else document.addEventListener("DOMContentLoaded", run, { once: true });

  // React re-renders replace text nodes; watch for additions/changes and
  // translate only the touched subtrees. Our own writes re-trigger the
  // observer, but translated values no longer match dictionary keys, so
  // the second pass is a no-op and cannot loop.
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") {
        translateTextNode(record.target as Text);
      } else if (record.type === "attributes") {
        translateElement(record.target as Element);
      } else {
        record.addedNodes.forEach((node) => translateSubtree(node));
      }
    }
  });
  const observe = () => {
    if (!document.body) return;
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRIBUTES],
    });
  };
  if (document.body) observe();
  else document.addEventListener("DOMContentLoaded", observe, { once: true });
}
