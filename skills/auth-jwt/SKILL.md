---
name: auth-jwt
description: "Invoke this skill for authorized JWT authentication and session security reviews: algorithm validation, key management, claim verification, token lifecycle, and revocation boundary checks."
---

# JWT Security Assessment

Structured verification checklist for JSON Web Token (JWT) authentication and authorization controls under an authorized engagement. Focus on confirming real trust-boundary defects with minimal, non-destructive evidence.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-jwt`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Test only with accounts and tokens provisioned for the authorized engagement within `TaskScope`.
- Do not attempt high-volume credential stuffing or service-degrading brute force.
- Confirm every finding with a clear before/after authorization comparison (expected rejection vs. actual acceptance).

## Verification Checklist

### 1. Token Structure & Algorithm Enforcement
- [ ] Verify whether the server strictly enforces an allowlist of expected signing algorithms (e.g., rejecting unsigned tokens or unexpected symmetric/asymmetric switches).
- [ ] Check whether asymmetric verification keys are kept separate from symmetric HMAC validation paths to prevent algorithm confusion.
- [ ] Confirm that tokens with modified headers or stripped signatures are rejected with `401 Unauthorized`.

### 2. Header & Key Selection (`kid`, `jku`, `x5u`)
- [ ] Inspect whether `kid` is validated against a strict server-side key identifier allowlist rather than used directly in file paths or database queries.
- [ ] Check whether untrusted external key URLs (`jku`, `x5u`) or embedded keys (`jwk`) are ignored by the verifier.

### 3. Claim Validation & Trust Boundaries
- [ ] Verify strict enforcement of `exp` (expiration), `nbf` (not before), `iss` (issuer), and `aud` (audience).
- [ ] Check whether privilege or identity claims (`sub`, `role`, `scope`, `tenant_id`) are verified server-side and cannot be altered without invalidating the signature.
- [ ] Confirm that sensitive secrets or unnecessary PII are not stored in unencrypted JWT payloads.

### 4. Token Lifecycle & Revocation
- [ ] Verify whether logout, password change, or role downgrade invalidates previously issued access and refresh tokens.
- [ ] Check refresh token rotation and reuse detection.
- [ ] Verify cookie storage attributes (`HttpOnly`, `Secure`, `SameSite`) if tokens are transported in cookies.

## Evidence & Remediation
- Record the exact endpoint, token header/claims (redacting full secret values), expected vs. observed HTTP status, and affected authorization boundary.
- Recommend strict algorithm pinning, short access-token TTLs, server-side revocation on credential/role changes, and validated key lookup tables.
