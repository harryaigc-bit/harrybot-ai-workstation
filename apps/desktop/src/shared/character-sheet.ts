export const SHEET_VIEWS = ['closeup', 'front', 'side', 'back'] as const;
export type SheetView = (typeof SHEET_VIEWS)[number];
export interface SheetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type SheetRegions = Record<SheetView, SheetRect>;
export const SHEET_REGIONS: SheetRegions = {
  closeup: { x: 0, y: 0, width: 3 / 7, height: 1 },
  front: { x: 3 / 7, y: 0, width: 4 / 21, height: 1 },
  side: { x: 13 / 21, y: 0, width: 4 / 21, height: 1 },
  back: { x: 17 / 21, y: 0, width: 4 / 21, height: 1 },
};
export const CHARACTER_SHEET_PROMPT = `Generate ONE coherent high-resolution live-action film casting and wardrobe test sheet in a single image, landscape. Photographed on an 85mm cinema lens in a studio against one continuous plain warm-light-grey seamless paper backdrop with soft directional softbox key lighting, gentle natural shadow falloff, crisp moist eye catchlights, genuine human skin translucency and subsurface scattering, healthy natural undertones with a matte-natural live-action skin finish (no greasy/oily face shine, no blotchy micro-contrast, no oversharpened sandpaper skin noise, no plastic smoothing), and gentle floor contact shadows under the shoes. Strict real-world camera photography: NOT a 3D render, NOT CGI or MetaHuman, NOT digital painting. Strict facial identity and landmark consistency: preserve exact bone structure, eye/brow/nose/lip proportions, and ONLY the character's documented or reference-anchored permanent facial marks/moles/scars — NEVER invent random stray moles, earlobe dots, or shifting cheek speckles across outfits. Strict real-world garment & wet-cloth physics: woven cotton, denim, knitwear, and workwear turn darker, heavier, and completely matte light-absorbing when damp or wet (NEVER shiny wet leather or plastic-bag specular glare); raincoats and windbreakers use semi-matte frosted worn nylon or oxford fabric with soft diffused reflections (NO harsh white cellophane or patent-leather glare); wet hair clumps naturally dark without white dandruff-like sparkle specks. Keep consistent identity, clothing, proportions and foot baseline. The left 43% is a large frontal face close-up. In the remaining space arrange three equally wide views: frontal body, strict 90-degree left profile, and rear. The FRONTAL BODY MUST HAVE NO HEAD AND NO NECK: the visible body starts naturally at the garment collar/shoulder line; do not depict a neck stump, neck column, mannequin head or severed anatomy. Preserve the entire garment, shoulders, arms, hands, legs and shoes. The profile and rear views retain the complete head-to-shoe figure. Leave clean gutters between the four regions so they can be cropped afterwards. No labels, text, borders, dividers, watermark, photographic frames or collage seams. Create the complete sheet directly; do not generate individual views to assemble later.`;

export function pixelSheetRegions(
  width: number,
  height: number,
  regions: SheetRegions = SHEET_REGIONS,
): SheetRegions {
  const pixels = {} as SheetRegions;
  for (const view of SHEET_VIEWS) {
    const r = regions[view];
    if (
      ![r.x, r.y, r.width, r.height].every(Number.isFinite) ||
      r.x < 0 ||
      r.y < 0 ||
      r.width <= 0 ||
      r.height <= 0 ||
      r.x + r.width > 1.000001 ||
      r.y + r.height > 1.000001
    )
      throw new Error('裁切区域超出总图边界');
    const x = Math.round(r.x * width),
      y = Math.round(r.y * height);
    const right = Math.min(width, Math.round((r.x + r.width) * width)),
      bottom = Math.min(height, Math.round((r.y + r.height) * height));
    if (right <= x || bottom <= y) throw new Error('裁切区域为空');
    pixels[view] = { x, y, width: right - x, height: bottom - y };
  }
  for (let i = 0; i < SHEET_VIEWS.length; i++)
    for (let j = i + 1; j < SHEET_VIEWS.length; j++) {
      const first = SHEET_VIEWS[i],
        second = SHEET_VIEWS[j];
      if (!first || !second) continue;
      const a = pixels[first],
        b = pixels[second];
      if (
        Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
        Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y)
      )
        throw new Error('四个裁切区域不能重叠');
    }
  return pixels;
}
