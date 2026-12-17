# Regulatory Library Source Register — v0.25

**Packaged library release:** `2026.10.02`  
**Source verification date:** October 2, 2026

This register documents the official-source foundation packaged with Phase 25. It is a maintained **reference library**, not a legal opinion, not an applicability determination, and not evidence that a facility complies with any rule. Administrators must review applicability, state/local overlays, permit-specific obligations, effective dates, and later regulatory changes before relying on an entry operationally.

## OSHA — federal baseline

The packaged general-industry references include:

- 29 CFR 1910.157(e)(2) — monthly portable fire-extinguisher inspection
- 29 CFR 1910.157(e)(3) — annual extinguisher maintenance
- 29 CFR 1910.147(c)(6)(i) — annual lockout/tagout periodic procedure inspection
- 29 CFR 1910.134(k)(5) — annual respirator retraining plus trigger-based retraining
- 29 CFR 1910.134(f)(2) — at-least-annual fit testing for covered tight-fitting respirator users
- 29 CFR 1910.95(g)(6) — annual audiograms for employees covered by the hearing-conservation audiometric program
- 29 CFR 1910.178(l)(4)(iii) — powered-industrial-truck operator performance evaluation at least every three years
- 29 CFR 1910.119(o)(1) — PSM compliance audit at least every three years
- 29 CFR 1910.119(g)(2) — PSM operating-employee refresher training at least every three years
- 29 CFR 1910.1030(c)(1)(iv) — annual Bloodborne Pathogens Exposure Control Plan review for covered occupational exposure
- 29 CFR 1904.32(b)(6) — annual OSHA 300A posting cycle for covered recordkeeping establishments
- 29 CFR 1926.20(b)(2) — frequent and regular construction jobsite/material/equipment inspections by competent persons. Because the rule does not prescribe one universal interval, v25 packages this as a reference requiring a site-defined cadence rather than inventing one.

Official OSHA source family: `https://www.osha.gov/laws-regs/regulations/`

## OSHA State Plan overlay

The library classifies facility state/territory codes using OSHA's State Plan jurisdiction model. At this release OSHA identifies 22 State Plans covering most private-sector plus state/local government workplaces and seven plans covering state/local government workers only.

Official source: `https://www.osha.gov/stateplans`

A State Plan match creates an overlay review signal; it does **not** replace the federal reference set or claim that federal wording is identical to the state requirement.

## EPA

The packaged federal environmental references include:

- 40 CFR 262.16(b)(2)(iv) — weekly central-accumulation container-area inspections for applicable RCRA small quantity generators
- 40 CFR 262.17(a)(1)(v) — weekly central-accumulation container-area inspections for applicable RCRA large quantity generators
- 40 CFR 112.5(b) — SPCC Plan review/evaluation at least every five years for covered facilities
- EPCRA §312 / 40 CFR 370.40–370.45 — annual Tier II reporting for covered facilities, generally due March 1 for the prior calendar year and subject to state/tribal implementation
- EPCRA §313 / 40 CFR Part 372 — TRI annual reporting for covered facilities, generally due July 1

Official EPA sources used by the packaged entries:

- `https://www.epa.gov/hwgenerators/frequent-questions-about-hazardous-waste-generation`
- `https://www.epa.gov/oil-spills-prevention-and-preparedness-regulations/spcc-guidance-regional-inspectors`
- `https://www.epa.gov/epcra/tier-ii-forms-and-instructions`
- `https://www.epa.gov/toxics-release-inventory-tri-program/reporting-tri-facilities`

The Tier II entry also carries a change note that EPA has published revised 2027 forms for calendar-year 2027 reporting due March 1, 2028. State/tribal Tier II rules may add chemicals, lower thresholds, or require different submission systems.

## DOT / PHMSA

- 49 CFR 172.704(c)(2) — recurrent hazmat-employee training at least once every three years, with additional training obligations when functions or applicable requirements change.

Official source: `https://www.phmsa.dot.gov/training/hazmat/training-requirements-industry`

## Maintenance model

Managed entries carry a canonical key, topic, source URL, source-verification date, packaged release, applicability rule, tags, and human source-review state. A later packaged library version does not silently overwrite a locally installed managed entry: it creates a staged change alert. An authorized administrator can accept or dismiss the staged version, and accepted changes still return to **Needs review** until a human confirms the linked source.

Every facility continues to have a separate requirement-applicability decision and rationale. A questionnaire result can only produce a review signal such as **Likely applicable**, **Likely not applicable**, or **Needs EHS review**.
