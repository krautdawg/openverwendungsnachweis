import { z } from 'zod';
import { AGENT_SCOPES, version } from './common.ts';

/** Settings of the grants: the weekly mail, and what agents may read. */
export const grantSettings = z.object({ digestMail: z.boolean(), agentScope: z.enum(AGENT_SCOPES), agentScopeAt: z.string().nullable(), updatedAt: z.string(), version });
export type GrantSettings = z.infer<typeof grantSettings>;
export const grantSettingsPatch = z.object({ digestMail: z.boolean().optional() }).strict();
/** `understood`: the admin read who receives the data with this scope. */
export const agentScopeInput = z.object({ scope: z.enum(AGENT_SCOPES), understood: z.literal(true) }).strict();
