---
name: web-cors-headers
description: "Invoke this skill for authorized CORS configuration and HTTP security headers reviews: origin reflection, credentialed cross-origin exposure, CSP, HSTS, framing protection, and cookie security flags."
---

# CORS & HTTP Security Headers Assessment

Structured verification checklist for Cross-Origin Resource Sharing (CORS) misconfigurations and browser security response headers under an authorized engagement.

Attribution: methodology informed by `mukul975/Anthropic-Cybersecurity-Skills` (`testing-cors-misconfiguration` and `performing-security-headers-audit`, Apache-2.0), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Test only endpoints within `TaskScope`.
- Do not report missing generic headers as high severity without explaining concrete application context and realistic impact.

## Verification Checklist

### 1. CORS Policy Verification
- [ ] Send authorized requests with distinct `Origin` headers (arbitrary origin, `null`, subdomain/prefix/suffix lookalikes) to authenticated API endpoints.
- [ ] Check whether `Access-Control-Allow-Origin` blindly reflects untrusted origins or permits `null` alongside `Access-Control-Allow-Credentials: true`.
- [ ] Verify preflight (`OPTIONS`) handling for `Access-Control-Allow-Methods` and `Access-Control-Allow-Headers` on state-changing endpoints.
- [ ] Confirm `Vary: Origin` is present when CORS responses vary by origin to prevent cache-based cross-origin leaks.

### 2. Core Browser Security Headers
- [ ] `Content-Security-Policy` (CSP): check presence and whether overly permissive directives (`unsafe-inline`, `unsafe-eval`, wildcard script sources) weaken XSS defense-in-depth.
- [ ] `Strict-Transport-Security` (HSTS): verify presence and `max-age` on HTTPS deployments.
- [ ] `X-Content-Type-Options: nosniff`: verify MIME-sniffing protection on user-supplied or API responses.
- [ ] `Referrer-Policy`: check whether sensitive URL tokens or paths could leak via `Referer`.
- [ ] `Cache-Control`: verify authenticated or sensitive API responses set `no-store` where appropriate.

### 3. Cookie Security Attributes
- [ ] Inspect `Set-Cookie` headers on session/auth cookies for `HttpOnly`, `Secure`, `SameSite` (`Lax`/`Strict`), and narrow `Domain`/`Path` scope.

## Evidence & Remediation
- Provide the exact request `Origin`/endpoint and full response headers showing the misconfiguration, along with concrete exploitability context (e.g., whether session cookies or bearer tokens are used).
- Recommend exact-match origin allowlists, disabling `null` origin trust, tightening CSP/HSTS/cookie flags, and setting `Vary: Origin`.
