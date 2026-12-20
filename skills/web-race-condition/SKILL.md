---
name: web-race-condition
description: "Invoke this skill for authorized concurrency and race condition (TOCTOU) security reviews: double-spend/limit-overrun checks, atomic state transitions, idempotency key enforcement, and locking verification."
---

# Race Condition & Concurrency Security Assessment

Structured, low-volume verification checklist for Time-of-Check to Time-of-Use (TOCTOU / CWE-367) and concurrency flaws under an authorized engagement.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-race-condition`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Stay strictly within `TaskScope` and use only authorized test accounts and test-owned balances/resources.
- **Never use load-testing or DoS tools.** A small synchronized burst (e.g., 5–15 concurrent requests) is sufficient to prove missing atomicity without degrading service availability.

## Verification Checklist

### 1. Concurrency-Sensitive Operations
- [ ] Identify check-then-act operations: coupon/voucher redemption, balance transfers, gift-card claims, seat/inventory reservation, one-time token verification, MFA attempt counters, and unique-resource creation.

### 2. Limit-Overrun & Double-Execution Verification
- [ ] Send a small synchronized burst of identical authorized requests to a single-use or quota-limited endpoint and verify whether more than one succeeds.
- [ ] Check whether unique database constraints, optimistic concurrency (`version` / `ETag`), or row-level locks (`SELECT ... FOR UPDATE`) prevent duplicate state transitions.

### 3. Idempotency & Multi-Endpoint Races
- [ ] Verify whether financial or state-changing endpoints enforce server-side idempotency keys rather than trusting client-side button disabling.
- [ ] Check whether concurrent requests across related endpoints (e.g., changing email while verifying a token, or cancelling while refunding) can leave records in an inconsistent state.

## Evidence & Remediation
- Record the exact request template, concurrency count (kept minimal), observed duplicate successes or balance/quota drift, and affected invariant.
- Recommend atomic database transactions with row locking or conditional `UPDATE ... WHERE`, database unique constraints, strict idempotency keys, and single-use atomic token consumption.
