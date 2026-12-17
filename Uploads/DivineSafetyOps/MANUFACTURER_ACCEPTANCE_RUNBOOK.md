# Safety Platform 1.0 — Manufacturer Acceptance Runbook

## Goal

Produce defensible evidence that the deployed tenant works for the real manufacturer, on the real supported devices and roles, before the 1.0 release is frozen for that tenant.

## Prerequisites

- Production tenant and final URL are deployed.
- Required secrets/providers are configured.
- Pilot operations are initialized.
- Representative employee, supervisor, EHS/admin, and IT/security participants are available.
- The organization has approved test data or real operational data appropriate for the pilot.
- Backup/restore and security runbooks are available.

## Acceptance sequence

1. Record current production readiness in Security & retention.
2. Run and record dependency/security checks and tenant-isolation evidence.
3. Execute a real production backup/restore drill and record PASS evidence only after restoration is verified.
4. Execute supported browser and physical-device tests from `DEVICE_BROWSER_MATRIX.md`.
5. Complete manual accessibility review on the supported user surfaces.
6. Complete independent penetration/security testing and record the resulting evidence status.
7. Have a real employee complete sign-in, assigned work, controlled-document/training actions, and logout.
8. Have a supervisor exercise triage/assignment workflow and verify role boundaries.
9. Have EHS/admin users exercise reporting, corrective action, compliance, training, inspections, and configuration workflows.
10. Scan the organization QR/public reporting route from a real phone and verify the submitted report reaches authorized EHS staff.
11. Disable connectivity during a supported field workflow, complete work/evidence, reconnect, and verify one correct synchronized record with no duplication.
12. Validate JSA/permit, training/compliance, reporting/export, and real notification-delivery workflows.
13. Have a qualified EHS/compliance reviewer review the production regulatory scope and applicability decisions.
14. Complete the organization's privacy/legal review for the deployed data and contracts.
15. Resolve all blocking acceptance failures, HIGH/CRITICAL pilot triage, and SEV1/SEV2 operational incidents.
16. Record manufacturer EHS and platform-owner sign-offs.
17. Export the manufacturer acceptance CSV and retain it with the release evidence.
18. Run the final regression suite, generate/check the release manifest, and record the 1.0 release freeze.

## Evidence standard

A useful evidence note identifies the tester, device/browser where relevant, date/time, workflow performed, relevant record IDs, expected result, actual result, and any defect or follow-up. A checkbox without supporting evidence is not sufficient for a production acceptance record.

## Failure handling

A failed or blocked required scenario keeps the acceptance run blocked. Create/triage a defect or operational action, fix it, rerun the scenario, and preserve the new evidence. Do not rewrite history to hide the original failure.

## Release decision

The software allows the 1.0 freeze only when every required scenario is PASS, required sign-offs are present, and no high-severity blocking work remains. That technical gate does not replace the manufacturer's own authorization process.
