import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/lib/invite";
import { PAGE_BUCKET, PAGE_DIR, pageFileUrl } from "@/lib/page-files";
import PageFiles from "./PageFiles";

/**
 * January 1, 2027 (Michael): Admin → Page images. The pictures and videos his sales pages use, hosted in the app at
 * app.straightupfitness.com/f/<name>, so nothing breaks when he cancels Go High Level.
 */
export default async function PageFilesSection() {
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(PAGE_BUCKET).list(PAGE_DIR, { limit: 1000, sortBy: { column: "name", order: "asc" } });
  const base = appUrl();
  const files = (data ?? [])
    .filter((f) => f.id && !f.name.startsWith("."))
    .map((f) => ({ name: f.name, bytes: Number((f.metadata as { size?: number } | null)?.size ?? 0), url: pageFileUrl(base, f.name) }));
  return <PageFiles files={files} error={error?.message ?? null} />;
}
