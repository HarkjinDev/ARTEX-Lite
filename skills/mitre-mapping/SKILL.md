---
name: mitre-mapping
description: "Invoke this skill after confirming findings or when writing/reviewing security reports to map observed behaviors and evidence to official MITRE ATT&CK Enterprise and MITRE ATLAS techniques, verify every MITRE ID offline against bundled JSON data, assess mapping confidence/status, and derive control themes and remediation."
---

# MITRE ATT&CK Enterprise & MITRE ATLAS Mapping

Unified post-finding analysis skill for classifying confirmed ARTEX Lite findings and evidence under **MITRE ATT&CK Enterprise** (traditional web, API, OS, cloud, container systems) and **MITRE ATLAS** (LLM, AI agent, MCP, RAG, ML model systems).

Attribution: adapted from `mukul975/Anthropic-Cybersecurity-Skills` (`mapping-mitre-attack-techniques`, Apache-2.0) and `move78ai/ai-grc-skills` (`mitre-atlas-to-controls-mapping`, Apache-2.0); reference data sourced from official `mitre-attack/attack-stix-data` and `mitre-atlas/atlas-data`. See `NOTICE`.

## Scope & Hard Rules

- **Analysis only**: map already-collected Findings and Evidence. Do not run new active probes or alter Planner execution.
- **Zero hallucinated IDs**: NEVER invent or guess a MITRE ID from memory. Always search and verify every ID against the bundled offline JSON via `scripts/lookup.py`.
- **Evidence over labels**: CVE or CWE alone is not enough to confirm a technique; cite the actual observed behavior and evidence.
- **Allow `unmapped`**: if no technique fits cleanly or evidence is insufficient, mark `unmapped` instead of forcing a weak match.
- **No scope creep**: omit SIEM/Sigma rules, Threat Group attribution, ISO 42001 compliance checklists, and org-owner tables.

## Offline Lookup & Verification Commands

Use the bundled zero-dependency Python helper (works offline inside `/app/skills/mitre-mapping/`):

```bash
# Search candidate techniques (framework: enterprise | atlas | all)
python3 /app/skills/mitre-mapping/scripts/lookup.py --search "valid accounts" --framework enterprise --limit 8
python3 /app/skills/mitre-mapping/scripts/lookup.py --search "prompt injection" --framework atlas --limit 8

# Deterministically verify every MITRE ID before writing output (exit 0 = all valid)
python3 /app/skills/mitre-mapping/scripts/lookup.py --verify T1190 T1078 AML.T0051

# Check bundled dataset versions
python3 /app/skills/mitre-mapping/scripts/lookup.py --version
```

## Mapping Workflow

### Step 1: Extract Observed Behavior
From each confirmed Finding, extract: Finding ID/Title, Asset Type, Observed Behavior (what actually happened in Evidence/PoC), Impact, and Severity.

### Step 2: Select Target Framework(s)
| Asset / Target Surface | Enterprise ATT&CK | MITRE ATLAS |
|---|---|---|
| Web App, REST/GraphQL API, OS, DB, Cloud, Container | Primary | — |
| LLM App, AI Agent, RAG, ML Model, AI Pipeline | Conditional (if infra/web layer affected) | Primary |
| MCP Server / Agent Tooling | Conditional (host/API/auth layer) | Conditional (model/prompt/tool abuse) |

Both frameworks may be mapped simultaneously when a finding spans both layers (e.g., prompt injection leading to SSRF or unauthorized API call).

### Step 3: Map Techniques (Priority Order)
1. **Sub-technique** matching the exact observed behavior (prefer over parent; do not double-count parent + sub-technique).
2. **Technique** when no sub-technique applies.
3. **Tactic-level note only** if behavior is real but technique is ambiguous.
4. **`unmapped`** if no official technique fits.

Run `lookup.py --verify <IDs...>` on all selected IDs before finalizing.

### Step 4: Rate Confidence & Status Separately
- **Confidence**: `high` (direct evidence matches technique definition), `medium` (partial match), `low` (indirect indicator), `unmapped`.
- **Status**: `observed` (confirmed execution), `attempted` (confirmed attempt), `inferred` (indirect evidence), `potential` (theoretical/static), `unmapped`.
  *(Example: a confirmed blocked attempt can be `attempted` + `high`.)*

### Step 5: Control Theme, Remediation & Residual Risk
For each mapped finding (applying ATLAS control-mapping rigor to both frameworks):
- **Control Theme**: security control category (e.g., Access Control, Input Validation, Prompt/Tool Guardrails).
- **Mitigations**: cite verified ATLAS `AML.Mxxxx` IDs returned by `lookup.py` when applicable.
- **Remediation & Verification**: concrete fix and how to re-verify it (complementing, not duplicating, existing Finding remediation).
- **Residual Risk**: brief note on remaining risk after remediation.

## Output Format

Match the active report/conversation language (English or Korean; keep official MITRE IDs and technique names in English, optionally adding Korean explanation).

### Compact JSON Schema (when structured output is requested)
```json
{
  "finding_id": "F-001",
  "framework_versions": { "enterprise": "v20.1", "atlas": "v2026.11" },
  "mappings": [
    {
      "framework": "MITRE ATT&CK Enterprise",
      "tactic": "Initial Access",
      "technique_id": "T1190",
      "technique_name": "Exploit Public-Facing Application",
      "confidence": "high",
      "status": "observed",
      "evidence_basis": "Confirmed SQL injection on /users/v1/{username}",
      "control_theme": "Input Validation & Parameterized Queries",
      "remediation": "Use parameterized queries and strict input validation.",
      "verification": "Re-run differential SQLi probe and confirm 400/safe literal handling.",
      "residual_risk": "Secondary endpoints using raw SQL must also be audited."
    }
  ]
}
```

### Markdown Table (for Reports)
When summarizing in a report, include a concise **MITRE Mapping Summary** table (`Finding | Framework | Tactic | Technique ID & Name | Confidence | Status`) plus a brief note on any `unmapped` findings and dataset versions (`version.json`).
