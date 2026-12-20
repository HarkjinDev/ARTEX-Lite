---
name: web-nosqli
description: "Invoke this skill for authorized NoSQL injection security reviews: operator injection in JSON/query inputs, authentication bypass checks, server-side JavaScript evaluation safety, and schema validation."
---

# NoSQL Injection Security Assessment

Structured, non-destructive verification checklist for NoSQL injection (CWE-943, e.g., MongoDB, CouchDB, Redis-backed queries) under an authorized engagement.

Attribution: methodology informed by `mukul975/Anthropic-Cybersecurity-Skills` (`exploiting-nosql-injection-vulnerabilities`, Apache-2.0), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Stay strictly within `TaskScope` and test only with authorized test accounts.
- Never issue destructive database operations or bulk data extraction; proving unintended operator evaluation or authentication/filter bypass on a test record is sufficient evidence.

## Verification Checklist

### 1. Query Operator Injection Surface
- [ ] Identify endpoints accepting JSON bodies or extended URL-encoded query objects (`field[op]=val`) that feed directly into document-store queries (login, search, filters, password reset, object lookup).
- [ ] Verify whether query operators (such as `$ne`, `$gt`, `$regex`, `$in`, `$exists`) are rejected or stripped when scalar string/number values are expected.

### 2. Type Confusion & Authentication Boundary Checks
- [ ] Test whether supplying a JSON object or array where a string is expected alters query semantics (e.g., matching unintended records or bypassing password/token equality checks on a test account).
- [ ] Verify strict server-side type and schema validation (e.g., Zod, Joi, JSON Schema, typed Go/Java/TypeScript DTOs) before passing input to database drivers.

### 3. Server-Side Expression & Projection Controls
- [ ] Check whether server-side JavaScript evaluation operators (`$where`, `mapReduce`, `$function`) are disabled in database configuration and never accept user input.
- [ ] Confirm user-controlled projection or sort fields cannot expose hidden/internal document attributes (password hashes, reset tokens, internal flags).

## Evidence & Remediation
- Document the endpoint, baseline scalar request vs. operator/object request, and differential response proving unintended query operator interpretation.
- Recommend strict schema/type validation rejecting non-scalar types for scalar fields, stripping leading `$` keys, disabling server-side JS execution in the DB, and explicit field projections.
