---
name: web-xss
description: "Invoke this skill for authorized Cross-Site Scripting (XSS) output-encoding and DOM safety reviews: reflected, stored, and DOM-based context encoding, HTML sanitization, and CSP effectiveness."
---

# XSS & Output Encoding Security Assessment

Structured verification checklist for Cross-Site Scripting (CWE-79) and client-side output encoding controls under an authorized engagement.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-xss`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Test only within `TaskScope` using authorized test accounts and benign verification markers.
- Avoid leaving persistent test markup in shared views; clean up any test records created during verification.

## Verification Checklist

### 1. Reflection & Storage Points
- [ ] Identify where user-supplied input (query parameters, form fields, profile names, comments, filenames, error messages, HTTP headers) is rendered in HTML, JavaScript, or rich-text responses.
- [ ] Determine the exact output context: HTML body, HTML attribute (quoted/unquoted), JavaScript string literal, URL attribute (`href`/`src`), or CSS context.

### 2. Context-Aware Encoding & Sanitization
- [ ] Verify whether HTML special characters (`<`, `>`, `"`, `'`, `&`) are properly encoded for the specific rendering context.
- [ ] Check rich-text / Markdown / SVG upload features to confirm an allowlist HTML sanitizer is enforced server-side and/or with a maintained client-side sanitizer, blocking scriptable tags, event handlers, and `javascript:` URIs.
- [ ] Check JSON API responses for `Content-Type: application/json` and `X-Content-Type-Options: nosniff` so browsers do not sniff HTML.

### 3. DOM-Based Rendering Review
- [ ] Inspect client-side code for untrusted input (`location.search`, `location.hash`, `postMessage`, API data) flowing into unsafe DOM sinks (`innerHTML`, `outerHTML`, `document.write`, `dangerouslySetInnerHTML`, dynamic `href`).
- [ ] Verify `postMessage` listeners strictly validate `event.origin` before updating the DOM.

### 4. Defense-in-Depth Posture
- [ ] Assess whether `Content-Security-Policy` restricts inline scripts and untrusted script origins, and whether session cookies set `HttpOnly`.

## Evidence & Remediation
- Document the exact input parameter, output context, observed unencoded rendering behavior, and whether the issue is reflected, stored, or DOM-based.
- Recommend context-aware auto-escaping templates, strict URL scheme allowlists (`https:`/`http:`/`mailto:`), safe DOM APIs (`textContent`), allowlist HTML sanitization, and nonce-based CSP.
