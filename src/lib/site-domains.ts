/**
 * January 1, 2027 (Michael): his own domains that show one of his sales pages (Admin → Sales pages) at their home
 * page, instead of Go High Level. The domain also has to be added in Vercel and pointed there at GoDaddy.
 */
export const SITE_DOMAINS: Record<string, string> = {
  "theblinkingmethod.com": "blinking-method",
};

/** The sales page for a host name ("www." is the same site), or null for the app itself. */
export function siteFor(host: string | null | undefined) {
  const h = (host ?? "").toLowerCase().split(":")[0].replace(/^www\./, "");
  return SITE_DOMAINS[h] ?? null;
}
