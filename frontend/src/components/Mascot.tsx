import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import type { CompanionArrival } from '../../../app/shared/rpc';
import { call, onEvent } from '../lib/bridge';
import { indoors } from '../lib/chibiStage';
import { Chibi } from './Chibi';

/** She lives in the window, and leaves it for the desktop when she may and wants to. */
export default function Mascot({ roam }: { roam: boolean }) {
  const path = useLocation().pathname, [away, setAway] = useState(false), [arrival, setArrival] = useState<CompanionArrival | null>(null);
  useEffect(() => { const off = onEvent('companion.state', state => { setAway(state.outside); setArrival(state.at ?? null); }); void call('companion.roam', { on: roam }).catch(() => undefined); return off; }, [roam]);
  useEffect(() => () => { void call('companion.roam', { on: false }).catch(() => undefined); }, []);
  if (away || /^\/(watch|player)/.test(path)) return null;
  return <Chibi stage={indoors} path={path} arrival={arrival} leave={roam ? at => { setArrival(null); void call('companion.roam', { on: true, at }).then(state => setAway(state.outside), () => undefined); } : undefined} />;
}
