# ClankersRealm

Zero-backend, two-player tabletop AI RPG running purely in the browser with `localStorage` persistence, encrypted WebRTC peer-to-peer sync (`trystero/nostr`), and direct **AI Horde v2** integration.

## Features

- **Pure Static Frontend (Vercel-ready):** No backend server and no database. Campaigns, character profiles, and Host-only AI Horde settings persist in browser `localStorage` with JSON export/import.
- **2-Player P2P WebRTC Sync:** Uses Trystero over public Nostr relays for serverless signaling, Google + Cloudflare STUN traversal, automatic chunking for large story snapshots, and optional AES-GCM room passphrase encryption.
- **RPG Game Master Modes:** Supports **Action**, **Say (Dialogue)**, and **OOC** (out-of-character player banter excluded from AI prompts), plus configurable GM pacing (`Auto after both players act`, `Manual /gm`, or `Auto after every turn`).
- **Host-Authoritative AI Horde v2 Client:** Calls `aihorde.net/api/v2` directly from the Host's browser (live active model discovery, queue position/ETA polling, job cancellation, regenerate/continue, and story rewind). The Host's API key never leaves their browser.

## Quick Start (Local)

```bash
./clankersrealm.sh            # Start dev server on port 5173 and open browser
./clankersrealm.sh --no-open  # Start dev server without opening a browser tab
./clankersrealm.sh --lan      # Expose dev server on your LAN (0.0.0.0)
./clankersrealm.sh preview    # Build and preview the production bundle
./clankersrealm.sh test       # Run TypeScript typecheck + Vitest unit tests
./clankersrealm.sh build      # Run typecheck, tests, and production build
./clankersrealm.sh stop       # Stop any running ClankersRealm server
```

## Deploying to Vercel

1. Import `psychopatz/clankersrealm` in Vercel (`vercel.com/new`).
2. Vercel auto-detects **Vite**:
   - **Install Command:** `pnpm install`
   - **Build Command:** `pnpm build`
   - **Output Directory:** `dist`
3. No environment variables are required. `vercel.json` handles SPA rewrites automatically.

## Playing a Session

1. **Host:** Configure your character, pick or customize a scenario preset, optionally enter an AI Horde API key (or leave `0000000000` for anonymous play), and click **Launch Multiplayer Room as Host**.
2. **Invite:** Click **Link + Key** (or **Invite Link** + send the passphrase separately). Room IDs and passphrases live in the URL `#hash` fragment so they never hit web server logs.
3. **Guest:** Open the invite link, set your character name/persona, and click **Connect & Join Adventure**.
