---
name: web-idor
description: "Invoke this skill for authorized object-level and function-level access control reviews (IDOR, BOLA, BFLA): cross-user resource isolation, predictable identifiers, and tenant boundary verification."
---

# IDOR / BOLA & Access Control Assessment

Structured verification checklist for Broken Object Level Authorization (BOLA / IDOR) and Broken Function Level Authorization (BFLA) under an authorized engagement.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-idor`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Prove every access-control boundary using two authorized test accounts (e.g., Account A and Account B) or distinct test roles; never access real user data.
- Avoid destructive modifications on shared or production records; test write/delete boundaries only on test-owned objects.

## Verification Checklist

### 1. Object Identifier Inventory
- [ ] Enumerate all object identifiers across URL paths, query parameters, JSON/form bodies, headers, and nested fields (`id`, `user_id`, `account_id`, `tenant_id`, `file_id`, `order_id`).
- [ ] Identify whether identifiers are sequential integers, predictable slugs, or UUIDs exposed in other responses.

### 2. Horizontal Isolation (BOLA / IDOR)
- [ ] Replay Account A's read (`GET`) requests using Account B's session token against Account A's resource IDs.
- [ ] Verify write (`POST`, `PUT`, `PATCH`, `DELETE`) endpoints enforce object ownership server-side, not only on `GET` endpoints.
- [ ] Check indirect references: export jobs, file downloads, webhooks, batch endpoints, and GraphQL/RPC resolvers.

### 3. Vertical Isolation (BFLA)
- [ ] Replay privileged or administrative endpoints using a standard authenticated user session and an unauthenticated session.
- [ ] Verify whether HTTP method variations (`GET` vs `POST`/`PUT`/`PATCH`) or API version prefixes (`/v1/` vs `/v2/`) bypass role checks.

### 4. Parameter & Context Manipulation
- [ ] Check whether supplying an explicit `user_id`, `owner_id`, or `tenant_id` in request bodies overrides the authenticated session identity.
- [ ] Verify that multi-tenant queries consistently scope database lookups by both object ID and authenticated tenant/owner ID.

## Evidence & Remediation
- Provide side-by-side request/response evidence showing Account A's authorized access and Account B's unauthorized access to the same test object.
- Recommend centralized server-side ownership/role checks tied to the authenticated session context on every read, write, and batch operation.
