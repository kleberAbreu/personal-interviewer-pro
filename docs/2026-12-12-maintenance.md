# Interview reliability review and update plan

Reviewed the preparation, saved plans, human and spectator voice paths, transcript
import, analysis, printing, provider brokers, local launcher and CI at `c0eee22`.
On Node 22.23.2 a clean installation passed lint, 74 tests and both builds.
Five opt-in provider tests were skipped. The production dependency audit failed
on the shared protobufjs dependency.

| Priority | Finding | Change and acceptance check |
| --- | --- | --- |
| P0 | The UI invalidated Gemini callbacks before the last buffered speech and usage were delivered. Network errors also hid the finish button. | Flush in arrival order before taking the final snapshot. Offer a way to finish after a disconnect. Test stop and retry with synthetic turns. |
| P0 | A spectator could finish during connection and leave a session running. A failed second connection could leave the other Gemini session open. | Cancel each attempt, release partial sessions, and prevent obsolete timers or responses from advancing the interview. Exercise both engines. |
| P0 | The dependency audit blocked CI. | Update only the affected lockfile entry and repeat the audit on a clean install. |
| P0 | The installer reset tracked edits and deleted untracked files on upgrades. | Fast-forward only. Verify preservation of local files, configuration and commits in a disposable shallow clone. |
| P1 | Speaker labels and long questions counted as evidence. A global decimal regex modified quoted text. Nested report fields could crash the results page. | Check real candidate entries before a paid request, preserve literal text and validate rendered fields. Keep retry and transcript recovery available on invalid output. |
| P1 | Clipboard failure was silent. Collapsed question feedback disappeared from the printed report. | Provide a local transcript download and copy feedback. Check print mode with all questions collapsed and exclude the transcript. |
| P1 | The speech request limit in bytes rejected accented text within the character limit. The launcher guessed service readiness after 400 ms. | Use the same bounded request sizes in both brokers. Confirm readiness with the child process. Test the text limit and a port conflict. |
| P2 | CI builds only the private app. The launcher had incomplete asset types. | Run both builds and installer checks locally with `npm run verify`. Verify local playback assets, mock interviews, saved plans and visitor key handling. |

Keep the current provider choices, microphone processing, interruption sensitivity,
saved interviews and audio-only questions. Use synthetic data for browser checks.
Hardware echo, provider latency, billed sessions and server deployment require
separate verification.

## Verification

- The updated project passed lint, 99 automated tests, both builds and the full
  npm audit on Node 22.23.2. Five opt-in provider checks remained disabled.
- The installer fixture upgraded a shallow clone while preserving a local note
  and configuration, and refused updates over local edits or local commits.
- The launcher served the WASM and ONNX assets, returned 404 for a missing asset,
  and rejected a conflicting broker port before announcing a ready app.
- Chromium with mocked providers covered manual and spectator interviews at
  375 px, including the final answer delivered during stop. Saved plans were
  reused without new preparation calls. Recovery covered a malformed report,
  disabled clipboard, a text download, one explicit retry and print layout.
- A local preview of the visitor build at 360 px discarded three synthetic keys
  on reload. They were absent from localStorage and sessionStorage.

## Remaining checks

The browser cannot recover speech that the provider never transcribed or confirm
the final bill for a cancelled request. An interrupted session can start a new
conversation on reconnect. Before a server release, check real microphone and
speaker behavior with the selected providers, then compare the served files to
the two intended builds independently.
