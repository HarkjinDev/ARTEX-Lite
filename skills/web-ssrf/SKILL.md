---
name: web-ssrf
description: "Invoke this skill for authorized Server-Side Request Forgery (SSRF) security reviews: auditing URL-fetching features, webhook callbacks, redirect handling, DNS resolution checks, and egress restrictions."
---

# SSRF Security Assessment

Structured verification checklist for Server-Side Request Forgery (CWE-918) under an authorized engagement. Focus on verifying outbound request validation, protocol restrictions, and egress isolation within authorized scope.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-ssrf`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Stay strictly within `TaskScope` and `liteguard` allowlists. Do not probe unauthorized internal networks, cloud metadata endpoints, or third-party hosts outside engagement authorization.
- Never exfiltrate cloud credentials or internal secrets; confirming unauthorized outbound reachability or insufficient URL validation is sufficient evidence.

## Verification Checklist

### 1. Outbound Request Surface Inventory
- [ ] Identify all features that cause the server to fetch URLs or connect to hosts: webhooks, URL previews, image/file importers, PDF/HTML renderers, RSS/feed fetchers, SSO/JWKS fetchers, and proxy endpoints.

### 2. Scheme & Destination Validation
- [ ] Verify whether non-HTTP schemes (`file://`, `gopher://`, `dict://`, `ftp://`) are strictly rejected.
- [ ] Check whether private, loopback, link-local, and IPv6-mapped IPv4 ranges are blocked after DNS resolution, not only by string/regex checks on the raw URL.
- [ ] Check whether alternative IP encodings or userinfo/authority parsing discrepancies bypass host allowlists.

### 3. Redirect & DNS Rebinding Controls
- [ ] Verify whether HTTP redirects (`301`/`302`/`307`/`308`) are either disabled or re-validated against the destination allowlist on every hop.
- [ ] Check whether the HTTP client pins the validated resolved IP address to prevent DNS rebinding between check time and connect time.

### 4. Response & Blind-SSRF Exposure
- [ ] Assess whether full response bodies, status codes, or timing differences are returned to the caller.
- [ ] Confirm egress network policies (firewall / egress proxy) restrict the application server from reaching sensitive internal services.

## Evidence & Remediation
- Document the vulnerable parameter, validation gap (scheme, redirect, or IP check), and observed server-side fetch behavior within authorized scope.
- Recommend strict host/scheme allowlists, post-resolution IP validation blocking private/loopback/link-local ranges, redirect re-validation, IP pinning, and network-level egress filtering.
