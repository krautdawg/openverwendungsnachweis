import type { FastifyRequest } from 'fastify';
import type { Db } from './db.ts';
import { extensions } from './extensions.ts';

/** The countable things a quota can cover; `invitation` is a mail to somebody who has no account yet. A product adds its own and calls assertCanAdd before the insert. */
export type Countable = 'file' | 'invitation' | 'project';

export interface LimitHooks {
  /** Before an uploaded file is created; throw a Problem to refuse. `bytes` only for files. */
  assertCanAdd?: (ctx: { db: Db; organizationId: string; what: Countable; bytes?: number }) => Promise<void>;
  /**
   * Before every writing API request (not GET/HEAD/OPTIONS), after the actor is known; throw a Problem to refuse (for
   * example a read-only account). It decides itself which writes stay open (sign-in, exports).
   */
  writeGuard?: (req: FastifyRequest) => Promise<void>;
  /** Before each mail about a task: `full` names the title, `neutral` leaves out everything the sender wrote, `none` sends no mail. */
  taskMail?: (ctx: { db: Db; organizationId: string }) => Promise<'full' | 'neutral' | 'none'>;
}

/** Asks every registered extension; no extension, no limit. */
export async function assertCanAdd(db: Db, organizationId: string, what: Countable, bytes?: number) {
  for (const e of extensions) await e.limits?.assertCanAdd?.({ db, organizationId, what, bytes });
}

/** Called once per writing API request from app.ts. */
export async function writeGuard(req: FastifyRequest) {
  for (const e of extensions) await e.limits?.writeGuard?.(req);
}

/** How the mail about a task goes out: with its title, unless an extension says otherwise. */
export async function taskMail(db: Db, organizationId: string) {
  for (const e of extensions) if (e.limits?.taskMail) return e.limits.taskMail({ db, organizationId });
  return 'full' as const;
}
