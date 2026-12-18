import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./supabase/config";

/**
 * Michael's program videos (November 9). Each has a code that is also its file name: ONB-01, 7X-05, CHK-02, MED-14.
 * They live in the public program-videos bucket; program_videos says which ones are uploaded.
 */
export type ProgramVideo = { code: string; url: string; portrait: boolean | null; seconds: number | null };

export const VIDEO_CODE = /^(ONB|7X|CHK|MED|HH|SBW|SMF|SUP|FAQ|BC|BW|BM|PB|NN|BN)-(\d{1,3})$/;

/** The codes Michael has scripts for, grouped the way he records them. */
export const VIDEO_SETS: { title: string; prefix: string; codes: string[] }[] = [
  { title: "Onboarding", prefix: "ONB", codes: ["ONB-01"] },
  { title: "Driven Woman Blueprint", prefix: "7X", codes: Array.from({ length: 19 }, (_, i) => `7X-${String(i + 1).padStart(2, "0")}`) },
  { title: "Check-ins", prefix: "CHK", codes: Array.from({ length: 28 }, (_, i) => `CHK-${String(i + 1).padStart(2, "0")}`).filter((c) => c !== "CHK-27") },
  { title: "Medals", prefix: "MED", codes: Array.from({ length: 50 }, (_, i) => `MED-${String(i + 1).padStart(2, "0")}`) },
  // November 21: Batch 3, the fix-it circles (MED-51 … 85) and the later and elite medals (MED-86 … 134).
  { title: "Medals: fix-its (Batch 3)", prefix: "MED", codes: Array.from({ length: 35 }, (_, i) => `MED-${i + 51}`) },
  { title: "Medals: later & elite (Batch 3)", prefix: "MED", codes: Array.from({ length: 49 }, (_, i) => `MED-${i + 86}`) },
  // November 22: the Xperiencify-hosted videos of the bonus courses (Strong & Sculpted Days 1–3).
  { title: "Bonus courses", prefix: "BC", codes: Array.from({ length: 24 }, (_, i) => `BC-${String(i + 1).padStart(2, "0")}`) }, // 21–24: Capacity Jumpstart (coach only)
  { title: "Habits & Homework", prefix: "HH", codes: Array.from({ length: 26 }, (_, i) => `HH-${String(i + 1).padStart(2, "0")}`) },
  // December 1: the Bad Week Plan video, shown in "Having a bad week?" and on the bad-week card on Today.
  { title: "Bad Week Plan", prefix: "BW", codes: ["BW-01"] },
  // December 16: the low-ticket products (Admin → Low-ticket products shows where each one goes). NN-07 and NN-08 are audio.
  { title: "Low-ticket: front end (BM-11 sales video, BM-12 thank-you video; BM-03 merged into BM-02)", prefix: "BM", codes: Array.from({ length: 12 }, (_, i) => `BM-${String(i + 1).padStart(2, "0")}`).filter((c) => c !== "BM-03") },
  { title: "Low-ticket: bump 1", prefix: "PB", codes: ["PB-01"] },
  { title: "Low-ticket: bump 2 (NN-07, NN-08 audio)", prefix: "NN", codes: Array.from({ length: 8 }, (_, i) => `NN-${String(i + 1).padStart(2, "0")}`) },
  { title: "Low-ticket: bump 3", prefix: "BN", codes: Array.from({ length: 8 }, (_, i) => `BN-${String(i + 1).padStart(2, "0")}`) },
  { title: "Strong Body Wednesday (by week)", prefix: "SBW", codes: Array.from({ length: 26 }, (_, i) => `SBW-${String(i + 1).padStart(2, "0")}`) },
];

/** "chk 2.mp4", "CHK-02 final.mov" → "CHK-02". Null when the name has no code. */
export function codeFromFileName(name: string): string | null {
  const m = name.toUpperCase().match(/\b(ONB|7X|CHK|MED|HH|SBW|SMF|SUP|FAQ|BC|BW|BM|PB|NN|BN)[\s_-]*0*(\d{1,3})\b/);
  return m ? `${m[1]}-${m[2].padStart(2, "0")}` : null;
}

export const videoPublicUrl = (path: string, version?: string) =>
  `${supabaseUrl()}/storage/v1/object/public/program-videos/${path}${version ? `?v=${encodeURIComponent(version)}` : ""}`;

/** Every uploaded video, by code (tolerates the table not existing yet). */
export async function loadVideos(supabase: SupabaseClient, prefix?: string): Promise<Map<string, ProgramVideo>> {
  let q = supabase.from("program_videos").select("code, path, portrait, seconds, uploaded_at");
  if (prefix) q = q.like("code", `${prefix}-%`);
  const { data } = await q;
  return new Map((data ?? []).map((v) => [v.code as string, {
    code: v.code as string, url: videoPublicUrl(v.path as string, v.uploaded_at as string), portrait: v.portrait as boolean | null, seconds: v.seconds as number | null,
  }]));
}
