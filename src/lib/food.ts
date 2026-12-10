export type FoodItem = {
  name: string;
  amount: string;
  calories: number;
  protein_g: number;
  fiber_g: number;
  potassium_mg: number;
  /** November 23: true when it's an alcoholic drink (the food AI marks it); its calories count as alcohol. */
  alcohol?: boolean;
} & Extras;

/**
 * December 10 (a client asked to see her fats): fats and carbs, with their parts. Optional, because meals logged
 * before this don't have them; the day breakdown says so instead of showing a wrong 0.
 */
export const EXTRA_KEYS = ["fat_g", "sat_fat_g", "unsat_fat_g", "trans_fat_g", "carbs_g", "sugar_g"] as const;
export type ExtraKey = (typeof EXTRA_KEYS)[number];
export type Extras = Partial<Record<ExtraKey, number>>;

/** Fats and carbs times k (only the ones the food has). */
export function scaleExtras(f: Extras, k: number): Extras {
  const out: Extras = {};
  for (const key of EXTRA_KEYS) { const v = f[key]; if (typeof v === "number" && Number.isFinite(v)) out[key] = Math.round(v * k * 10) / 10; }
  return out;
}

/** Fats and carbs added up over foods (a key only when some food has it). */
export function sumExtras(items: Extras[]): Extras {
  const out: Extras = {};
  for (const i of items) for (const key of EXTRA_KEYS) { const v = i[key]; if (typeof v === "number" && Number.isFinite(v)) out[key] = (out[key] ?? 0) + v; }
  return out;
}

/** Protein, fats with their parts, carbs with sugars and fiber, for a meal or a day. */
export type Breakdown = { protein: number; fat: number; sat: number; unsat: number; trans: number; carbs: number; sugar: number; fiber: number; withFats: number; foods: number };
export function breakdown(items: FoodItem[]): Breakdown {
  const b: Breakdown = { protein: 0, fat: 0, sat: 0, unsat: 0, trans: 0, carbs: 0, sugar: 0, fiber: 0, withFats: 0, foods: 0 };
  const n = (x: unknown) => Number(x) || 0;
  for (const i of items) {
    b.foods++; b.protein += n(i.protein_g); b.fiber += n(i.fiber_g);
    if (typeof i.fat_g === "number" || typeof i.carbs_g === "number") b.withFats++;
    b.fat += n(i.fat_g); b.sat += n(i.sat_fat_g); b.unsat += n(i.unsat_fat_g); b.trans += n(i.trans_fat_g);
    b.carbs += n(i.carbs_g); b.sugar += n(i.sugar_g);
  }
  return b;
}

export type FoodEstimate = { items: FoodItem[]; notes?: string };

export const DAILY_TARGETS = { protein_g: 120, fiber_g: 30, potassium_mg: 4700 };

export function totals(items: FoodItem[]) {
  return items.reduce(
    (t, i) => ({
      calories: t.calories + (Number(i.calories) || 0),
      protein_g: t.protein_g + (Number(i.protein_g) || 0),
      fiber_g: t.fiber_g + (Number(i.fiber_g) || 0),
      potassium_mg: t.potassium_mg + (Number(i.potassium_mg) || 0),
    }),
    { calories: 0, protein_g: 0, fiber_g: 0, potassium_mg: 0 },
  );
}

/** A food from a database, per 100 g, plus its usual serving if known. */
export type DbFood = {
  id: string; name: string; brand?: string | null; source: "usda" | "off";
  per100: { calories: number; protein_g: number; fiber_g: number; potassium_mg: number } & Extras;
  servingGrams?: number | null; servingLabel?: string | null;
  /** Household portions with their weight: [{label: "1 egg", grams: 50}, {label: "1 cup", grams: 245}]. */
  portions?: { label: string; grams: number }[];
};

const r1 = (n: number) => Math.round(n * 10) / 10;
/** Turn a database food plus an amount in grams into a log item. */
export function scaleFood(f: DbFood, grams: number, label?: string): FoodItem {
  const k = grams / 100;
  return {
    name: f.brand ? `${f.name} (${f.brand})` : f.name,
    amount: label ?? `${Math.round(grams)} g`,
    calories: Math.round(f.per100.calories * k),
    protein_g: r1(f.per100.protein_g * k),
    fiber_g: r1(f.per100.fiber_g * k),
    potassium_mg: Math.round(f.per100.potassium_mg * k),
    ...scaleExtras(f.per100, k),
  };
}

/** "6 oz" → 6 and "oz"; "1 1/2 cups" → 1.5 and "cups"; "1/2 avocado" → 0.5 and "avocado". */
export function parseQty(s: string): { n: number; unit: string; rest: string } | null {
  const m = s.match(/^\s*(?:(\d+(?:\.\d+)?)\s+)?(?:(\d+)\/(\d+)|(\d+(?:\.\d+)?))/);
  if (!m) return null;
  const n = (m[1] ? Number(m[1]) : 0) + (m[2] ? Number(m[2]) / Number(m[3]) : Number(m[4] ?? 0));
  return n > 0 ? { n, unit: s.slice(m[0].length).trim().toLowerCase(), rest: s.slice(m[0].length).trim() } : null;
}

/**
 * November 23 (Michael): is this an alcoholic drink? The food AI marks drinks from now on (alcohol: true/false);
 * older meals are matched by name (wine, beer, margarita, vodka soda...), leaving out food cooked with it.
 */
const DRINK = /\b(wine|ros[eé]|prosecco|champagne|cava|mimosa|sangria|beer|ale|lager|ipa|stout|porter|pilsner|cider|seltzer|white ?claw|truly|high ?noon|margarita|martini|mojito|cocktail|spritz|aperol|negroni|daiquiri|paloma|cosmo(politan)?|old fashioned|manhattan|bloody mary|vodka|tequila|mezcal|whiske?y|bourbon|scotch|rum|gin|brandy|cognac|sake|soju|hard kombucha|liqueur|baileys|kahl[uú]a|limoncello|shot|merlot|cabernet|pinot|chardonnay|sauvignon|riesling|malbec|zinfandel|moscato|syrah|shiraz|tempranillo|chianti|bellini|michelada|mule)\b/i;
const NOT_A_DRINK = /non[- ]?alcoholic|alcohol[- ]free|\b(n\/a|na|zero|0\.0%?)\b|vinegar|batter|braised|sauce|reduction|glaze|cake|cupcake|cookie|ginger ?beer|root ?beer|ginger ?ale|cream of|marinade|seltzer water|sparkling water|mineral water|steamed|poached|risotto|chicken|beef|shrimp|mussels|clams|salmon|pasta|bread|shot of espresso|espresso shot|wheatgrass|ginger shot|chowder|rose ?water|rosewater|candy|gumm(y|ies)|ice cream|chocolate|truffle/i;
export function isAlcohol(i: Pick<FoodItem, "name" | "alcohol">) {
  if (typeof i.alcohol === "boolean") return i.alcohol;
  const n = i.name ?? "";
  return DRINK.test(n) && !NOT_A_DRINK.test(n);
}
