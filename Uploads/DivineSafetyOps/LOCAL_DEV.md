# Running Divine SafetyOps locally

Local dev uses `wrangler dev` (Miniflare) with a local SQLite-backed D1 database and local KV, so no Cloudflare account is needed.

1. `npm install` (wrangler and the spell checker are devDependencies; `wrangler dev` and `wrangler deploy` prepare the spell checker by themselves). Repeat it whenever `package.json` changes.
2. `npx wrangler d1 migrations apply safety-platform --local` (first time, and again whenever `migrations/` gains a file; data lives in `.wrangler/state/`)
3. `npx wrangler dev --port 8787`
4. Open http://localhost:8787

Secrets for local dev are in `.dev.vars` (git-ignored; copy `.dev.vars.example` and fill in 32+ char random values for `MFA_ENCRYPTION_KEY`, `PASSWORD_PEPPER`, `OIDC_STATE_KEY`).

Demo account created on this machine:
- Workspace: Midwest Precision Manufacturing
- Email: demo@divinesafetyops.test
- Password: DemoA1-LocalPassword2024

The `Unable to fetch the Request.cf object` / `workers.cloudflare.com` warnings in the wrangler log are harmless when offline.
