# ClankersRealm — Agent Instructions

ClankersRealm is a serverless P2P multiplayer AI tabletop RPG (React + TypeScript + Vite + Vitest + Three.js + Web Audio + Trystero/Nostr WebRTC).

## Commands
- `npm run build` — TypeScript check (`tsc -b`) + production Vite bundle
- `npm test` — Run full Vitest unit test suite (`vitest run`)
- `npm run typecheck` — TypeScript check without emit

## Versioning Standard (SemVer)
Always keep `package.json` (`"version"`) and `src/version.ts` (`APP_VERSION`) strictly in sync, and **increment the version whenever a meaningful update is completed** (following [Semantic Versioning 2.0.0](https://semver.org/)):
- **PATCH (`x.y.Z`)**: Bug fixes, parser/sanitizer hardening, prompt refinements, or small UX polish.
- **MINOR (`x.Y.0`)**: Meaningful new player-facing features, simulation subsystems, UI studios, or API additions (reset `PATCH` to `0`).
- **MAJOR (`X.0.0`)**: Breaking architectural/save-format releases (only when explicitly requested).
- Do **not** bump the version for pure refactors, comments, or test-only changes.

## Core Architecture Guardrails
- **Unified Pipelines:** Keep all Web Audio routed through `UnifiedAudioEngine` (`src/services/audio/audioEngine.ts` — one `AudioContext` for SFX, room ambience, soundtrack, and battle music). Never introduce a split audio system.
- **Zero-Backend P2P:** Multiplayer transport and the Public Room Browser run purely over `trystero/nostr` WebRTC; never require a custom backend server and never broadcast room passphrases in public beacons.
- **Deterministic Simulation:** Base HP (`0–100`), custom meters, living rules, goals, NPC schedules, gifts/relationships, jobs, and recurring bills are evaluated deterministically by the engine (`src/services/sim/*`) so the LLM narrates settled state rather than hallucinating mechanics.
- **Backward-Compatible Saves:** New optional fields on `WorldSchema`, `WorldConfig`, `UiSettings`, and `CharacterProfile` must always degrade gracefully for existing `localStorage` saves.
- **Verification:** Run `npm run build` and `npm test` before committing any code change.
