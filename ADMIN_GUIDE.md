# Safety Platform 1.0 — Administrator Guide

## Purpose

This guide covers the minimum operational path for an organization owner, administrator, EHS administrator, or safety manager to configure and operate Safety Platform 1.0. It is not legal advice and does not replace qualified EHS, privacy, security, or regulatory review.

## Initial organization setup

1. Create the organization owner account and configure facilities.
2. Invite users and assign the least-privileged role appropriate to their job.
3. Configure facility compliance profiles, including NAICS, employee count, and applicable operational attributes.
4. Review the regulatory library and applicability decisions; do not treat automated applicability signals as legal determinations.
5. Configure training, controlled documents, inspection templates, emergency plans, chemicals/SDS, JSA templates, permits, and environmental/DOT obligations as applicable.
6. Configure MFA/security policy, retention, enterprise integrations, notification provider, and production secrets.
7. Complete the Production Operations & Security Validation controls before external pilot use.

## Daily administration

Use the Dashboard and workspaces to review safety reports, corrective actions, compliance items, training assignments, inspections, incidents, permits, environmental obligations, and overdue tasks. Verify closed-loop work rather than merely changing status values.

Evidence uploaded to the platform should be job-relevant and appropriate for the organization's data-retention policy. Restricted occupational-health/medical records should remain in authorized restricted systems/workflows.

## Notifications and automation

The Notifications & automation workspace shows queued, delivered, failed, and dead-letter notification history plus scheduled automation runs. Production email/SMS/push behavior depends on the deployed provider configuration. Failed items should be investigated rather than repeatedly retried without understanding the cause.

## Offline field use

Install the PWA on supported devices where appropriate. Existing corrective actions, inspections, JSA/permit field work, and supported evidence uploads can queue offline. Reconnect synchronization uses idempotency receipts and revision conflict protection; conflicts require human review rather than silent overwrite.

## Security and production operations

Use Security & retention to record production readiness, security validation evidence, incidents, recovery exercises, retention policy, legal holds, and backup/restore manifests. Never mark an external validation PASS unless the evidence actually exists.

## Pilot and 1.0 acceptance

1. Create the manufacturer pilot in **Pilot readiness**.
2. Initialize the live pilot profile in **Pilot operations** and complete the go-live checklist.
3. Capture manufacturer feedback and convert material defects into controlled triage/tasks.
4. Open **1.0 acceptance** and initialize the acceptance run.
5. Complete all HUMAN/EVIDENCE scenarios with a real tester name and evidence notes.
6. Record production validation evidence in Security & retention for AUTO scenarios.
7. Resolve HIGH/CRITICAL pilot triage and SEV1/SEV2 operational incidents.
8. Record manufacturer EHS and platform-owner sign-offs.
9. Export the acceptance CSV for the release record.
10. Freeze Safety Platform 1.0 only after the acceptance run reaches ACCEPTED.

## Regulatory content

The regulatory library provides sourced, versioned references and applicability-review support. It is not an automatic legal conclusion engine. State Plan overlays, facility facts, exemptions, interpretations, and later rule changes require qualified review.
