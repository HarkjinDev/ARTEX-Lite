---
name: web-ssti
description: "Invoke this skill for authorized Server-Side Template Injection (SSTI) security reviews: identifying user-controlled template rendering, sandbox boundary verification, and safe template parameterization."
---

# Server-Side Template Injection (SSTI) Assessment

Structured, non-destructive verification checklist for Server-Side Template Injection (CWE-1336) under an authorized engagement. Focus on confirming whether untrusted input is compiled as template syntax rather than passed as data.

Attribution: methodology informed by `SnailSploit/Claude-Red` (`offensive-ssti`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Stay strictly within `TaskScope`. Never run destructive OS commands or read sensitive host/container files to prove template evaluation.
- Confirming harmless arithmetic evaluation (e.g., verifying whether template expression syntax is evaluated server-side instead of echoed literally) is sufficient proof of an SSTI flaw.

## Verification Checklist

### 1. Dynamic Rendering Surface Inventory
- [ ] Identify features that render user-supplied text through server-side templates: custom email/notification templates, PDF/invoice generators, error pages, CMS/wiki pages, marketing/report builders, and localized messages.
- [ ] Identify the template engine in use (e.g., Jinja2, Twig, Freemarker, Velocity, Thymeleaf, ERB, Go `text/template` vs `html/template`, Handlebars, EJS).

### 2. Data vs. Template Separation Check
- [ ] Verify whether user input is passed strictly as template context variables rather than concatenated into template strings before compilation.
- [ ] Test with benign, non-destructive syntax probes to observe whether template delimiters are evaluated by the engine or safely treated as literal text.

### 3. Sandbox & Context Isolation Review
- [ ] Where user-authored templates are an intentional product feature, verify whether a logic-less template engine or strict sandbox is enforced, blocking access to internal globals, reflection/class loaders, filesystem, and environment variables.

## Evidence & Remediation
- Record the endpoint, parameter, template engine context, benign input vs. rendered output proving server-side expression evaluation, and privilege level required.
- Recommend passing untrusted input exclusively as template data parameters, adopting logic-less templates for user-customizable content, and enforcing strict sandboxing with minimal exposed helpers.
