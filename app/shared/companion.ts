import type { CompanionArrival } from './rpc';

/** What the desktop window of the companion hears from the app, and what it may say. */
interface Box { left: number; right: number; top: number; bottom: number }
export interface DesktopView { width: number; height: number; ledges: (Box & { id: string })[]; home?: Box; at?: CompanionArrival }
export type CompanionWord = { type: 'ready' } | { type: 'hover'; over: boolean } | { type: 'home'; at: CompanionArrival };
export const COMPANION_CHANNEL = 'aniverse:companion';
