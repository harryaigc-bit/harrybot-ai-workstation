# Hairuibo Agent Entry Implementation Plan

**Goal:** Add official-SDK MCP stdio / Streamable HTTP access and character three-view generation.
**Architecture:** Additive Electron main-process services reuse the existing reference reader, PromptWorkspaceService, encrypted credential vault and asset import/binding services. The application owns the project session. A stdio launcher relays to a private local pipe when the app is already running, avoiding a second database owner. HTTP is opt-in and binds only to loopback or a local Tailscale IPv4 address.
**Tech stack:** Electron, TypeScript, @modelcontextprotocol/sdk 1.32.2, Zod, Vitest.
**Spec:** User directive dated 2026-11-13 in this chat; user clarified that the three-view pipeline does not yet exist and is a new feature.

## Constraints

- Work in the user's checkout. No installation, running-app restart, push, merge or tag.
- Existing paid Prompt / Video settings and APIs remain unchanged.
- Store secrets using the existing OS-encrypted vault, never in logs or SQLite.
- User visual verdict remains pending; report observed numbers, limitations and commit status.

## Review focus

1. Token revoked / wrong project / insufficient tools must reject before paid work.
2. Repeated request ID must not incur another generation; conflicting arguments reject.
3. One failed view must not replace existing character references.
4. Project switch during generation must prevent writes into a different project.
5. stdio output must contain only MCP protocol, and must coexist with an already running app.

## Steps (continue existing work, do not restart)

- [x] Locate project/session, reference reader, prompt pipeline, asset import and secure vault.
- [x] Confirm missing historical image workflow with user; add separate image configuration.
- [x] Test and implement token scope, HTTP transport and three-view provider failures.
      Files: `apps/desktop/src/main/agent/{settings,server,image-provider,three-view}.ts` and tests.
- [x] Connect existing services, local stdio bridge and lifecycle.
      Files: `agent/{runtime,desktop-services,stdio}.ts`, main entry, Vite entry configuration.
- [x] Add Agent settings and character generation controls using typed preload bridge.
- [x] Run SDK client stdio/HTTP tests, real reference query and isolated character asset persistence.
- [x] Run desktop renderer tests, touched-package typechecks and build; document real-image/Tailscale availability separately.
- [x] Commit and report with exact configuration and app checks; leave installed app untouched.
