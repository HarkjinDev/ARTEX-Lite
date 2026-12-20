---
name: web-business-logic
description: "Invoke this skill for authorized business logic security reviews: multi-step workflow integrity, state-machine bypass, price/quantity/limit tampering, mass assignment, and quota abuse."
---

# Business Logic Security Assessment

Structured verification checklist for application business logic flaws (CWE-840) under an authorized engagement. Focus on validating server-side invariants, workflow state transitions, and economic/quota boundaries.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-business-logic`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Test only with authorized test accounts, sandbox payment/billing environments, and test-owned resources within `TaskScope`.
- Never trigger real financial charges, real third-party notifications, or irreversible production state changes.

## Verification Checklist

### 1. Workflow & State-Machine Integrity
- [ ] Map multi-step workflows (registration, onboarding, approval, checkout, password reset, MFA enrollment).
- [ ] Verify whether calling a later step directly (skipping intermediate validation steps) is rejected server-side.
- [ ] Check whether invalid state transitions (e.g., re-submitting a completed/cancelled order, modifying an approved record) are blocked.

### 2. Numeric, Price & Quantity Invariants
- [ ] Check whether client-supplied prices, discounts, totals, roles, or currency fields are ignored in favor of authoritative server-side calculations.
- [ ] Test boundary values on numeric inputs: zero, negative numbers, decimals/rounding precision, and extreme values (`MAX_INT`) for quantities, credits, or transfers.

### 3. Mass Assignment & Hidden Fields
- [ ] Compare API response objects against write (`POST`/`PUT`/`PATCH`) request schemas to see if privileged or read-only attributes (`role`, `is_admin`, `verified`, `plan`, `balance`, `owner_id`) can be modified by supplying extra fields.

### 4. Quotas, Coupons & Rate-Limit Boundaries
- [ ] Verify single-use codes, coupons, invitations, or free-tier limits cannot be replayed or bypassed via alternate endpoints, case changes, or account-attribute tweaks.
- [ ] Check whether rate limits are enforced per-account/per-resource rather than solely on spoofable client headers (`X-Forwarded-For`).

## Evidence & Remediation
- Document the expected business rule, exact sequence of authorized requests, observed invariant violation, and concrete business impact.
- Recommend server-side state machines, authoritative server-side calculations, strict DTO allowlists (preventing mass assignment), and atomic quota enforcement.
