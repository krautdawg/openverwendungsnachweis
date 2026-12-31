import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireActor } from '../auth/session.ts';
import { config } from '../config.ts';
import { notFound, Problem } from '../http/problem.ts';
import { msg } from '../lang/index.ts';
import { mailHtml } from '../mail/html.ts';
import { mailer } from '../mail/transport.ts';
import { requirePerson } from '../policy.ts';
import { appUrlOf } from '../tenant.ts';
import { feedbackInput } from '../../shared/feedback.ts';
import { BRAND } from '../../shared/brand.ts';

/**
 * The feedback button of the shell: one mail to the operator (FEEDBACK_TO), nothing stored. The message must stay out of
 * the server log and the audit log, so nothing here logs or audits it. Never for agents or API keys (requirePerson, mcp.ts).
 */
export const feedbackRoutes: FastifyPluginAsyncZod = async (app) => {
  const limited = { rateLimit: { max: 10, timeWindow: '1 hour', keyGenerator: (req: { actor: { id: string } | null; ip: string }) => req.actor?.id ?? req.ip } };
  app.post('/feedback', { config: limited, schema: { tags: ['system'], summary: 'Feedback an den Betreiber schicken (E-Mail, wird nicht gespeichert)', body: feedbackInput, response: { 200: z.object({ sent: z.boolean() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePerson(actor);
    if (!config.feedbackTo) throw notFound('Seite');
    if (config.demoMode) return { sent: false };
    const user = await app.db.selectFrom('app_user').innerJoin('organization', 'organization.id', 'app_user.organization_id').select(['app_user.name', 'app_user.email', 'organization.name as organization']).where('app_user.id', '=', actor.id).executeTakeFirstOrThrow();
    const b = req.body;
    // For the operator, so in the installation's language, not the sender's.
    const kind = msg('de', `feedback.${b.kind}`);
    const subject = `Feedback ${BRAND.name}: ${kind} von ${user.name}${b.wantsReply ? ' (Antwort erwünscht)' : ''}`.replace(/\s+/g, ' ').slice(0, 150);
    const text = [b.message, '', '---', `Art: ${kind}`, `Antwort erwünscht: ${b.wantsReply ? 'ja' : 'nein'}`, `Name: ${user.name}`, `E-Mail: ${user.email}`, `Organisation: ${user.organization}`, `Seite: ${b.page}`, '„Antworten“ geht direkt an den Absender. Die Nachricht ist in der App nicht gespeichert.'].join('\n');
    try {
      await mailer().sendMail({
        from: config.mailFrom,
        to: config.feedbackTo,
        replyTo: { name: user.name, address: user.email },
        subject,
        text,
        html: mailHtml({ lang: 'de', subject, text, base: appUrlOf(undefined) }),
      });
    } catch {
      throw new Problem(502, 'mail-failed', 'Das Feedback konnte nicht gesendet werden.', 'Versuch es in ein paar Minuten noch einmal.');
    }
    return { sent: true };
  });
};
