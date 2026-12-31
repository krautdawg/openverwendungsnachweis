## Why
Every app of the suite needs the files a public launch asks for, a bookable hosted offer on its landing page and an operator who cannot read customers' content (owner, 2026-12-27). So far they exist only in OpenHACCP.

## What Changes
- CONTRIBUTING, SECURITY, issue forms, user guide skeleton, `server.json` and `glama.json` with placeholders, and a test that fails in an app while placeholders are left.
- The landing page's hosted section shows a booking link when `HOSTED_SIGNUP_URL` is set.
- `OPERATOR_CONTENT_EXPORT=false` switches off `GET /operator/tenants/:id/export.zip`.
- A feedback button on every page of the shell mails the operator (`FEEDBACK_TO`); nothing is stored.

## Impact
Capability `platform`. No stored personal data, permission or audit event; the feedback mail (name, e-mail, organisation, page, message) belongs in the operator's privacy policy. The variables keep today's behaviour when unset.
