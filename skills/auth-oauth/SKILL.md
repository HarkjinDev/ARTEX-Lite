---
name: auth-oauth
description: "Invoke this skill for authorized OAuth 2.0 and OpenID Connect (OIDC) security reviews: redirect URI validation, state and PKCE enforcement, scope boundaries, and token handling."
---

# OAuth 2.0 & OIDC Security Assessment

Structured verification checklist for OAuth 2.0 and OpenID Connect flows under an authorized engagement. Focus on verifying authorization-flow integrity and redirect/token isolation using authorized test accounts.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-oauth`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Operate strictly within `TaskScope` and use only authorized test accounts and test OAuth clients.
- Do not interact with real third-party user accounts or external domains outside scope.

## Verification Checklist

### 1. Redirect URI Validation
- [ ] Verify whether `redirect_uri` is validated by exact string matching against registered client URIs rather than prefix, suffix, substring, or wildcard matching.
- [ ] Check whether path traversal, subdomain confusion, or open redirects on the registered callback domain can redirect authorization codes or tokens.

### 2. CSRF & Flow Integrity (`state`, `nonce`, PKCE)
- [ ] Verify whether the `state` parameter is required, cryptographically unpredictable, bound to the user session, and single-use to prevent login/account-linking CSRF.
- [ ] Confirm that public clients (SPA, mobile, native) enforce PKCE (`code_challenge` with `S256`) and reject downgrade to `plain` or missing `code_verifier`.
- [ ] For OIDC flows, verify `nonce` validation on ID tokens to prevent replay.

### 3. Authorization Code & Token Handling
- [ ] Confirm authorization codes are single-use, short-lived, and bound to the requesting `client_id` and `redirect_uri`.
- [ ] Check whether deprecated Implicit Flow (`response_type=token`) is disabled in favor of Authorization Code + PKCE.
- [ ] Verify tokens are not leaked in URL query parameters, `Referer` headers, browser history, or client-side logs.

### 4. Scope & Account Linking Controls
- [ ] Verify that requested scopes cannot be silently escalated beyond user consent or client registration.
- [ ] Check whether social/SSO account linking verifies email ownership before merging with an existing local account.

## Evidence & Remediation
- Document the exact OAuth flow step, parameters, observed behavior, and security boundary impact.
- Recommend exact `redirect_uri` matching, mandatory session-bound `state` and `S256` PKCE, single-use authorization codes, and strict account-linking verification.
