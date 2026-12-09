# Safety Platform 1.0 Release Record

## Release identity

- Product: Safety Platform
- Version: 1.0.0
- Release line: v27 / manufacturer acceptance
- Package date: 2026-10-02

## Software-side release verification

The packaged source has automated validation for syntax, PWA/offline wiring, enterprise integrations, regulatory-library structure, production operations, accessibility static checks, security hardening, the 1.0 release manifest, regression tests, dependency audit, and an in-process load smoke.

The Phase 27 regression specifically verifies that incomplete acceptance cannot create a release freeze, required human scenarios require evidence/tester identity, accepted sign-offs permit the freeze only after all gates pass, acceptance CSV export works, and cross-tenant acceptance identifiers remain inaccessible.

See `TEST_RESULTS.txt` for the exact package-time output and `RELEASE_MANIFEST.json` for critical-file SHA-256 hashes.

## External release evidence

This source package is the 1.0 **software baseline**. A manufacturer-specific production acceptance remains pending until the external/human scenarios in `MANUFACTURER_ACCEPTANCE_RUNBOOK.md` are genuinely completed and recorded in the tenant. The package does not claim those real-world steps occurred merely because their workflows exist in code.
