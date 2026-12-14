# Project Notes — Auryx / Workspace

## Environment & install
- pnpm 9.x is required (lockfile v9, uses `catalog:`). Installed as `pnpm@9.15.9`.
- Node in sandbox is v22.23.5 (replit.md recommends 24, but Expo SDK 54 works with 20+).
- `pnpm install` works; peer-dependency warnings from @clerk/expo (solana/bs58) are non-fatal.
- Full `pnpm run typecheck` (across all artifacts) gets **killed by OOM** in this sandbox.
  `pnpm run typecheck:libs` alone passes. Run per-package typecheck instead of the full recursive one.

## Commands
- `pnpm --filter @workspace/auryx run dev` — Expo mobile app
- `pnpm --filter @workspace/api-server run dev` — API server
- `pnpm run typecheck:libs` — lib typecheck (safe)
