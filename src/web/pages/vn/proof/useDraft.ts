import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Proof } from '../../../../shared/vn/proofs.ts';
import { api, ApiError } from '../../../lib/api.ts';

interface Changes { report?: string; explanations?: Record<string, string>; seen?: string[] }
const textsOf = (p: Proof) => ({ report: p.report ?? '', explanations: Object.fromEntries(p.lines.map((l) => [l.lineId, l.explanation ?? ''])), seen: p.seen });

/**
 * Saves a draft while it is being typed, one request after the other. What is typed is never thrown away: after a failure it
 * stays on the page and unsaved, and when somebody else saved meanwhile the person decides.
 */
export function useDraft(p: Proof, key: readonly unknown[]) {
  const qc = useQueryClient();
  const [texts, setTexts] = useState(() => textsOf(p));
  const [state, setState] = useState<'idle' | 'waiting' | 'saved' | 'failed' | 'stale'>('idle');
  const pending = useRef<Changes>({});
  const version = useRef(p.recordVersion);
  const timer = useRef<number>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const dirty = () => Object.keys(pending.current).length > 0;

  const save = useCallback(() => {
    window.clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      const body = pending.current;
      if (!Object.keys(body).length) return;
      pending.current = {};
      try {
        const next = await api<Proof>(`/proofs/${p.id}`, { method: 'PATCH', ifMatch: version.current, body });
        version.current = next.recordVersion;
        qc.setQueryData(key, next);
        if (!Object.keys(pending.current).length) setState('saved');
      } catch (err) {
        pending.current = { ...body, ...pending.current, ...(body.explanations ? { explanations: { ...body.explanations, ...pending.current.explanations } } : {}) };
        setState(err instanceof ApiError && err.problem.status === 412 ? 'stale' : 'failed');
      }
    });
    return chain.current;
  }, [p.id, qc]);

  const change = (c: Changes) => {
    setTexts((t) => ({ ...t, ...c, explanations: { ...t.explanations, ...c.explanations } }));
    pending.current = { ...pending.current, ...c, ...(c.explanations ? { explanations: { ...pending.current.explanations, ...c.explanations } } : {}) };
    // After a conflict nothing is sent until the person chose.
    if (state === 'stale') return;
    setState('waiting');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), 800);
  };

  // Somebody else saved and nothing of ours is waiting: show theirs.
  useEffect(() => {
    if (p.recordVersion === version.current || dirty()) return;
    version.current = p.recordVersion;
    setTexts(textsOf(p));
  }, [p]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty()) { void save(); e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); void save(); };
  }, [save]);

  /** Keep mine: send it on top of what is there now. Take theirs: drop mine. */
  async function resolve(mine: boolean) {
    const now = await api<Proof>(`/proofs/${p.id}`);
    version.current = now.recordVersion;
    if (mine) { setState('waiting'); return save(); }
    pending.current = {};
    setTexts(textsOf(now));
    setState('idle');
    qc.setQueryData(key, now);
  }
  return { texts, state, change, save, resolve };
}
