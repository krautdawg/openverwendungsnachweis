import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import type { PlanDto, Project, projectList } from '../../../../shared/vn/grants.ts';
import { api } from '../../../lib/api.ts';

/**
 * What several lanes read. Keys: ['projects'] for the list, ['project', id, …] for everything of one project, ['receipts', …],
 * ['points', …]. A write that moves money invalidates all four and ['overview-counts'] (`moneyKeys`).
 */
export const moneyKeys = [['projects'], ['project'], ['receipts'], ['points'], ['overview-grants'], ['overview-counts']] as const;

export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: () => api<z.infer<typeof projectList>>('/projects?limit=200') });
export const useProject = (id: string | undefined) => useQuery({ queryKey: ['project', id], queryFn: () => api<Project>(`/projects/${id}`), enabled: !!id, retry: false });
/** Versions of the plan, the newest first: `data[0].lines` are the lines a receipt can go to. */
export const usePlans = (projectId: string | undefined) => useQuery({ queryKey: ['project', projectId, 'plans'], queryFn: () => api<PlanDto[]>(`/projects/${projectId}/plans`), enabled: !!projectId });
