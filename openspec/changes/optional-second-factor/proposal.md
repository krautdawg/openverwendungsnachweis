# Second factor recommended, not mandatory

## Why

Tim, 2026-12-27: "not mandatory, strongly encouraged". Until now admins had to set up a second factor before any critical action. Volunteers and small shops fail at that step.

## What Changes

- No role and no module requires a second factor. A product or an operator makes it mandatory through `MFA_MODULES`.
- Critical actions still need a confirmation from the last ten minutes: with the factor; without one with the password; with neither by a new sign-in at the identity provider. Wrong passwords count and lock like at the sign-in.
- The app recommends a factor as one row of the open work. It can be put off for 30 days (migration `0005_second_factor_reminder.sql`). Before an agent gets access the hint is stronger.

## Impact

Specs: `auth`. Written and reviewed in OpenBetreuung (lane/mfa-optional, 526ad2c), ported without its own pages.
