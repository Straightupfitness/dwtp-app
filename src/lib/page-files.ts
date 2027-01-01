/** January 1, 2027: pictures and videos for Michael's sales pages, in the public program-videos bucket under site/. */
export const PAGE_BUCKET = "program-videos";
export const PAGE_DIR = "site";
export const PAGE_TYPES: Record<string, string> = {
  jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime",
};

/** "01 The Blinking Method logo.JPEG" → "01-the-blinking-method-logo.jpg" (null if it isn't a picture or video). */
export function pageFileName(name: string): string | null {
  const m = name.trim().match(/^(.*?)\.([a-z0-9]+)$/i);
  if (!m) return null;
  let ext = m[2].toLowerCase();
  if (ext === "jpeg") ext = "jpg";
  if (!PAGE_TYPES[ext]) return null;
  const base = m[1].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
  return base ? `${base}.${ext}` : null;
}

/** The link a page uses: on his own domain (next.config rewrites /f/ to storage). */
export function pageFileUrl(appBase: string, name: string) {
  return `${appBase.replace(/\/$/, "")}/f/${name}`;
}
