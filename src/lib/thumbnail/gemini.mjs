// Generates ONLY the background art (no text). The compositor adds all graphics.
const STYLE = `Warm cartoon illustration in the same style as the workshop sequence: rich detail, realistic proportions, like a high-quality animated series. Wide 16:9.`;
const RULES = `Keep the left third of the frame calm and uncluttered (a title will be placed there later), with the main subject on the right. Leave the top-left corner and top-right corner quiet. No text, no letters, no numbers, no logos, no labels, no watermarks.`;

export function buildPrompt(scene) {
  return `${STYLE}\n\n${scene.trim()}\n\n${RULES}`;
}

export async function generateBackground(scene) {
  const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image'; // Nano Banana 2
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: buildPrompt(scene) }] }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '16:9' } },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const json = await res.json();
  const parts = json?.candidates?.[0]?.content?.parts ?? [];
  const img = parts.find((p) => p.inlineData || p.inline_data);
  const data = img?.inlineData?.data ?? img?.inline_data?.data;
  if (!data) throw new Error('Gemini returned no image: ' + JSON.stringify(json).slice(0, 400));
  return Buffer.from(data, 'base64');
}
