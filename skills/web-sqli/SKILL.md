---
name: web-sqli
description: "Invoke this skill for authorized SQL injection security reviews: identifying unparameterized queries across path, query, body, and header inputs, confirming input-handling flaws safely, and verifying parameterized remediation."
---

# SQL Injection Security Assessment

Structured, non-destructive verification checklist for SQL injection (CWE-89) under an authorized engagement. Focus on confirming query-construction flaws with minimal benign probes without altering or exfiltrating production data.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-sqli`, MIT License) and `mukul975/Anthropic-Cybersecurity-Skills` (`exploiting-sql-injection-with-sqlmap`, Apache-2.0), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Stay strictly within `TaskScope`. Never issue destructive SQL statements (`DROP`, `DELETE`, `TRUNCATE`, `UPDATE` on real records) or bulk data dumps.
- Prefer minimal, read-only behavioral or error-differential checks to prove query injection; confirm only the minimum evidence needed (e.g., differential response or benign metadata check on a test record).
- Use automated verification tools only with strict rate limits and read-only options when authorized.

## Verification Checklist

### 1. Input Surface Identification
- [ ] Map all user-controlled parameters reaching database queries: URL path segments, query parameters, JSON/form body fields, `ORDER BY`/`LIMIT` sorting parameters, cookies, and custom HTTP headers.
- [ ] Note secondary/stored inputs that are persisted first and later interpolated into reporting, search, or admin queries (second-order SQLi).

### 2. Query Parameterization Verification
- [ ] Check whether special syntax characters (quotes, comment markers, type mismatches) trigger unhandled database error messages or stack traces (CWE-209 + CWE-89 indicator).
- [ ] Verify whether boolean/conditional input variations produce consistent, differential application responses indicating dynamic SQL string concatenation rather than bound parameters.
- [ ] Check sorting, filtering, and dynamic column/table name parameters where ORM parameterization does not apply automatically.

### 3. Safe Confirmation & Scope Control
- [ ] Distinguish genuine SQL parsing changes from generic input validation errors (`400`/`422`) or WAF blocks (`403`).
- [ ] Verify whether the affected endpoint is reachable unauthenticated or by a low-privilege role, and document the exact database engine/context if safely observed.

## Evidence & Remediation
- Record the exact endpoint, parameter name, baseline request/response, and differential request/response confirming query-structure influence.
- Recommend parameterized queries / prepared statements for all data values, strict allowlists for dynamic identifiers (`ORDER BY`, column/table names), least-privilege DB accounts, and disabling raw DB error exposure.
