import { contextBridge, ipcRenderer } from 'electron';
import { COMPANION_CHANNEL, type CompanionWord, type DesktopView } from '../app/shared/companion';

/** All the companion's desktop window can do: hear where the window edges are, and say three things. */
contextBridge.exposeInMainWorld('companion', {
  onView: (listener: (view: DesktopView) => void) => { ipcRenderer.on(COMPANION_CHANNEL, (_event, view: DesktopView) => listener(view)); },
  say: (word: CompanionWord) => ipcRenderer.send(COMPANION_CHANNEL, word),
});
