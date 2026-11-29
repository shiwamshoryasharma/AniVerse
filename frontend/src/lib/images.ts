/**
 * AniList serves each cover in several sizes under the same file name. Cards, rails and thumbnails show
 * a poster at roughly 60-190 px, so decoding the extra-large file wastes about four times the memory.
 */
export function coverSize(url: string, size: 'medium' | 'large'): string {
  return url.replace(/\/cover\/(?:extraLarge|large)\//, `/cover/${size}/`);
}
