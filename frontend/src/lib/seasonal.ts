import { createContext, useContext, useSyncExternalStore } from 'react';
import {seasonalVisuals} from '../../../app/shared/seasonal';
import {useSettings} from './queries';
const listeners=new Set<()=>void>();let timer:ReturnType<typeof setInterval>|undefined;
function subscribe(listener:()=>void){listeners.add(listener);timer??=setInterval(()=>{for(const fn of listeners)fn();},60_000);return()=>{listeners.delete(listener);if(!listeners.size){clearInterval(timer);timer=undefined;}};}
const snapshot = () => new Date().setHours(0, 0, 0, 0);
export const useSeasonalDate = () => new Date(useSyncExternalStore(subscribe, snapshot, snapshot));
export const DesktopSeasonalVisuals = createContext(true);
export function useSeasonalVisuals(){
 const now = useSeasonalDate();
 const accent=useSettings().appearance.accent;
 return useContext(DesktopSeasonalVisuals) && seasonalVisuals(now, accent);
}
