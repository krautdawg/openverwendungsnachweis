import { createContext, useContext, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { FunderKind } from '../../../../shared/vn/common.ts';
import type { conditionList, Letter, Project, templateDto } from '../../../../shared/vn/grants.ts';
import { useText } from '../../../lang/index.ts';
import { api, ApiError, type ApiProblem } from '../../../lib/api.ts';
import { moneyKeys } from '../shared/queries.ts';

export type Reopened = Project['reopened'];
/** Where a section reports the receipts that stopped counting because of what it saved. */
export const ReopenedContext = createContext<(r: Reopened) => void>(() => undefined);

/** After a write: passes on the receipts that opened again, and refreshes everything that shows amounts. */
export function useDone() {
  const qc = useQueryClient();
  const report = useContext(ReopenedContext);
  return async (answer: unknown) => {
    const reopened = (answer as { reopened?: Reopened } | null | undefined)?.reopened;
    if (reopened) report(reopened);
    await Promise.all(moneyKeys.map((queryKey) => qc.invalidateQueries({ queryKey })));
  };
}

/** Runs a write and keeps its problem for the form. */
export function useSave() {
  const tx = useText();
  const done = useDone();
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  async function save<T>(send: () => Promise<T>): Promise<T | undefined> {
    setError(undefined);
    setBusy(true);
    try {
      const r = await send();
      await done(r);
      return r;
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError({ type: 'network', title: tx('shell.tryAgain'), status: 0 }));
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  const fail = (title: string) => setError(new ApiError({ type: 'incomplete', title, status: 0 }));
  return { save, busy, error, fail, clear: () => setError(undefined) };
}

/** The whole problem in words: title, detail, and the messages of fields that have no place of their own (`shown`). */
export const problemLines = (p: ApiProblem, shown: readonly string[] = []) => [...new Set([p.title, p.detail, ...(p.errors ?? []).filter((e) => !shown.includes(e.field)).map((e) => e.message)].filter((x): x is string => !!x))].join(' ');

export const useLetters = (projectId: string, fundingId: string) => useQuery({ queryKey: ['project', projectId, 'letters', fundingId], queryFn: () => api<Letter[]>(`/fundings/${fundingId}/letters`) });

export const useRules = (projectId: string, fundingId: string, history: boolean) => useQuery({ queryKey: ['project', projectId, 'rules', fundingId, history], queryFn: () => api<z.infer<typeof conditionList>>(`/fundings/${fundingId}/conditions${history ? '?history=true' : ''}`), placeholderData: (old) => old });
export type TemplateDto = z.infer<typeof templateDto>;
export const useTemplates = () => useQuery({ queryKey: ['grant-templates'], queryFn: () => api<TemplateDto[]>('/grant-templates'), staleTime: Infinity });

/** Authorities write a notice (Bescheid), everybody else an agreement. */
export const wording = (kind: FunderKind) => (['federal', 'state', 'municipal'].includes(kind) ? 'notice' : 'agreement');
