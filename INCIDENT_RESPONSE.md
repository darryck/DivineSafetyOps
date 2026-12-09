# Incident Response Procedure — Safety Platform 1.0

## Severity

- **SEV1** — confirmed broad confidentiality/integrity breach, destructive data loss, or prolonged complete outage.
- **SEV2** — significant security incident or major degraded service with meaningful customer impact.
- **SEV3** — contained incident with limited impact.
- **SEV4** — low-impact operational defect/event requiring tracking.

## Workflow

1. **Detect and record** — create an operational incident with time, severity, known impact, and owner.
2. **Contain** — revoke exposed credentials/sessions, pause an affected integration, or isolate a failing path without destroying evidence.
3. **Preserve evidence** — retain Cloudflare request/error logs, request IDs, security events, relevant audit records, and deployment identifiers. Apply a legal hold when applicable.
4. **Eradicate** — correct the root cause, rotate affected secrets, patch dependencies/configuration, and verify tenant boundaries.
5. **Recover** — restore services/data using the recovery runbook and validate `/api/ready`, key user workflows, automation, and integrations.
6. **Communicate** — use the organization's approved customer/legal/regulatory notification process. The software does not determine breach-notification obligations.
7. **Postmortem** — document root cause, timeline, impact, corrective actions, tests added, and prevention owner before marking postmortem complete.

Never store passwords, API tokens, full authentication headers, or unnecessary personal data in incident notes/evidence.
