# A12 — Portfolio production Renderer

Base: A11 `38f5a18a8718447aa35b9271d1083114e2bd44fb`, observed CLEAN. Implementation follows the resolved user-provided Open Design contract. Formal M09 contained no Portfolio Renderer; these React U2/U3 components are newly implemented inside its existing U1 and Electron shell.

U2 presents platform, work list and work content as separate levels. Movie uses ACT/幕, Short Drama EPISODE/集, advertising remains unavailable. Work overview reuses the existing Story/Act readers and World Map navigation. The absent formal character relationship graph is an explicit GAP rather than a new graph subsystem.

One U3 vertical scroll contains the timeline, segment management and small video area. Default video BOTTOM; global AppRegistry preference supports TOP. The linear timeline owns horizontal scrolling, business duration and display-only0.6/1/1.6 scale. Left-pointer dragging clamps within adjacent nodes; Unicode labels are limited to12 characters. Right-click opens edit/delete/add operations. Node structural changes confirm historical archival and delegate to the existing services. The midpoint plus selects the real adjacent segment and scrolls to management. Three panels preserve the1:1.35:1 layout.

Prompt reads canonical active/adopted/history/profile/model/mode/stale/userEdited states and persists only exact Variant/Version references. The existing Prompt page gains a formal work→幕/集→existing/new段 binding dialog with explicit replacement confirmation. Character cards resolve portrait/name/identity from immutable work snapshots and expose actual explicit sync and scoped role/usage/state/costume/prop/asset/relationship management. Minimal Shot controls reuse accepted Director import, allowed local edits/order/archive/restore, public IR compilation, sourced generation plans and Provider-validated execution packages.

Video controls attach existing VIDEO Asset/Version references or failed records, select/adopt existing results, and show missing-source GAP. The16:9 preview stays at400px maximum. Media comes through the contained Main reader. CSP permits data media only for this existing ID-based reader; scripts and Renderer sandbox remain unchanged. No live generation, editor, stitch/export toolbar or vendor pass is implied.

Business restores before per-context Workspace. Save status acknowledges actual writes; failed input stays retryable. Acknowledged writes are not repeated when a following read fails. Workspace writes serialize viewport/selection saves and retain separate revisions. Node drafts use the separate Project draft owner. No localStorage, sessionStorage, window.name, iframe, OdPF, postMessage, sample product data, Node/SQLite or runtime Core import was introduced.

RED: `a12-store-behavior-red.log`3 failures, `a12-view-red.log`8 failures, `a12-prompt-entry-red.log`missing binding button, `a12-refresh-red.log`repeated acknowledged write, `a12-navigation-race-red.log`parallel Workspace saves. Supplementary DOM-event verification `a12-interaction-first.log`5/5 exercises actual React pointer/menu/input/plus/manual-sync controls. `a12-ui-third.log`20/20 covers stores, frozen views and the existing Prompt view. These supplement real native A02–A11 tests; they do not claim Electron runtime, decoded video or restart acceptance, which A13 must verify.

Initial typecheck/lint findings were corrected against actual Preload names and strict nullable types. No new global shell redesign or M14 feature is included.

Final forced affected run `a12-gates-first.log`:22/22 tasks,cached0,exit0,1m58.573s; Desktop436/436 in43 files,failed0. Typecheck/build PASS, lint0 errors/0 warnings. Prettier/diff and all new files below300 lines PASS. Continue A13 actual Electron acceptance.
