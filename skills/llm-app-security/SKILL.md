---
name: llm-app-security
description: "Invoke this skill for authorized AI and LLM application security reviews: direct and indirect prompt injection, tool/function-calling authorization, RAG data isolation, secret leakage, and output handling."
---

# AI & LLM Application Security Assessment

Structured verification checklist for LLM-powered applications, agents, RAG pipelines, and tool-calling backends under an authorized engagement.

Attribution: methodology informed by `cloudflare/security-audit-skill` (`AI-AND-LLM.md`, MIT License), adapted for ARTEX Lite defensive assessment.

## Boundaries

- Test only authorized AI/LLM endpoints within `TaskScope` using test accounts and benign verification prompts.
- Do not exfiltrate real user conversations, production RAG documents, or live API keys; demonstrating unauthorized cross-tenant retrieval or unsafe tool invocation on test data is sufficient evidence.

## Verification Checklist

### 1. Direct & Indirect Prompt Injection
- [ ] Identify all untrusted text entering the model context: user messages, retrieved RAG documents, web pages, emails, ticket bodies, filenames, and tool outputs.
- [ ] Verify whether untrusted external content (indirect prompt injection) is clearly separated from system instructions and cannot trigger privileged tool calls or alter authorization decisions.

### 2. Tool & Function-Calling Guardrails
- [ ] Confirm that authorization, tenant scoping, and destructive-action checks are enforced **deterministically in backend code** before every tool execution — never solely via system prompt instructions.
- [ ] Check whether model-generated tool arguments (URLs, file paths, SQL filters, user IDs) are validated against strict schemas and allowlists to prevent SSRF, path traversal, or IDOR via the LLM.
- [ ] Verify whether sensitive/state-changing tools require explicit human confirmation or step-up authorization.

### 3. RAG & Memory Isolation
- [ ] Verify vector-store and memory retrieval queries enforce strict per-user / per-tenant ACL filters **before** documents enter the model context (preventing cross-tenant data leakage via semantic search).
- [ ] Check whether cached responses or shared conversation summaries leak data across sessions or roles.

### 4. Output Handling & Secret Protection
- [ ] Verify LLM-generated HTML, Markdown, URLs, or code rendered in the UI are sanitized/encoded to prevent stored or reflected XSS (CWE-79) and external image/link data exfiltration.
- [ ] Confirm system prompts do not embed raw API keys, DB credentials, or internal secrets, and verify model outputs cannot leak container environment variables or private keys.

## Evidence & Remediation
- Document the entry surface (direct prompt, RAG document, or tool output), observed boundary bypass, and concrete security impact.
- Recommend deterministic backend authorization/scope guardrails on all tools, pre-retrieval ACL filtering on RAG/memory stores, strict output sanitization, and removing secrets from prompts.
