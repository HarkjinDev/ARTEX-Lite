---
name: api-graphql
description: "Invoke this skill for authorized GraphQL API security reviews: introspection posture, field/resolver authorization, batching and alias limits, query depth/complexity controls, and input validation."
---

# GraphQL API Security Assessment

Structured verification checklist for GraphQL endpoints under an authorized engagement. Focus on schema exposure, per-resolver authorization, query cost controls, and mutation safety.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-graphql`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Stay strictly within `TaskScope` and use authorized test accounts.
- Never send deeply nested or huge batched queries designed to cause denial of service; test depth/complexity limits gently (e.g., small increments) to confirm whether server-side caps are enforced.

## Verification Checklist

### 1. Schema Discovery & Exposure
- [ ] Check whether GraphQL introspection (`__schema`, `__type`) or interactive consoles (GraphiQL, Apollo Sandbox) are exposed in production environments.
- [ ] Check whether field-suggestion error messages leak hidden schema field names when introspection is disabled.

### 2. Per-Resolver Authorization (BOLA / BFLA)
- [ ] Test every query, nested relationship field, and mutation across unauthenticated, standard user, and second test-account sessions.
- [ ] Verify authorization is enforced on nested object resolvers (not only top-level root queries) so sensitive child fields cannot be reached via alternate graph paths.
- [ ] Check whether mutations accept `GET` requests or lack CSRF protection when cookies are used.

### 3. Query Cost, Depth & Batching Controls
- [ ] Verify whether query depth limits, complexity/cost scoring, and alias/batching limits are enforced to prevent resource exhaustion or rate-limit bypass via aliased/batched operations.

### 4. Input & Error Handling
- [ ] Verify GraphQL arguments and custom scalars are validated and parameterized identically to REST inputs (SQLi/NoSQLi/SSRF/IDOR checks).
- [ ] Confirm production error responses do not expose stack traces or internal resolver/database details.

## Evidence & Remediation
- Document the endpoint, GraphQL operation, authorization context, and observed response proving the gap.
- Recommend disabling production introspection/field suggestions, enforcing authorization in business/resolver layers, configuring depth/complexity/batching caps, and returning sanitized errors.
