import { composite } from '@/lib/thumbnail/composite.mjs';
import { generateBackground } from '@/lib/thumbnail/gemini.mjs';
import fs from 'fs';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req) {
  // Simple password gate so nobody else can spend your Gemini credits.
  // December 1: and only when signed in to the app as the coach.
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: me } = user ? await supabase.from('profiles').select('role').eq('id', user.id).single() : { data: null };
  if (me?.role !== 'coach') return new Response('Coach only', { status: 403 });
  if (!process.env.THUMBNAIL_PASSWORD || req.headers.get('x-thumbnail-key') !== process.env.THUMBNAIL_PASSWORD) {
    return new Response('Unauthorized', { status: 401 });
  }
  try {
    const { title, date, scene, strike = false } = await req.json();
    if (!title || !date || !scene) return new Response('title, date and scene are required', { status: 400 });
    const background = process.env.MOCK_BACKGROUND
      ? fs.readFileSync(process.env.MOCK_BACKGROUND) // local testing only
      : await generateBackground(scene);
    const png = await composite({ background, title, date, strike });
    return new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } });
  } catch (e) {
    return new Response(String(e.message || e), { status: 500 });
  }
}
