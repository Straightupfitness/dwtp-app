import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { askClaude, parseJson, type ContentBlock } from "@/lib/ai/anthropic";
import type { FoodEstimate } from "@/lib/food";
import { coachIds, notify } from "@/lib/notify";
import { adminClient } from "@/lib/supabase/admin";
import { loadFoodRules, loadMyFoods } from "@/lib/my-foods";

export const maxDuration = 60;

const SYSTEM = `You estimate the nutrition of a meal for a women's fat-loss coaching app (DWTP).
You get a photo of the meal, a spoken or typed description, or both.
Return ONLY a JSON object, no other text:
{"items":[{"name":"","amount":"","calories":0,"protein_g":0,"fiber_g":0,"potassium_mg":0,"fat_g":0,"sat_fat_g":0,"unsat_fat_g":0,"trans_fat_g":0,"carbs_g":0,"sugar_g":0,"alcohol":false}],"notes":""}
Rules:
- One entry per food you can identify. Use USDA-style typical values.
- "amount" in everyday units (e.g. "6 oz", "1 medium", "1 cup", "2 tbsp").
- Spoken descriptions often repeat words or whole phrases (speech-to-text glitches): list each food ONCE, unless she clearly says she had it more than once ("two of", "another"). Never return the same food twice.
- If the description gives amounts or brands, use them over what the photo suggests.
- Include sauces, oils, butter, dressings and drinks: the "tiny calories" count.
- When unsure of portion size, assume a typical home portion and say so in "notes" (one short sentence).
- Whole numbers for calories and potassium; one decimal for protein, fiber, fats and carbs.
- FATS AND CARBS (December 10): "fat_g" is total fat, split into "sat_fat_g" (saturated), "unsat_fat_g" (unsaturated: mono and
  poly together) and "trans_fat_g" (trans); the three add up to about the total. "carbs_g" is total carbohydrate (fiber included,
  as on a US label) and "sugar_g" is total sugars.
- If her food rules or usual foods are given, they win over what a photo seems to show (a sausage she logs as turkey sausage IS turkey sausage).
- PACKAGED FOOD (November 21, Elizabeth): if a photo shows a package, a jar or a Nutrition Facts label, read the label. Use the label's
  numbers exactly (calories, protein, fiber, potassium, fats and carbs per serving; unsaturated = total fat minus saturated and trans when the label doesn't list it) and its full serving size as the amount, word for word
  (e.g. "2 scoops (50 g)", not "1 scoop"). One labeled serving is the default. Only change the amount when her description
  says how much she used ("1 scoop", "half a serving", "2 servings"), and then scale every number from the label.
  Name it by brand and product (e.g. "Orgain Organic Protein, Creamy Chocolate Fudge"). If one photo shows the front and another
  the label, they're the same product: list it once. A label missing a number (often potassium): estimate that one only.
- ALCOHOL (November 23): set "alcohol": true on every alcoholic drink (wine, beer, hard seltzer, cocktails, spirits, mixed drinks),
  with its full calories including any mixer in the same glass. Use a typical pour when she doesn't say (wine 5 oz, beer 12 oz,
  spirits 1.5 oz). Food cooked with alcohol (wine sauce, beer-battered fish) and non-alcoholic drinks are "alcohol": false.
- If it isn't food, return {"items":[],"notes":"I couldn't see any food in this."}`;

export async function POST(req: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { image, text } = (await req.json()) as { image?: string; text?: string };
  if (!image && !text?.trim()) return NextResponse.json({ error: "Add a photo or describe the meal." }, { status: 400 });

  const content: ContentBlock[] = [];
  if (image) {
    const m = image.match(/^data:(image\/[a-z]+);base64,(.+)$/);
    if (!m) return NextResponse.json({ error: "Unreadable photo." }, { status: 400 });
    content.push({ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } });
  }
  // November 18 (Heather): her food rules and the foods she usually logs, so the guess fits her
  // ("it's never pork sausage, it's turkey").
  const [rules, mine] = await Promise.all([loadFoodRules(supabase, user.id), loadMyFoods(supabase, user.id, 40)]);
  const about: string[] = [];
  if (rules) about.push(`HER FOOD RULES (always true for her; never identify a food that breaks them, pick the version that fits, e.g. "no pork" means sausage or bacon is turkey or chicken, "gluten-free" means bread or pasta is gluten-free): ${rules}`);
  if (mine.length) about.push(`FOODS SHE LOGS OFTEN (name, usual amount, calories, protein). When what you see or read matches one of these, use her name for it and scale its numbers to the amount: ${mine.map((f) => `${f.name} | ${f.amount} | ${f.calories} kcal | ${f.protein_g} g`).join("; ")}`);
  if (about.length) content.push({ type: "text", text: about.join("\n\n") });
  content.push({ type: "text", text: text?.trim() ? `Her description: ${text.trim()}` : "Estimate this meal." });

  try {
    let estimate: FoodEstimate;
    try { estimate = parseJson<FoodEstimate>(await askClaude({ system: SYSTEM, content })); }
    catch (e) {
      // November 20: a reply that wasn't clean JSON gets one more try before she sees an error.
      if (!/No JSON|JSON|Unexpected token/i.test(String((e as Error).message))) throw e;
      estimate = parseJson<FoodEstimate>(await askClaude({ system: SYSTEM, content: [...content, { type: "text", text: "Reply with the JSON object only: no words before or after it." }] }));
    }
    // Belt and braces: the same food with the same amount listed twice in a row is a dictation repeat.
    estimate.items = (estimate.items ?? []).filter((it, i, a) => !a.slice(0, i).some((x) => x.name.trim().toLowerCase() === it.name.trim().toLowerCase() && x.amount.trim().toLowerCase() === it.amount.trim().toLowerCase())).slice(0, 20);
    return NextResponse.json(estimate);
  } catch (e) {
    console.error("food analyze failed", e);
    const why = explain(String((e as Error).message ?? e));
    // November 5: a setup problem (like no API credit) goes to Michael, once a day; clients get a calm message
    // and the other ways to log.
    if (why.startsWith("Setup:")) {
      await tellMichael(why).catch(() => {});
      return NextResponse.json({ error: "Calculate isn't working right now. Use Search or Barcode to add this meal. Michael has been told." }, { status: 502 });
    }
    return NextResponse.json({ error: why }, { status: 502 });
  }
}

async function tellMichael(why: string) {
  const db = adminClient();
  const day = new Date().toISOString().slice(0, 10);
  const ids = await coachIds();
  if (!ids.length) return;
  const { error } = await db.from("notification_log").insert({ user_id: ids[0], key: `ai-setup:${day}` });
  if (error) return; // already told today
  const body = why.replace(/^Setup: /, "");
  await notify(ids, { title: "Food logging AI is down", body, url: "/coach", email: { subject: "DWTP: food logging AI is down", text: `Clients can't use "Type it" to calculate meals right now.\n\n${body}\n\nSearch and Barcode still work.` } });
}

/** Turn setup problems into a message that says what to fix; everything else stays friendly. */
function explain(msg: string): string {
  if (msg.includes("ANTHROPIC_API_KEY is not set")) return "Setup: ANTHROPIC_API_KEY isn't reaching the app. Check it's in Vercel for Production, then redeploy.";
  if (msg.includes(" 401")) return "Setup: Anthropic rejected the API key (401). Re-copy the key into Vercel and redeploy.";
  if (/credit|billing|balance/i.test(msg)) return "Setup: the Anthropic account has no credit. Add credit at console.anthropic.com → Billing.";
  if (msg.includes(" 403")) return "Setup: the API key doesn't have permission (403). Check the key's workspace at console.anthropic.com.";
  if (msg.includes(" 404") || /model/i.test(msg)) return `Setup: model problem. ${msg.slice(0, 200)}`;
  if (msg.includes(" 429")) return "Too many requests right now. Wait a minute and try again.";
  if (msg.includes(" 529") || msg.includes(" 503")) return "The AI is busy right now. Try again in a minute.";
  if (msg.startsWith("Anthropic API")) return `AI error: ${msg.slice(0, 200)}`;
  return "The AI couldn't read that meal. Try again, or type it in.";
}
