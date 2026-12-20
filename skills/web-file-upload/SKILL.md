---
name: web-file-upload
description: "Invoke this skill for authorized file upload security reviews: extension and MIME validation, magic-byte inspection, filename path sanitization, storage isolation, and safe content serving."
---

# File Upload Security Assessment

Structured, non-destructive verification checklist for unrestricted file upload (CWE-434) and path traversal in upload workflows under an authorized engagement.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-file-upload`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Test only within `TaskScope` using benign, small test files and authorized test accounts.
- Never upload webshells, malware, or oversized denial-of-service files; confirming that disallowed extensions, active content types, or path-traversal filenames are accepted/served unsafely is sufficient evidence.
- Clean up test uploads when delete functionality is available.

## Verification Checklist

### 1. File Type & Content Validation
- [ ] Verify whether the server enforces a strict extension **allowlist** (rather than a denylist) and rejects double extensions, trailing dots/spaces, or case variations.
- [ ] Check whether file content is validated by magic bytes / parser verification (e.g., image decoding/re-encoding) rather than trusting client-supplied `Content-Type` or filename extensions alone.
- [ ] Check whether active formats (`svg`, `html`, `xml`, `xhtml`) are rejected or sanitized/served safely to prevent stored XSS or XXE.

### 2. Filename & Storage Path Safety
- [ ] Verify that uploaded filenames are replaced with server-generated random identifiers (e.g., UUID) rather than preserving user-supplied paths.
- [ ] Check whether path separators or traversal sequences in filenames are strictly rejected.
- [ ] Confirm uploads are stored outside web-executable directories (prefer isolated object storage with non-executable permissions).

### 3. Serving & Size Controls
- [ ] Verify download/preview endpoints send `Content-Disposition: attachment` (or serve from a separate sandboxed origin) together with `X-Content-Type-Options: nosniff` and safe `Content-Type`.
- [ ] Check whether file size limits, decompression/archive bomb limits, and per-user quotas are enforced server-side.
- [ ] Confirm access controls prevent other users from reading private uploaded files via predictable URLs.

## Evidence & Remediation
- Document the upload endpoint, accepted disallowed file/header/filename condition, serving response headers, and concrete impact.
- Recommend strict extension allowlists, magic-byte/parser re-encoding, server-generated filenames, non-executable isolated storage, `Content-Disposition: attachment`, and `X-Content-Type-Options: nosniff`.
