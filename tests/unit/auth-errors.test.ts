import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTH_MESSAGES as M, authErrorMessage } from '../../src/lib/auth-errors.ts';

test('maps Supabase error codes, not message text', () => {
  assert.equal(authErrorMessage({ code: 'invalid_credentials', status: 400, message: 'anything' }, 'sign-in'), M.invalidCredentials);
  assert.equal(authErrorMessage({ code: 'over_request_rate_limit', status: 429 }, 'sign-in'), M.rateLimited);
  assert.equal(authErrorMessage({ code: 'over_email_send_rate_limit', status: 429 }, 'reset-request'), M.rateLimited);
  assert.equal(authErrorMessage({ status: 429 }, 'sign-up'), M.rateLimited);
  assert.equal(authErrorMessage({ code: 'captcha_failed', status: 400 }, 'sign-up'), M.captcha);
  assert.equal(authErrorMessage({ code: 'weak_password', status: 422 }, 'sign-up'), M.weakPassword);
  assert.equal(authErrorMessage({ code: 'email_not_confirmed', status: 400 }, 'sign-in'), M.notConfirmed);
  // A message that merely mentions a password must not be classified as weak_password any more.
  assert.equal(authErrorMessage({ code: 'unexpected_failure', status: 500, message: 'password hash failed' }, 'sign-in'), M.generic);
});

test('sign-up never reveals that an account exists', () => {
  for (const code of ['user_already_exists', 'email_exists', 'phone_exists'])
    assert.equal(authErrorMessage({ code, status: 422 }, 'sign-up'), M.cannotCreate, code);
  assert.equal(authErrorMessage({ code: 'user_already_exists' }, 'sign-up'), authErrorMessage({ code: 'signup_disabled' }, 'sign-up'));
  // Wrong password and unknown account are the same message on sign-in.
  assert.equal(authErrorMessage({ code: 'invalid_credentials', status: 400 }, 'sign-in'), authErrorMessage({ status: 400 }, 'sign-in'));
});

test('network failures and reset-link problems', () => {
  assert.equal(authErrorMessage({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }, 'sign-in'), M.offline);
  assert.equal(authErrorMessage({ code: 'session_not_found', status: 403 }, 'reset-update'), M.resetLinkInvalid);
  assert.equal(authErrorMessage({ code: 'weak_password', status: 422 }, 'reset-update'), M.weakPassword);
  assert.equal(authErrorMessage({ code: 'same_password', status: 422 }, 'reset-update'), M.samePassword);
  assert.equal(authErrorMessage(null, 'sign-in'), M.generic);
});
