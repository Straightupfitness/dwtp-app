import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** December 14: a client's contact card, from her client page. */
export default async function ByProfile({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("contacts").select("id").eq("profile_id", pid).limit(1).maybeSingle();
  if (!data) notFound();
  redirect(`/coach/contacts/${data.id}`);
}
