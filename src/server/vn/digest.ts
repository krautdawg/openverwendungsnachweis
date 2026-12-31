import { todayIn } from '../../shared/dates.ts';
import type { UiLang } from '../../shared/lang.ts';
import { deadlinesOf, dueSoon, type Deadline } from '../../shared/vn/deadlines.ts';
import type { Db } from '../db.ts';
import { msg } from '../lang/index.ts';
import { mailHtml } from '../mail/html.ts';
import { mailer, senderOf } from '../mail/transport.ts';
import { can, loadGrants, type Actor } from '../policy.ts';
import { appUrlOf } from '../tenant.ts';
import { byDay, factsInScope } from './overview.ts';
import { openPoints } from './projects.ts';

const dayText = (d: string, lang: UiLang) => d.split('-').reverse().join(lang === 'en' ? '/' : '.');

export interface DigestFacts { due: Deadline[]; unclear: number; points: { project: string; count: number }[]; today: string }
/** Deadlines and counts only: what is in here ends up in mailboxes. No payee, no purpose, no amount. */
export function digestMail(lang: UiLang, f: DigestFacts, to: { name: string; organisation: string; url: string }) {
  const next = f.due.filter((d) => d.on! >= f.today).length;
  const counted = (key: 'subject' | 'unclear', count: number) => msg(lang, `budget.mail.${key}.${count === 1 ? 'one' : 'many'}`, { count });
  const what = (d: Deadline) => [
    msg(lang, d.on! < f.today ? 'budget.mail.passed' : d.kind === 'object' ? 'budget.mail.on' : 'budget.mail.latest', { what: msg(lang, `budget.mail.${d.kind as 'proof' | 'interim' | 'payout' | 'object'}`), day: dayText(d.on!, lang) }),
    [d.project, d.funder].filter(Boolean).join(', '),
    ...(d.notes.includes('maybe_earlier') ? [msg(lang, 'budget.mail.earlier')] : []),
  ].join('\n');
  const text = [
    msg(lang, 'budget.mail.hello', { name: to.name.split(' ')[0]! }),
    msg(lang, 'budget.mail.intro'),
    ...f.due.map(what),
    ...(f.unclear ? [counted('unclear', f.unclear)] : []),
    ...(f.points.length ? [[msg(lang, 'budget.mail.points'), ...f.points.map((p) => `- ${p.project}: ${p.count}`)].join('\n')] : []),
    msg(lang, 'budget.mail.link', { url: `${to.url}/fristen` }),
    msg(lang, 'budget.mail.foot', { organisation: to.organisation }),
  ].join('\n\n');
  const subject = counted('subject', next);
  return { subject, text, html: mailHtml({ lang, subject, text, base: to.url }) };
}

/**
 * The weekly mail, called hourly by index.ts: Monday from 07:00 in the organisation's time zone, only with a deadline in the
 * next 60 days, one per person and week, each about the projects that person reaches. The row in digest_sent and the mail
 * share a transaction: a second run finds the row, a refused mail leaves none and is tried again an hour later.
 */
export async function sendDigests(db: Db, now = new Date()): Promise<number> {
  const orgs = await db.selectFrom('organization as o').leftJoin('vn_settings as s', 's.organization_id', 'o.id')
    .select(['o.id', 'o.name', 'o.hostname', 'o.time_zone', 'o.mail_from_name', 'o.mail_from_address', 'o.mail_reply_to', 's.digest_mail']).where('o.is_demo', '=', false).orderBy('o.created_at').execute();
  let sent = 0;
  let refused: unknown;
  for (const org of orgs) {
    const today = todayIn(org.time_zone, now);
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: org.time_zone, hour: '2-digit', hourCycle: 'h23' }).format(now));
    if (org.digest_mail === false || new Date(`${today}T00:00:00Z`).getUTCDay() !== 1 || hour < 7) continue;
    const users = await db.selectFrom('app_user as u').select(['u.id', 'u.name', 'u.email', 'u.ui_language']).where('u.organization_id', '=', org.id).where('u.status', '=', 'active').where('u.invite_token_hash', 'is', null)
      .where((eb) => eb.not(eb.exists(eb.selectFrom('digest_sent as d').select('d.user_id').whereRef('d.user_id', '=', 'u.id').where('d.week_of', '=', today)))).orderBy('u.id').execute();
    for (const u of users) {
      // One dead mailbox must not keep the others from their mail; the error still reaches the log.
      try {
        const actor: Actor = { kind: 'user', id: u.id, userId: u.id, name: u.name, organizationId: org.id, grants: await loadGrants(db, u.id) };
        if (!can(actor, 'own_grants', 'read')) continue;
        const facts = await factsInScope(db, actor);
        const all = facts.flatMap((f) => deadlinesOf(f, today));
        const due = all.filter((d) => dueSoon(d, today)).sort(byDay);
        if (!due.some((d) => d.on! >= today)) continue;
        const points: DigestFacts['points'] = [];
        for (const f of facts) {
          const count = await openPoints(db, org.id, f.id, today);
          if (count) points.push({ project: f.name, count });
        }
        // Retention only starts once a proof is filed, so its missing day is no news.
        const unclear = all.filter((d) => !d.on && d.state === 'unknown' && d.kind !== 'retention').length;
        const url = appUrlOf(org);
        const mail = digestMail(u.ui_language ?? 'de', { due, unclear, points, today }, { name: u.name, organisation: org.name, url });
        const { name, address, replyTo } = senderOf(org);
        await db.transaction().execute(async (tx) => {
          const row = await tx.insertInto('digest_sent').values({ organization_id: org.id, user_id: u.id, week_of: today }).onConflict((oc) => oc.doNothing()).returning('user_id').executeTakeFirst();
          if (!row) return;
          await mailer().sendMail({ from: { name, address }, replyTo: replyTo ?? undefined, to: u.email, ...mail });
          sent++;
        });
      } catch (err) {
        refused ??= err;
      }
    }
  }
  if (refused) throw refused;
  return sent;
}
