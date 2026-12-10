export function seasonalVisuals(now:Date,accent:string):boolean {
 return accent==='festival'&&now.getTime()>=new Date(2026,9,30).getTime()&&now.getTime()<new Date(2027,0,1).getTime();
}

export type SeasonalMode = 'automatic' | 'on' | 'off';
export type SeasonalTheme = 'holiday' | 'new-year';
export const SEASONAL_MODES = ['automatic', 'on', 'off'] as const;

export function activeSeasonalTheme(now: Date, holiday: SeasonalMode, newYear: SeasonalMode): SeasonalTheme | null {
  if (holiday === 'on') return 'holiday';
  if (newYear === 'on') return 'new-year';
  const month = now.getMonth(), day = now.getDate();
  if (newYear === 'automatic' && month === 0 && day <= 15) return 'new-year';
  return holiday === 'automatic' && month === 11 && day <= 26 ? 'holiday' : null;
}
