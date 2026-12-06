/**
 * December 6 (Michael): "Where to buy" on medal items. Links live in ONE place, the FAQ shopping lists
 * (Coach → FAQ, "Name | note | buy link"). A medal item whose title or detail names one of those products gets a
 * button, but only once that product has a link. Products not listed here match on their FAQ name as written.
 */
export type BuyLink = { label: string; url: string };

// FAQ name → what to look for in a medal item's text.
const MATCH: Record<string, RegExp> = {
  "Magnesium glycinate": /magnesium/i,
  "Vitamin D": /vitamin d\b/i,
  "Creatine monohydrate": /creatine/i,
  "Omega-3 (fish or krill oil)": /omega|fish oil|krill/i,
  "Protein powder": /protein powder/i,
  "Collagen protein powder": /collagen/i,
  "Chlorophyll": /chlorophyll/i,
  "Chromium picolinate": /chromium/i,
  "Boron": /\bboron\b/i,
  "L-theanine": /theanine/i,
  "Zinc": /\bzinc\b/i,
  "Cacao nibs": /cacao/i,
  "Cocoa powder": /cocoa/i,
  "Holy basil seeds": /holy basil/i,
  "Goji berries": /goji/i,
  "Tart cherry juice": /tart cherr/i,
  "Kiwis": /kiwi/i,
  "Kinobody sleep supplement": /kinobody sleep|sleep supplement/i,
  "Kino Octane": /octane|pre-?workout/i,
  "Kino Aminos": /aminos/i,
  "Fabula coffee": /fabula|black coffee|coffee black/i,
  "Organic yerba mate": /yerba/i,
  "Curcumin": /curcumin/i,
  "Saffron": /saffron/i,
  "Ashwagandha": /ashwagandha/i,
  "Glycine": /glycine/i,
  "Flaxseed oil": /flaxseed oil/i,
  "Olive oil": /olive oil/i,
  "Potatoes and sweet potatoes": /sweet potato/i,
  "Bone broth": /bone broth/i,
  "Blackout shades": /blackout/i,
  "Real alarm clock": /alarm clock/i,
  "Earplugs": /earplug/i,
  "Eye mask with a nose flap": /eye mask/i,
  "HEPA air purifier": /air purifier|hepa/i,
  "Shower filter": /shower filter/i,
  "Reverse osmosis filter": /reverse osmosis/i,
  "Fragrance-free detergent and wool dryer balls": /detergent|dryer ball/i,
  "Standing desk or walking pad": /standing desk|walking pad/i,
  "Jump rope": /jump rope|jump training/i,
  "Training notebook": /training notebook/i,
  "Pull-up bar": /pull-?up bar/i,
  "Resistance bands": /\bband(ed|s)?\b|band-assisted/i,
  "Adjustable dumbbells": /dumbbell/i,
  "Incline bench": /incline bench/i,
  "Weight sled": /\bsled\b/i,
  "Foam roller": /foam roll|rumble ?roll/i,
  "Glass Tupperware": /tupperware/i,
  "Glass jars": /glass jar/i,
  "Vitamix 5200 blender": /vitamix|blender/i,
  "Ninja Belgian waffle maker": /waffle/i,
  "Our Place Wonder Oven (air fryer)": /air fryer|wonder oven/i,
  "Cheese grater": /grater/i,
};
// Items that mention a product without being about buying it.
const SKIP = /blood test|doctor/i;
// Per product: items that name it only in passing ("coffee black, protein powder allowed", a potassium food list).
const NOT: Record<string, RegExp> = {
  "Protein powder": /coffee/i,
  "Potatoes and sweet potatoes": /potassium/i,
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every FAQ product with a link, once each (the same product can sit in two lists). */
export function faqBuyLinks(lists: { links?: { label?: string; url?: string }[] | null }[]): BuyLink[] {
  const seen = new Map<string, BuyLink>();
  for (const l of lists.flatMap((i) => i.links ?? [])) {
    const label = (l.label ?? "").trim(), url = (l.url ?? "").trim();
    if (label && /^https?:\/\//i.test(url) && !seen.has(label)) seen.set(label, { label, url });
  }
  return [...seen.values()];
}

/** The products a medal item names that have a link, in the order the item names them. */
export function buyLinksFor(text: string, links: BuyLink[]): BuyLink[] {
  if (!text || SKIP.test(text)) return [];
  const hits: { at: number; link: BuyLink }[] = [];
  const urls = new Set<string>();
  for (const link of links) {
    const re = MATCH[link.label] ?? new RegExp(`\\b${escape(link.label)}\\b`, "i");
    const m = re.exec(text);
    if (m && !NOT[link.label]?.test(text) && !urls.has(link.url + link.label)) { hits.push({ at: m.index, link }); urls.add(link.url + link.label); }
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.link);
}
