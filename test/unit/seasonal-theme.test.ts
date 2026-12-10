import {expect,it,vi} from 'vitest';
import {Store} from '../../app/core/db/store';
import {SettingsService} from '../../app/core/settings';
import { activeSeasonalTheme } from '../../app/shared/seasonal';
import { BackupService } from '../../app/core/backup';

it('uses local, inclusive seasonal dates and restores the saved preference when the schedule ends', () => {
  const season = (month: number, day: number) => activeSeasonalTheme(new Date(2027, month, day, 23, 59), 'automatic', 'automatic');
  expect(season(10, 30)).toBeNull();
  expect(season(11, 1)).toBe('holiday');
  expect(season(11, 26)).toBe('holiday');
  expect(season(11, 27)).toBeNull();
  expect(season(0, 1)).toBe('new-year');
  expect(season(0, 15)).toBe('new-year');
  expect(season(0, 16)).toBeNull();
  expect(activeSeasonalTheme(new Date(2027, 11, 10), 'off', 'automatic')).toBeNull();
  expect(activeSeasonalTheme(new Date(2027, 5, 10), 'automatic', 'on')).toBe('new-year');
});

it('saves the seasonal controls locally and keeps portable backups compatible', () => {
  const db = new Store(':memory:');
  try {
    const settings = new SettingsService(db);
    expect(settings.get().appearance.holidayTheme).toBe('automatic');
    settings.update({ appearance: { holidayTheme: 'off', newYearTheme: 'on' } });
    const backup = new BackupService(db).create('2.6.0');
    expect(backup.settings.appearance).not.toHaveProperty('holidayTheme');
    expect(settings.reload().appearance).toMatchObject({ holidayTheme: 'off', newYearTheme: 'on' });
  } finally { db.close(); }
});
it('applies the seasonal dark palette once and restores the previous choice after December',()=>{
 const store=new Store(':memory:');const settings=new SettingsService(store);
 settings.update({appearance:{accent:'violet'}});
 // A real update has no rollout marker from an older version.
 store.db.prepare("DELETE FROM kv WHERE key=?").run('theme:festival-2026');
 settings.applySeasonalTheme(new Date(2026,10,1));expect(settings.get().appearance.accent).toBe('festival');
 settings.applySeasonalTheme(new Date(2026,11,31,23,59));expect(settings.get().appearance.accent).toBe('festival');
 settings.applySeasonalTheme(new Date(2027,0,1));expect(settings.get().appearance.accent).toBe('violet');
 settings.applySeasonalTheme(new Date(2027,0,2));expect(settings.get().appearance.accent).toBe('violet');store.close();
});
it('honours an early opt-out and permits manual selection after the promotion ends',()=>{
 const store=new Store(':memory:');const settings=new SettingsService(store);
 settings.applySeasonalTheme(new Date(2026,10,1));settings.update({appearance:{accent:'aqua'}});
 settings.applySeasonalTheme(new Date(2026,10,2));expect(settings.get().appearance.accent).toBe('aqua');
 settings.applySeasonalTheme(new Date(2027,0,1));expect(settings.get().appearance.accent).toBe('aqua');
 const clock=vi.spyOn(Date,'now').mockReturnValue(new Date(2027,0,2).getTime());
 try{settings.update({appearance:{accent:'festival'}});settings.applySeasonalTheme(new Date(2027,0,2));expect(settings.get().appearance.accent).toBe('festival');}finally{clock.mockRestore();store.close();}
});
