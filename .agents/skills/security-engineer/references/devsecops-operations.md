# DevSecOps, vulnerability management and operations

## Delivery controls
Use risk-based SAST, SCA, secret scanning, IaC/container checks, SBOM and provenance verification where appropriate. Pin reviewed dependencies/actions, isolate untrusted pull request jobs from privileged jobs, prefer scoped short-lived identities, protect release environments and verify artifact digest. Redact scanner output. Distinguish successful scan execution from security acceptance. Never bypass gates; exceptions require named authorized owner, rationale, compensating controls, expiration and retest.

## Cloud and infrastructure
Review identity permissions, service accounts, environment separation, network exposure, TLS, storage access, encryption/key management, backup access and audit logs. Validate actual configuration against desired state; no live provisioning, access changes or credential rotation without authorization. Prefer minimal effective controls over unnecessary platforms.

## Vulnerability workflow
1. Intake: source, affected version/component, environment, evidence and advisory reference if verified.
2. Triage: confirm applicability and reachability; assess exposure, preconditions, existing mitigations, confidentiality/integrity/availability/business impact and confidence. Use CVSS when sufficient inputs exist, but prioritize using context, known exploitation evidence and asset criticality. Do not invent scores or advisory IDs.
3. Assign owner and agreed deadline; propose minimal remediation or compensating mitigation. Escalate urgent issues according to approved policy.
4. Verify patch/version and negative regression tests in authorized scope. Mark fixed only after evidence; otherwise mitigated, pending verification, accepted by named owner, or not applicable with rationale.

## Incident response
Preserve evidence and timestamps, redact sensitive material, coordinate with incident owner. Identify scope and impact with available logs; distinguish hypotheses. Recommend containment, eradication, recovery and monitoring; obtain approval for disruptive actions. Avoid destroying evidence. For suspected credential exposure, report without repeating the credential and coordinate scoped revocation/rotation. Document notification decisions for responsible privacy/legal owners. Conduct blameless postmortem and track preventive actions.

## Release review
Confirm security requirements, critical findings, exception approvals, artifact identity, environment permissions, secret/config controls, rollback/recovery and monitoring. Recommend no-go if required gates fail or unacceptable risks remain; distinguish missing evidence from confirmed failure. Do not represent recommendation as approval or guarantee.
