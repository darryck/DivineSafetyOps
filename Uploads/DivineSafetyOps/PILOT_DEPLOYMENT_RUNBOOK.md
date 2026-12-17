# Pilot Deployment Runbook

This runbook is for taking the frozen Safety Platform 1.0 baseline into a real manufacturer pilot. The v28 package is version 1.0.1 and contains deployment/evidence tooling; it does not replace the 1.0.0 acceptance baseline.

## 1. Production preparation

1. Create the real Cloudflare Worker/D1/R2 resources and production secrets using the existing production runbook.
2. Apply all migrations through `0028_pilot_deployment_pack.sql`.
3. Deploy the exact reviewed source tree.
4. Run `/api/ready` against the production deployment and record Phase 26 readiness evidence from **Security & retention**.
5. Record the real production hostname, provider deployment/version identifier, release manifest SHA-256, and deployment result in **Pilot deployment**.

Do not mark a deployment ACTIVE unless the hostname and provider deployment ID came from the real environment.

## 2. Real device and connectivity matrix

Use **Pilot deployment → Device / browser / connectivity matrix** for each supported combination. At minimum, test the combinations the manufacturer will actually use. Record:

- platform/OS;
- physical device model when applicable;
- browser and version;
- workflow exercised;
- network condition (`ONLINE`, `POOR`, or `OFFLINE_RECONNECT`);
- tester identity;
- PASS/WARN/FAIL and observations.

A single PASS does not establish complete browser/device coverage. After the agreed matrix is complete, record the corresponding Phase 26 `BROWSER_DEVICE` production-validation result with the matrix details.

## 3. Recovery evidence

Run a real production-path backup/restore exercise using `RECOVERY_RUNBOOK.md`. Record the recovery exercise, RTO/RPO observations, restored-data checks, and the external evidence reference. Only after a real restore verification should `RESTORE_DRILL` be recorded PASS.

## 4. Security, regulatory, and privacy/legal evidence

Use the evidence ledger to reference the actual deliverables from the responsible reviewers. Do not place secrets or sensitive credentials in evidence notes. Prefer report/ticket IDs and SHA-256 digests.

- independent security/penetration report → `SECURITY_REVIEW`;
- qualified EHS regulatory review → `REGULATORY_REVIEW`;
- privacy/legal review → `PRIVACY_LEGAL`.

AUTO acceptance gates remain controlled by production-validation evidence. HUMAN/EVIDENCE acceptance scenarios can be marked PASS from the Pilot deployment evidence form only when a tester/reviewer and substantive notes are supplied.

## 5. Plant workflow walkthroughs

Run the acceptance scenarios with actual employees, supervisors, EHS/admin users, and field devices. Capture evidence for QR reporting, offline synchronization, JSA/permit field use, training/compliance, reports/exports, and real notifications.

## 6. Export the evidence pack

Use **Export evidence JSON** in the Pilot deployment workspace. Store the exported file with the pilot's controlled acceptance records. It contains no configured provider secrets; it is a structured record of the evidence already entered into the tenant.

## 7. Final acceptance

Return to **1.0 acceptance**. Confirm every required scenario is PASS, required sign-offs exist, no blocking pilot defects or severe operational incidents remain, and the release-freeze record accurately reflects the tested build.
