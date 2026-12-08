# ASCENT desktop + mobile

## Mac launcher (implemented)

From the existing local checkout (keep the question bank and work directories):

```sh
git pull --ff-only origin feat/english-curriculum-master
# Stop the manually started server on port 8000 first (Ctrl+C).
bash tools/desktop/install-macos.sh
```

This installs ~/Applications/ASCENT.app and a per-user LaunchAgent at ~/Library/LaunchAgents/local.ascent.desktop.plist. No sudo or new npm dependencies. Node 20+ and an already installed, personally authenticated Claude Code CLI are required. The launcher opens the existing browser UI at http://127.0.0.1:8000/#english; it is a launcher, not an Electron/native WebView application. Add it to the Dock if desired. macOS also supports a separate browser-app window via the browser's web-app installation feature, subject to browser support.

The agent starts at login; opening ASCENT.app starts it again if stopped. The port stays 8000, and the 127.0.0.1 origin is unchanged, preserving existing localStorage in the same browser/profile. The server remains loopback-only; it is not a network-accessible Claude proxy. Logs: ~/Library/Logs/ASCENT/. Keep the repo in its current location. If moving the checkout or updating Node/Claude paths, reinstall with --replace after any generation jobs finish.

Check Claude authentication with `claude auth status` and make sure API billing credentials or extra usage billing are not enabled unintentionally. The launcher calls the unmodified official CLI locally with the user's own authentication. It does not collect Claude credentials. Anthropic's terms distinguish ordinary personal CLI use from third-party product/API integration; this personal workflow is not a guarantee that custom integrations are allowed for distribution or hosted use. See https://code.claude.com/docs/en/legal-and-compliance .

Uninstall (does not remove the repository, problem bank or browser history):

```sh
launchctl bootout "gui/$(id -u)/local.ascent.desktop"
rm -f "$HOME/Library/LaunchAgents/local.ascent.desktop.plist"
# Remove ~/Applications/ASCENT.app in Finder.
```

## Mobile (design, not implemented)

Reuse the current responsive HTML/CSS/JS in a PWA on Cloudflare Workers + static assets. Keep a single canonical problem bank and shared authenticated data in D1. No Claude subscription tokens on the server or phone, no exposing the Mac grading port.

- Mac: question generation and detailed grading using local personal tools.
- Mobile: solve any published question, review prior feedback, record study time even if Mac is asleep.
- A mobile submission can be stored as pending feedback (no AI charge); Mac can later fetch pending attempts and the learner can trigger local grading. Alternatively, opt in to Gemini free-tier grading, with limits and data handling disclosed; do not automatically fall back to paid usage.
- Store attempts as append-only rows with UUID, question ID, exact answer, timestamp, status and feedback. Grade updates should be idempotent, and only apply to the exact submitted answer/version. Shared daily question selection and skill progress must use canonical server state to prevent divergence.
- Protect all personal data and upload endpoints with real authentication; store API keys as server secrets if a free API is later enabled. Use authenticated device sync, not a public write endpoint.
- Existing localStorage histories should be migrated explicitly with backups and deduplication, not replaced on first sync.
- Build mobile assets from an allowlist; do not upload local work, logs, credentials, or unpublished question drafts. The generated problem bank can be uploaded via an authenticated import after review.

Cloudflare deployment, D1 schema/sync, PWA and mobile grading are intentionally a separate implementation step. A phone cannot directly invoke the locally authenticated Claude CLI when the Mac is offline.
