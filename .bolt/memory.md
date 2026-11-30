# Project memory

## Product intent & audience

- VELORA — web app deployed via GitHub Pages at a project subpath (`/VELORA/`) with a future custom domain root (`veloradz.dpdns.org`).
- Uses Supabase for backend (auth + database); supports guest mode.
- Audience and product domain not fully specified beyond the app name.

## Brand personality & voice

- Green VELORA branding (color identity); do not alter.
- No further voice/tone details inferred yet.

## Visual design & UX direction

- UI is established and must be preserved — no visual changes were made or requested.
- Uses `public/manifest.webmanifest` (PWA-style), favicon, apple-touch-icon, OG/Twitter social images.
- No specific typography, spacing, or component patterns inferred yet.

## Decisions, constraints & rationale

- **Framework:** Vite + React (`vite-react`).
- **Routing:** HashRouter — preserved deliberately; all routes intact. Chosen because it works under GitHub Pages project subpaths without server rewrites.
- **Asset base path:** `base: './'` in `vite.config.ts` — relative asset URLs so the same build works under `/VELORA/` subpath and future custom domain root. Do not hardcode an absolute base.
- **Browser env vars:** Use `import.meta.env.VITE_*` only (Vite-injected at build time). Removed `process.env.*` fallback in `lib/supabase.ts` — `process` is undefined in browser bundles and causes a blank-screen crash on non-Bolt hosts. Never re-introduce `process.env` references in client code.
- **Supabase config:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are public values injected via GitHub Actions repo secrets. Do not invent or replace credentials.
- **Deployment:** GitHub Actions workflow builds to `dist/` and deploys to GitHub Pages.
- **Do-not-touch constraints:** UI, green branding, database, authentication, guest mode, and app functionality are off-limits.

## Open questions & assumptions

- **GitHub Actions secrets:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` may not be configured in repo settings; if missing, build succeeds but Supabase calls fail at runtime. User needs to add them under Settings → Secrets and variables → Actions.
- Live browser screenshot verification was not possible in this environment (toolchain missing `jiti`); deployment confirmation via GitHub Pages still pending after push to `main`.
- Custom domain DNS / GitHub Pages CNAME setup for `veloradz.dpdns.org` not yet addressed.