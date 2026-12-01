import { useNetworkState } from 'expo-network';
import { useEffect, useState } from 'react';

import { aiStatus } from './ai';

let access: Promise<boolean> | null = null;

export const OFFLINE = 'You’re offline. Saving and AI need a connection.';
export const AI_OFF = 'AI is off for this account. You can still write and edit.';

// One answer for every AI control: offline, or no ai_access row, turns AI off with the reason.
export function useAiGate(): { ok: boolean; reason: string | null; offline: boolean } {
  const net = useNetworkState();
  const offline = net.isConnected === false || net.isInternetReachable === false;
  const [allowed, setAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    access ??= aiStatus()
      .then((s) => s.access)
      .catch(() => {
        access = null;
        return true;
      });
    access.then((a) => live && setAllowed(a));
    return () => {
      live = false;
    };
  }, []);

  if (offline) return { ok: false, reason: OFFLINE, offline };
  if (allowed === false) return { ok: false, reason: AI_OFF, offline };
  return { ok: true, reason: null, offline };
}

export function forgetAiAccess() {
  access = null;
}
