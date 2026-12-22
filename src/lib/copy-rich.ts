/**
 * December 22: copy plain text and a formatted (HTML) version together, from a ⌘C / ⌘X key press. Call it during the
 * keydown and don't stop the key: a hidden selection lets the browser run its own copy, and the copy listener fills
 * in both versions. If the browser didn't copy, it writes to the clipboard directly.
 */
export function copyRich(text: string, html: string) {
  let done = false;
  const onCopy = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    e.preventDefault(); e.clipboardData.setData("text/plain", text); e.clipboardData.setData("text/html", html); done = true;
  };
  document.addEventListener("copy", onCopy); document.addEventListener("cut", onCopy);
  (document.activeElement as HTMLElement | null)?.blur();
  const el = document.createElement("div");
  el.textContent = text; el.style.cssText = "position:fixed;left:-9999px;top:0;white-space:pre";
  document.body.appendChild(el);
  const r = document.createRange(); r.selectNodeContents(el); const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r);
  setTimeout(() => {
    document.removeEventListener("copy", onCopy); document.removeEventListener("cut", onCopy);
    el.remove(); window.getSelection()?.removeAllRanges();
    if (done) return;
    const cb = navigator.clipboard; if (!cb) return;
    const plainOnly = () => cb.writeText(text).catch(() => {});
    try { cb.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]).catch(plainOnly); } catch { plainOnly(); }
  }, 0);
}
export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
