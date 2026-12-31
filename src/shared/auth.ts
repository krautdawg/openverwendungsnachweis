import { z } from 'zod';

export const email = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
  z.email('Bitte gib eine gültige E-Mail-Adresse an.').max(254),
);

export const loginBody = z.object({ email, password: z.string().min(1).max(128) });

export const setupBody = z.object({
  organizationName: z.string().trim().min(2, 'Mindestens 2 Zeichen.').max(200),
  name: z.string().trim().min(2, 'Mindestens 2 Zeichen.').max(120),
  email,
  password: z.string().min(12, 'Mindestens 12 Zeichen.').max(128, 'Höchstens 128 Zeichen.'),
});

export const levelSchema = z.enum(['none', 'read', 'write']);

export const me = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  organization: z.object({ id: z.uuid(), name: z.string(), isDemo: z.boolean() }),
  /** Effective level per module, so the UI can hide what the user may not use. The API enforces it regardless. */
  permissions: z.record(z.string(), levelSchema),
  roles: z.array(z.string()),
  /** Person fields the user's roles hide (birth_date, email, …); the UI leaves them out, the API enforces it. */
  restricted: z.array(z.string()).default([]),
  /**
   * Second factor. required: only for MFA modules (policy.ts, none by default); enrolled: TOTP or a passkey set up, or
   * (oidc) this session's identity provider proved MFA; password: the account has one; remind: recommend a factor now.
   */
  mfa: z.object({ required: z.boolean(), enrolled: z.boolean(), oidc: z.boolean().optional(), totp: z.boolean().optional(), passkey: z.boolean().optional(), password: z.boolean().optional(), remind: z.boolean().optional() }),
  /** order and hidden sections of the overview (empty order = default) */
  overviewLayout: z.object({ order: z.array(z.string()), hidden: z.array(z.string()) }).default({ order: [], hidden: [] }),
  /** The interface language this account chose (null = none; the request decides). */
  uiLanguage: z.enum(['de', 'en']).nullable().default(null),
});

/** Answer of a password login when the account uses TOTP: no session yet, only a short-lived ticket. */
export const loginTicket = z.object({ totpRequired: z.literal(true), ticket: z.string() });
/** A six-digit code, or a recovery code in any case, with or without dashes (normalised to "abcd-efgh-jkmn"). */
export const totpCode = z
  .string()
  .trim()
  .transform((v) => (/^\d{6}$/.test(v) ? v : v.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(.{4})(.{4})(.{4})$/, '$1-$2-$3')))
  .pipe(z.string().regex(/^(\d{6}|[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4})$/, 'Sechs Ziffern aus der App oder ein Wiederherstellungscode.'));

export const acceptInviteBody = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(12, 'Mindestens 12 Zeichen.').max(128, 'Höchstens 128 Zeichen.'),
});
export const passwordForgotBody = z.object({ email });
export const passwordResetBody = acceptInviteBody;
export const passwordChangeBody = z.object({
  currentPassword: z.string().min(1, 'Bitte gib Dein bisheriges Passwort ein.').max(128),
  newPassword: z.string().min(12, 'Mindestens 12 Zeichen.').max(128, 'Höchstens 128 Zeichen.'),
});
export type Me = z.infer<typeof me>;

/** Sections of the overview a user can order and hide. A product adds its own. */
export const OVERVIEW_SECTIONS = { steps: 'Jetzt dran', grants: 'Deine Förderungen', tasks: 'Deine Aufgaben' } as const;
export type OverviewSection = keyof typeof OVERVIEW_SECTIONS;
const sectionKey = z.enum(Object.keys(OVERVIEW_SECTIONS) as [OverviewSection, ...OverviewSection[]]);
export const overviewLayout = z.object({ order: z.array(sectionKey).max(20), hidden: z.array(sectionKey).max(20) });
export type OverviewLayout = z.infer<typeof overviewLayout>;

/** Only projects the person reaches: how many, receipts that do not count yet, and deadlines of the next 60 days or passed. */
const grantCounts = z.object({ projects: z.number().int(), openReceipts: z.number().int(), deadlines: z.number().int() });
export type GrantCounts = z.infer<typeof grantCounts>;

/** Waiting work for the overview and the rail. null = the user may not see that module. */
export const overviewCounts = z.object({
  persons: z.number().int().nullable(),
  myTasks: z.number().int(),
  openTasks: z.number().int(),
  grants: grantCounts.nullable(),
  /** First steps: done or not; null = not this user's job. `rules`: a value of a notice was compared; `receipts`: there is one. */
  setup: z.object({ mfa: z.boolean().nullable(), orgDetails: z.boolean(), users: z.boolean().nullable(), project: z.boolean().nullable(), rules: z.boolean().nullable(), receipts: z.boolean().nullable() }),
});
export type OverviewCounts = z.infer<typeof overviewCounts>;
