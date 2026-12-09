# Production Runbook — Safety Platform Safety Platform 1.0

This runbook separates **implemented controls** from **environmental proof**. Do not mark a production gate complete until the evidence exists for the deployed tenant.

## 1. Production Cloudflare resources

1. Create/select the production D1 database and R2 evidence bucket.
2. Copy `wrangler.production.example.jsonc` to a production-only Wrangler configuration outside source control.
3. Replace the example D1 database ID, custom hostname, sender address, and public URL.
4. Keep `workers_dev: false` for the production configuration and use a Cloudflare Worker Custom Domain.
5. Apply all migrations through `0026_production_operations.sql` to the production D1 database.

## 2. Production secrets

Set secrets with Wrangler/Cloudflare secret management. Never place real values in `.dev.vars`, Wrangler vars, source code, issue trackers, screenshots, or exported validation evidence.

Minimum security-sensitive secrets:

- `MFA_ENCRYPTION_KEY` — 32+ random characters.
- `PASSWORD_PEPPER` — 32+ random characters; keep stable across deployments because password verification depends on it.
- `OIDC_STATE_KEY` — 32+ random characters.
- `RESEND_API_KEY` when Resend email delivery is enabled.
- Connection-specific Entra/OIDC/Teams/Slack/webhook/CMMS/OSHA ITA secrets as required by enabled integrations.
- `OPS_ALERT_WEBHOOK_URL` and optional `OPS_ALERT_WEBHOOK_TOKEN` if external operational alerting is used.

After deployment, `/api/ready` must not report a critical failure. The authenticated **Security & retention** workspace can record a full readiness snapshot.

## 3. Observability and alerts

`wrangler.jsonc` enables Workers Logs and traces. Production should verify:

- invocation/error logs are visible;
- trace sampling is active;
- a forced non-production test error is correlated by `x-request-id`;
- external operational webhook alerting is delivered when configured;
- alert ownership/escalation is documented.

Do not deliberately generate a destructive production failure to test alerts. Use a safe test environment or a controlled non-destructive test path.

## 4. Deployment sequence

1. Run `npm run check:all`.
2. Run `npm audit --omit=dev` and review findings.
3. Apply D1 migrations remotely.
4. Deploy with the production Wrangler config.
5. Confirm the custom domain serves the expected TLS site.
6. Call `/api/health` and `/api/ready`.
7. Sign in as a production administrator and record the runtime readiness validation.
8. Exercise login/MFA, QR reporting, evidence upload/download, scheduled notification generation, and at least one integration that will be used in production.
9. Run the external load smoke against the custom URL with a conservative rate first.
10. Complete the device/browser and accessibility evidence sheets before manufacturer acceptance.

## 5. Production acceptance gates

The following require real-world evidence and are intentionally not auto-marked complete by this package:

- custom domain/DNS/TLS deployment;
- production secret installation;
- real D1 export and restore drill;
- real R2 backup/recovery drill;
- external dependency/security scan results;
- browser/device matrix execution;
- manual accessibility review and assistive-technology testing;
- independent penetration test;
- manufacturer tenant acceptance.
