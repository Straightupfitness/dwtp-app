import { createClient } from "@/lib/supabase/server";

/** December 13: the signed-in coach's database connection for an API route, or null. */
export async function coachDb() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  return me?.role === "coach" ? supabase : null;
}
