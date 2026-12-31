import { describe, expect, it } from 'vitest';
import { text } from '../web/lang/index.ts';
import { ACTION_LABEL, copyName } from './access.ts';

const roles = (...names: string[]) => names.map((name) => ({ name }));

describe('copyName', () => {
  it('finds the next free name', () => {
    expect(copyName('Koch', roles('Koch'))).toBe('Koch (Kopie)');
    expect(copyName('Koch', roles('Koch', 'Koch (Kopie)'))).toBe('Koch (Kopie 2)');
    expect(copyName('Koch', roles('Koch', 'Koch (Kopie)', 'Koch (Kopie 2)'))).toBe('Koch (Kopie 3)');
  });
  it('does not stack suffixes, in either language', () => {
    expect(copyName('Koch (Kopie)', roles('Koch', 'Koch (Kopie)'))).toBe('Koch (Kopie 2)');
    expect(copyName('Koch (Kopie 2)', roles('Koch (Kopie 2)'), 'copy')).toBe('Koch (copy)');
    expect(copyName('Koch (copy 4) (Kopie)', [])).toBe('Koch (Kopie)');
    expect(copyName('Koch (Teilzeit)', [])).toBe('Koch (Teilzeit) (Kopie)');
  });
  it('stays within 80 characters', () => {
    const long = 'x'.repeat(80);
    const first = copyName(long, []);
    expect(first).toBe(`${'x'.repeat(72)} (Kopie)`);
    const second = copyName(long, roles(first));
    expect(second).toHaveLength(80);
    expect(second.endsWith(' (Kopie 2)')).toBe(true);
  });
});

it('names every second-factor event as the settings page does', () => {
  for (const key of ['totp_enabled', 'totp_failed', 'totp_reset', 'passkey_registered', 'passkey_removed', 'login_recovery_code', 'step_up', 'step_up_recovery_code', 'step_up_failed', 'sessions_revoked'] as const) {
    expect(ACTION_LABEL[`auth.${key}`]).toBe(text('de', `settings.action.auth.${key}`));
  }
});
