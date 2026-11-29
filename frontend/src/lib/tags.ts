// Fixed hues for the common AniList genres; anything else gets a stable hash hue.
const HUES: Record<string, number> = {
  action: 8, adventure: 146, comedy: 46, drama: 282, ecchi: 336, fantasy: 262, horror: 350, 'mahou shoujo': 312,
  mecha: 205, music: 172, mystery: 238, psychological: 300, romance: 328, 'sci-fi': 192, 'slice of life': 104,
  sports: 24, supernatural: 276, thriller: 0,
};

export function tagHue(name: string) {
  const known = HUES[name.toLowerCase()];
  if (known !== undefined) return known;
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}
