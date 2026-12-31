# Aether Security Review

## Remediation status for the private pilot

The dated review below describes the earlier tree. It is retained as a historical record, not a list of current dependency versions or a production certification.

| Original finding | Change | Regression check |
|---|---|---|
| 1. Next.js dependency | Updated Next.js and its lint configuration together, updated Sharp and regenerated the lockfile. | Clean install, production dependency audit, build and production-mode journeys. |
| 2. Fixed owner password | Removed the embedded credential and credential output. Account seeds and schema push are local only. Test fixtures are confined to the browser test harness, not signup. | Production-mode seed refusal and invitation-only signup. Retire any previously seeded accounts before a real rollout. |
| 3. Doc Check | Requires a session and compares only active sale listings within the workspace. | Two organizations checking the same registration receive distinct results. |
| 4. Sequence actions | Require a session, validate the organization and condition changes on current enrollment state. | Cross-workspace, duplicate and stale-step tests. |

Session cookies use secure transport in production, the database stores session digests, and sensitive actions have database-backed request windows. Reports expire after 30 days. The seven-day signing pilot is disabled by default in production; signing records consent and the original file digest, and completion is single-use.

**Not cleared for confidential records or binding signatures.** Before wider access, verify the hosted HTTPS origin, ingress limits, monitoring, recovery, account recovery process, provider permissions and privacy obligations. Document scanning, retention/deletion, signer identity and independent audit evidence require separate decisions. See the [operations guide](README.md).

## Original review

Audit date: 2026-12-21

This is a source review of the current working tree. It does not represent a penetration test or production certification. The repository was dirty at the time of review; only this report was committed.

## Findings

### 1. Critical: vulnerable Next.js version

**Affected file:** `package.json:23`
**Confidence:** 9/10

The application resolves Next.js 16.3.0, which is affected by current unauthenticated remote-code-execution advisories, including an App Router Windows-hosted path and image-optimization paths. `npm audit --omit=dev` recommends a patched Next.js release.

**Required remediation**

- Upgrade Next.js and `eslint-config-next` together to at least the currently fixed 16.5.3 release.
- Ensure `sharp` is at least 0.35.5.
- Regenerate the lockfile.
- Re-run dependency audit, tests, lint, production build, and a production smoke test.

### 2. High: production-capable seed uses a fixed owner password

**Affected file:** `scripts/seed.ts`
**Confidence:** 9/10

The standard seed path creates or backfills an owner account with a fixed password from source code and prints that password to the console. If this seed or rebuild path is run against a production database, the owner login is predictable.

**Required remediation**

- Refuse production seeding without an explicit operator-provided one-time secret.
- Read the password only from protected deployment configuration or an interactive one-time prompt.
- Never log the password.
- Require an immediate password change after bootstrap.
- Block `db:rebuild` and destructive seed paths in production.

### 3. Medium: cross-tenant listing disclosure in Doc Check

**Affected file:** `src/lib/doccheck.ts:309`
**Confidence:** 9/10

Doc Check queries an aircraft listing by tail number and active status without filtering by organization. A signed-in user can provide a document related to a tail owned/listed by another tenant and receive that tenant's private asking price and listing status in the comparison output.

**Required remediation**

- Pass the authenticated organization ID into `verifyDocument()`.
- Filter the listing query by `organizationId`.
- Call `requireSession()` in the analysis server action rather than relying only on the page layout.
- Add a negative cross-tenant test proving that another tenant's listing is not returned.

### 4. High: sequence mutations lack authentication and tenant scope

**Affected files:**

- `src/app/(app)/sequences/actions.ts:22-34`
- `src/lib/sequences.ts:168-231`

**Confidence:** 9/10

The `advanceStep` and `stopSequence` server actions do not call `requireSession()`. Their helpers query and mutate enrollments by bare UUID without joining or checking the authenticated organization. Practical exploitation depends on obtaining another organization's enrollment UUID, but the authorization boundary itself is missing.

**Required remediation**

- Require a session in every sequence action.
- Verify enrollment ownership with the authenticated organization.
- Apply organization checks atomically in updates.
- Scope `autoAdvanceCallStep` by organization.
- Add negative cross-tenant mutation tests.

## Material Security Gaps

These are not confirmed exploitable findings, but they materially increase launch risk:

- E-signatures are bearer-token workflows without token expiry, signer authentication, document hash binding, immutable audit evidence, or atomic finalization.
- Login, signup, public token routes, signing, and uploads lack application-level throttling and bot controls.
- `.env.example` documents `APP_PASSWORD`, but the current code does not consume it. A deployment relying on that control would be misconfigured.
- The tenant model is inconsistently enforced across server actions; use a centralized permission/organization guard.
- Session tokens are stored directly in the database rather than as hashes.
- Uploaded documents are stored as base64 in database text fields without malware scanning, object lifecycle, or retention controls.
- No migration/security CI, E2E authorization tests, security headers, CSP, or dependency audit gate is present.

## Fresh Verification

- `npm test -- --reporter=dot`: 26/26 tests passed.
- `npm run lint`: passed.
- `npm run build`: exited zero, but emitted a runtime `Aborted()` during page generation, so the build is not considered clean production evidence.
- `npm audit --omit=dev`: reported 5 production dependency vulnerabilities (1 critical, 3 high, 1 moderate).

## Release Gate

Do not deploy or onboard real customers until:

1. dependency vulnerabilities are resolved;
2. the build is clean without PGlite/runtime abort output;
3. the seed credential is removed;
4. cross-tenant Doc Check disclosure and sequence mutation authorization are fixed and tested;
5. public e-signing and token controls are hardened;
6. production authentication abuse controls are added.
