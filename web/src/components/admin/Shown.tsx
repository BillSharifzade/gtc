'use client';
// «На сайте» / «Скрыто»: one switch in a list row that takes the row off the site without deleting it.
import { useState } from 'react';
import { Switch, fail, toast } from './ui';

/**
 * Switches being saved show their new state at once. `save` writes the change and reloads the list;
 * only then does the switch go back to showing the saved value, so it never flickers.
 */
export function useShown() {
  const [flip, setFlip] = useState<Record<string, boolean>>({});
  const run = async (id: string, on: boolean, save: () => Promise<unknown>, done: string) => {
    setFlip(v => ({ ...v, [id]: on }));
    try { await save(); toast(done); } catch (e) { fail(e); }
    setFlip(v => Object.fromEntries(Object.entries(v).filter(([k]) => k !== id)));
  };
  return { on: (id: string, saved: boolean) => flip[id] ?? saved, busy: (id: string) => id in flip, run };
}

/**
 * The switch with its state in words. `note` says why a row that is switched on is still not seen
 * («вендор скрыт»), or what hiding it also hides. Presses never reach the row, which opens the editor.
 */
export function Shown({ on, busy, onChange, label, note, off = 'Скрыто' }: { on: boolean; busy?: boolean; onChange: (v: boolean) => void; label: string; note?: string; off?: string }) {
  return (
    <span className="shown" onClick={e => e.stopPropagation()}>
      <span className="shown__t"><b className={on && !note ? 'on' : undefined}>{on ? 'На сайте' : off}</b>{note ? <small>{note}</small> : null}</span>
      <Switch checked={on} disabled={busy} onChange={onChange} label={label} />
    </span>
  );
}
