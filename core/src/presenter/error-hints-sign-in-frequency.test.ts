import { describe, expect, it } from 'bun:test';
import { findErrorHint } from './error-hints.ts';

// The session can end before the 24 hours of the client when the tenant sets
// a Conditional Access sign-in frequency. The hint of a session that ended
// says so, because a user of such a tenant sees the session end after a few
// hours.

const ended =
  'The token helper gave no basic token: exit code 1, errorCode not_authenticated, cause session_ended, 640 bytes on stdout. Run it by hand (`{auth-bin} token --tier basic`) to read its message and remedy.';

describe('the hint for a sign-in session that a sign-in frequency ended', () => {
  it('names the sign-in frequency of the tenant as a shorter limit', () => {
    expect(findErrorHint(ended, 'not_authenticated')?.hint).toContain('sign-in frequency');
  });
});
