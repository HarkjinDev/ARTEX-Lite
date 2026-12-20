---
name: web-csrf-clickjacking
description: "Invoke this skill for authorized Cross-Site Request Forgery (CSRF) and UI redressing (clickjacking) security reviews: anti-CSRF token validation, SameSite cookie posture, origin checks, and frame-ancestors protections."
---

# CSRF & Clickjacking Security Assessment

Structured verification checklist for Cross-Site Request Forgery (CWE-352) and Clickjacking (CWE-1021) under an authorized engagement.

Attribution: methodology informed by `mukul975/Anthropic-Cybersecurity-Skills` (`performing-csrf-attack-simulation` and `performing-clickjacking-attack-test`, Apache-2.0), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Verify protections only against authorized test accounts and test-owned state within `TaskScope`.
- Distinguish cookie-authenticated endpoints (susceptible to CSRF) from pure `Authorization: Bearer` header endpoints (generally not browser-ambient unless cookies are also accepted).

## Verification Checklist

### 1. CSRF Token & Session Protection
- [ ] Identify all state-changing endpoints (profile update, password/email change, role change, billing, deletion, API key creation) that rely on cookies or ambient browser credentials.
- [ ] Verify whether an anti-CSRF token is required, cryptographically unpredictable, bound to the user session, and validated server-side.
- [ ] Check whether omitting the CSRF token, supplying an empty value, or reusing another test account's token is rejected.
- [ ] Check whether state-changing actions accept `GET` requests or alternative content types (`application/x-www-form-urlencoded`, `text/plain`) without preflight/token validation.

### 2. Cookie & Origin Controls
- [ ] Inspect session cookies for `SameSite=Lax` or `SameSite=Strict`.
- [ ] Verify whether the server checks `Origin` / `Referer` headers on state-changing requests as defense-in-depth.

### 3. Clickjacking / Frame Protection
- [ ] Check sensitive UI pages (login, consent, account settings, admin actions) for `Content-Security-Policy: frame-ancestors 'none'` (or an explicit allowlist) and `X-Frame-Options: DENY` / `SAMEORIGIN`.
- [ ] Confirm that framing restrictions are not bypassed on specific sub-routes or OAuth consent screens.

## Evidence & Remediation
- Record the state-changing endpoint, authentication mechanism (cookie vs. header), missing/bypassed token or framing header, and concrete user impact.
- Recommend synchronizer/double-submit CSRF tokens bound to sessions, `SameSite=Lax`/`Strict` cookies, strict `Content-Type` enforcement, and `CSP frame-ancestors`.
