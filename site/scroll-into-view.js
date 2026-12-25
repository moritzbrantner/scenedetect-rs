// Scrolls an element into view, without animation for visitors who ask for reduced motion.
export function scrollIntoView(element, block = "center") {
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  element.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block });
}
