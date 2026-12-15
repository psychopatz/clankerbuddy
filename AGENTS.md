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

## Make-Everything Engine Creed (Non-Negotiable)
ClankersRealm is a **Make-Everything Engine** — NOT a hardcoded zombie/fantasy game. Every genre (survival, sci-fi, medieval fantasy, cozy slice-of-life, horror, alien planet, etc.) must be plug-and-play from JSON (`WorldSchema`) + LLM:
- **Primitives Over Hardcoding:** Build reusable, composable simulation primitives (`WorldSchema`, meters, shelter tiers, diurnal climate, modular SVG styles/colors, goals, combat effects, Mod-Script rules) rather than hardcoding genre-specific names, locations (no forced `"Starting Area"` houses), canned NPC dialogue/greetings, or fixed asset packs.
- **LLM-First Storytelling:** Let the LLM author the story, NPC greetings, dialogue, flavor, and world scenarios; the deterministic engine grounds physics, vitals, spatial truth, and state transitions so the LLM stays coherent without being shackled to canned strings.
- **Always Sync Schema + Prompt Kit + Schema Doctor:** Whenever a new engine primitive is added, expose it in `WorldSchema` (`src/types/rpg.ts` + `worldSchema.ts`), document it in `aiPromptKit.ts`, and grade/validate it in `scenarioGrader.ts` (Schema Doctor) so any external LLM (ChatGPT, Claude, Gemini) can author scenarios using it immediately.
- **Zero Split Systems & First-Class Multiplayer:** Never fork pipelines between Overworld vs. Interior, NPC vs. Player, or Solo vs. Multiplayer. Every player action that mutates shared world state (`world.clock`, `world.npcs`, `world.overworldFog`, `world.combat`, `world.activeThreads`, portraits, sleep/time-skips) MUST route cleanly through Host-authoritative P2P messages (`*_REQUEST` from Guest → Host applies & broadcasts `WORLD_UPDATE`).

## Core Architecture Guardrails
- **Unified Pipelines:** Keep all Web Audio routed through `UnifiedAudioEngine` (`src/services/audio/audioEngine.ts` — one `AudioContext` for SFX, room ambience, soundtrack, and battle music). Never introduce a split audio system.
- **Zero-Backend P2P:** Multiplayer transport and the Public Room Browser run purely over `trystero/nostr` WebRTC; never require a custom backend server and never broadcast room passphrases in public beacons.
- **Deterministic Simulation:** Base HP (`0–100`), custom meters, living rules, goals, NPC schedules, gifts/relationships, jobs, and recurring bills are evaluated deterministically by the engine (`src/services/sim/*`) so the LLM narrates settled state rather than hallucinating mechanics.
- **Backward-Compatible Saves:** New optional fields on `WorldSchema`, `WorldConfig`, `UiSettings`, and `CharacterProfile` must always degrade gracefully for existing `localStorage` saves.
- **Verification:** Run `npm run build` and `npm test` before committing any code change.
