# Customer Data Import Validation

v29 provides **dry-run validation only** for onboarding CSVs. It intentionally does not bulk-write the CSV into production.

Supported dataset types and minimum headers:

| Dataset | Required headers |
| --- | --- |
| `FACILITIES` | `name`, `code` |
| `PEOPLE` | `name`, `email`, `role` |
| `TRAINING_COURSES` | `code`, `title` |
| `ASSETS` | `facility_code`, `name`, `asset_type` |
| `CHEMICALS` | `facility_code`, `product_name` |
| `OTHER` | no predefined required header |

Headers are normalized to lowercase underscore form. The validator checks required values, duplicate key fields, email format, recognized platform roles, a maximum of 5,000 data rows, and a maximum request size of 750 KB. It stores the normalized headers, row counts, up to 100 validation errors, and a SHA-256 digest of the source text.

A `BLOCKED` validation prevents the onboarding run from going LIVE until the launch team resolves the file and records a clean replacement validation or otherwise removes the blocked condition through an approved product change. v29 does not silently ignore a failed import file.
