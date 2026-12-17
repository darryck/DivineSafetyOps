# Pilot Evidence Pack

The v28 pilot evidence pack is a structured JSON export intended to accompany a manufacturer acceptance record.

## Included

- pilot identity and dates;
- manufacturer acceptance run and scenarios;
- production deployment records;
- structured evidence entries and optional SHA-256 artifact hashes;
- device/browser/connectivity test results;
- latest and historical production-validation evidence included in the tenant;
- recovery exercises;
- acceptance sign-offs;
- release-freeze records.

## Not included

The export intentionally does not contain Worker secrets, identity-provider client secrets, webhook signing secrets, CMMS credentials, OSHA API tokens, or other provider credentials.

## Evidence quality

Evidence should identify what happened, who performed or reviewed it, when it occurred, and where the authoritative artifact can be found. For external reports, store a controlled report/ticket/reference ID plus the SHA-256 hash when practical instead of pasting confidential report content into free-text notes.

## Integrity

`artifactSha256` accepts a 64-character SHA-256 digest. The field is optional but recommended for independent reports, exported test evidence, and deployment manifests that are retained outside the application.

## Acceptance relationship

The evidence pack does not change the acceptance model:

- AUTO scenarios still derive from production-validation evidence;
- HUMAN/EVIDENCE scenarios require genuine tester/reviewer evidence;
- the server-side release gate continues to block finalization while required scenarios, sign-offs, blocking pilot issues, or severe incidents remain unresolved.
