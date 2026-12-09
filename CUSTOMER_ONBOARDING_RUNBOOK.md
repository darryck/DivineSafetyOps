# Customer Onboarding Runbook — Safety Platform 1.0.2

This runbook starts after the manufacturer pilot/acceptance baseline exists. v29 does not replace the Safety Platform 1.0.0 acceptance release; it adds a repeatable production customer-launch process around that baseline.

## Launch sequence

1. Apply migrations through `0029_customer_onboarding.sql`.
2. Confirm the manufacturer pilot and 1.0 acceptance records belong to the intended tenant.
3. Open **Customer onboarding** and initialize a launch run with a named launch owner.
4. Clear AUTO gates by supplying their real underlying evidence: accepted/frozen 1.0 baseline, active production deployment with manifest hash, production readiness, restore drill, tenant-isolation validation, field/offline device coverage, regulatory review, and privacy/legal review.
5. Complete each HUMAN checklist gate with a named owner/tester and evidence note. Required items cannot be marked N/A.
6. Dry-run validate any customer CSVs before manual/approved migration work. A validation run never inserts records into production.
7. Record administrator/EHS/IT/employee training and handoff sessions.
8. Record manufacturer EHS and Platform Owner go-live approvals. Manufacturer IT approval is supported when applicable.
9. Resolve every blocked import and every required checklist gate.
10. Type `GO LIVE` in the final control. The server rechecks all gates and approvals before recording LIVE.
11. Export the customer handoff JSON and retain it with the deployment/acceptance evidence.

## What the server will not allow

- AUTO gates cannot be manually marked PASS.
- Required human gates cannot be marked N/A.
- A blocked import validation blocks go-live.
- Missing manufacturer EHS or Platform Owner approval blocks go-live.
- A later REJECT decision blocks go-live until superseded by a later approval.
- Recording a deployment or approval cannot manufacture production security/restore/tenant-isolation evidence.

## External work still required

Real manufacturer training attendance, legal/privacy review, regulatory review, physical-device tests, production restore drills, and independent security work must be performed outside the ZIP and then recorded as evidence. The software tracks and gates those facts; it does not fabricate them.
