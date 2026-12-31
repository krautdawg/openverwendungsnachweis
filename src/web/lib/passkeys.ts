import { startAuthentication } from '@simplewebauthn/browser';
import { api } from './api.ts';

/** Asks the browser for a passkey between `<path>/options` and `<path>/verify`. Any error but an ApiError: the browser cancelled. */
export async function confirmPasskey<T>(path: string, ticket?: string) {
  const optionsJSON = await api<Parameters<typeof startAuthentication>[0]['optionsJSON']>(`${path}/options`, { method: 'POST', body: { ticket } });
  return api<T>(`${path}/verify`, { method: 'POST', body: { ticket, response: await startAuthentication({ optionsJSON }) } });
}
