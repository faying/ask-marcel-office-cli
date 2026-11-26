import { describe, expect, it } from 'bun:test';
import { createFileSystemFake } from '@ask-marcel/office-core/test-helpers/filesystem-fake.ts';
import type { FileSystemFake } from '@ask-marcel/office-core/test-helpers/filesystem-fake.ts';
import { createLoggerFake } from '@ask-marcel/office-core/test-helpers/logger-fake.ts';
import type { FetchFn } from './auth.ts';
import { createAuthLadder } from './auth.ts';

// A tenant can end the sign-in session before the 24 hours of the client: a
// Conditional Access sign-in frequency policy. Entra then refuses the refresh
// token with AADSTS70043, BadTokenDueToSignInFrequency (seen about 4 hours
// after the browser sign-in, 2026-11-26). The session ended all the same, so the error
// carries the cause `session_ended`, names the code that Entra gave and names
// the sign-in frequency.

const CACHE_PATH = '/virtual/token-cache.json';
const LEAKED = 'eyJleaked-secret';

const refusal = (aadsts: string): string =>
  JSON.stringify({
    error: 'invalid_grant',
    error_description: `${aadsts}: The refresh token has expired or is invalid due to sign-in frequency checks by conditional access. ${LEAKED}`,
  });

const sessionOnDisk = (): FileSystemFake => {
  const fs = createFileSystemFake();
  fs.seed(CACHE_PATH, JSON.stringify({ access_token: 'expired', expires_on: 0, refresh_token: 'the-refresh-token', chatsvcagg_region: 'emea' }));
  return fs;
};

const refusing = (body: string): FetchFn => {
  return async () => new Response(body, { status: 400, headers: { 'content-type': 'application/json' } });
};

const ladderOn = (fs: FileSystemFake, fetchFn: FetchFn): ReturnType<typeof createAuthLadder> =>
  createAuthLadder({ cachePath: CACHE_PATH, browserProfileDir: '/virtual/profile', logger: createLoggerFake(), fs, interactive: false, fetchFn });

const expectSignInFrequency = (result: unknown, code: string, aadsts: string): void => {
  expect(result).toMatchObject({ ok: false, error: { type: 'auth_failed', code, cause: 'session_ended' } });
  const message = (result as { error: { message: string } }).error.message;
  expect(message).toContain('The sign-in session ended');
  expect(message).toContain(`(${aadsts})`);
  expect(message).toContain('sign-in frequency');
  expect(message).toContain('Run `{auth-bin} login`');
  expect(message).not.toContain('leaked');
};

describe('a redemption that Entra refuses because of a sign-in frequency policy', () => {
  it('gives the basic token a not_authenticated error with the cause session_ended for AADSTS70043', async () => {
    expectSignInFrequency(await ladderOn(sessionOnDisk(), refusing(refusal('AADSTS70043'))).getAccessToken(), 'not_authenticated', 'AADSTS70043');
  });

  it('gives the Teams chat history token a secondary_token_unavailable error that names AADSTS70043', async () => {
    expectSignInFrequency(await ladderOn(sessionOnDisk(), refusing(refusal('AADSTS70043'))).getIc3AccessToken(), 'secondary_token_unavailable', 'AADSTS70043');
  });

  it('still names AADSTS700084 when the 24 hours of the client ended the session', async () => {
    const body = JSON.stringify({ error: 'invalid_grant', error_description: 'AADSTS700084: The refresh token was issued to a single page app (SPA).' });
    const result = await ladderOn(sessionOnDisk(), refusing(body)).getAccessToken();
    expect(result).toMatchObject({ ok: false, error: { cause: 'session_ended', message: expect.stringContaining('(AADSTS700084)') } });
  });
});
