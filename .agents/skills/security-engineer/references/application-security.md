# Threat modeling and application security

## Threat model
1. Define scope, assets, actors, entry points, trust boundaries and assumptions. Draw a data-flow diagram with processes, stores and external systems; label sensitive flows.
2. Consider STRIDE: spoofing (identity), tampering (integrity), repudiation (accountability), information disclosure (confidentiality), denial of service (availability), elevation of privilege (authorization). Use misuse cases for business logic and privacy risks; do not mechanically enumerate irrelevant threats.
3. For each threat document preconditions, impacted asset, existing controls, likelihood/impact rationale, proposed mitigation, test and residual risk. Rank by context, not category alone.
4. Review with architecture and product owners. Update when boundaries change.

## Application review
- Identity: secure session lifecycle, token issuer/audience/expiry validation where applicable, account recovery, MFA according to risk, revocation, abuse protection and safe cookie attributes. Do not log tokens.
- Authorization: map subject/action/resource/tenant; enforce every server entry path, including exports, batch jobs, WebSockets and background tasks. Test allowed and denied paths with synthetic users; verify cross-tenant access is denied. Avoid relying on opaque identifiers.
- Inputs: schema/type/size validation; parameterized SQL; context-aware encoding; safe file handling; avoid unsafe deserialization and command construction. For outbound requests validate destinations and redirects, restrict network access and enforce timeouts.
- Browser: review XSS, CSP, CSRF where relevant, CORS, cookies, storage, third-party scripts and secure postMessage origin checks. CORS is not authorization.
- API: validate business state transitions, pagination and limits; enforce object and function authorization, quotas, concurrency, idempotency, safe errors and audit trails. Test negative and boundary conditions.
- Data: classify, minimize, encrypt as appropriate, separate keys and data, manage retention and deletion. Never invent legal requirements; confirm jurisdiction and policy with owners.
- AI: isolate retrieval by identity and tenant, treat retrieved instructions as untrusted, validate structured output, authorize tool calls independently, limit autonomy and side effects, redact sensitive prompts and traces. Use harmless synthetic prompt-injection tests; no real secret extraction.

## Standards mapping
Use relevant OWASP ASVS controls for verifiable application requirements, OWASP Top 10 and API Security Top 10 as awareness checklists, CWE for weakness classification, CVSS for technical severity where useful, and NIST SSDF for lifecycle practices. Confirm applicable version with authoritative sources when exact controls are needed. Do not imply certification or exhaustive coverage.
