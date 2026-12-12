/**
 * December 12 (Michael): helpers for his Workflowy page. Bullets keep Workflowy's formatting as a small piece of HTML:
 * <b>, <i>, <u>, <mark> and links. Anything else is stripped to plain text.
 */
export function cleanHtml(s: string) {
  return String(s ?? "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<(\/?)strong>/gi, "<$1b>").replace(/<(\/?)em>/gi, "<$1i>")
    // Workflowy's colors: <mark class="colored bc-yellow"> (highlight) and class "c-red" (text color). Other attributes go.
    .replace(/<mark\s[^>]*class="(colored(?: (?:bc|c)-[a-z]+)+)"[^>]*>/gi, '<mark class="$1">')
    .replace(/<(b|i|u|mark)\s(?![^>]*class="colored)[^>]*>/gi, "<$1>")
    .replace(/<a\s[^>]*href="((?:https?:|mailto:)[^"]*)"[^>]*>/gi, '<a href="$1">')
    .replace(/<(?!\/?(?:b|i|u|mark)>)(?!mark class="colored(?: (?:bc|c)-[a-z]+)+">)(?!a href="(?:https?:|mailto:)[^"]*">)(?!\/a>)[^>]*>/gi, "")
    .slice(0, 20000);
}

/** The words of a bullet, without formatting (for search). */
export function plain(s: string) {
  return String(s ?? "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

/** A pasted list (indented with tabs or spaces, "-", "*" or "•" bullets) as lines with their depth. */
export function parseIndented(text: string) {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const indents = lines.map((l) => (l.match(/^[ \t]*/)?.[0] ?? "").replace(/\t/g, "    ").length);
  const steps = [...new Set(indents)].sort((a, b) => a - b);
  return lines.map((l, k) => ({ depth: steps.indexOf(indents[k]), text: l.trim().replace(/^([-*•]|\d+[.)])\s+/, "") }));
}
