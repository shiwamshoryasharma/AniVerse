/** Title shown by Cloudflare interstitials in any language Cloudflare ships. */
export function isChallengeTitle(title: string): boolean {
  return /^(just a moment|attention required|un instant|einen moment|un momento|um momento|請稍候|しばらくお待ちください|잠시만 기다리십시오)/i.test(title.trim());
}
