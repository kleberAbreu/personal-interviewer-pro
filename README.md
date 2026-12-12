# Personal Interviewer Pro

Open-source, multi-provider AI interview practice app. Paste a job description,
run a real-time voice interview, and receive an evidence-based performance
report with strengths, gaps, transcript quotes, and a two-week practice plan.
Spectator mode can also run an AI candidate from your resume while you listen to
the interview and compare its answers with your own practice sessions.

> [Try it online](https://www.kleberabreu.com.br/interviwerpro/) with your own provider keys, or run it locally. The hosted version clears keys on reload.

## Getting started with providers

In **Settings → API keys**, save one OpenAI project key for standard interviews.
Existing browser choices are preserved. In **Settings → Models**, use the direct
OpenAI button to apply the new defaults to all roles and select text plus TTS
for spectator mode. This leaves prompts, language and keys intact.

| Role | Default |
| --- | --- |
| Research, planning, report | GPT-6.2 Sol |
| Live interviewer | GPT Realtime 2.1 over WebSocket |
| Spectator candidate | GPT-6.1 Terra plus Gemini TTS (requires Gemini) |

Direct GPT requests use the server key, with storage disabled for text completions.
OpenRouter is optional and billed separately. There is no automatic provider switch.
Both routes offer GPT-6.2 Sol and Astra, GPT-6.1 Terra and GPT-6 Luna.
OpenRouter also offers Gemini 4 Neon, Hydrogen, Carbon and Argon.
Gemini 4 Live uses fast mode and the shared voice selection. Gemini 3.8 Live,
Realtime 2.1 mini and Realtime 1.5 remain available. GPT-Live requires a
different protocol and is outside the Realtime adapter.

Prices are estimates from the [OpenRouter catalog](https://openrouter.ai/api/v1/models),
[OpenAI](https://developers.openai.com/api/docs/models) and
[Google](https://ai.google.dev/gemini-api/docs/pricing), reviewed December 6, 2026.
OpenRouter reported cost takes precedence when present. Auto otherwise uses a
rough estimate. Long context, caching and provider tiers can change billing.

Automatic mode runs [Silero VAD v5.1.2](https://github.com/snakers4/silero-vad/tree/v5.1.2/src/silero_vad/data)
in the browser via ONNX Runtime Web while questions play. The model and licenses
ship in public/vad. Probable speech lowers playback volume temporarily. Sustained
speech interrupts and sends buffered audio including the onset. Low (default),
medium and high require approximately 610, 450 and 290 ms of detected speech.
If detection is unavailable, use the manual interruption button. Manual mode uses **I want to speak** for interruptions. Automatic mode uses patient
semantic turn detection on OpenAI and a longer silence window on Gemini. Choose
**Only when I confirm** during setup to submit each answer by button instead.
Saved interviews remember this choice. Pausing preserves the playback queue.

## Run Locally

Prerequisite: Node.js 22.12 or newer (`nvm use`).

```bash
npm ci
npm run dev
```

`npm run dev` starts Vite and a loopback-only broker on `127.0.0.1`. Vite proxies
`/api` to the broker. Open **Settings -> API keys** to configure OpenAI,
Gemini or OpenRouter. The voice fields save directly
to `.env.local`; editing that file manually remains an optional alternative.

Voice keys exist briefly in the password fields while entered, but are never
stored in `localStorage`, included in the Vite bundle, or returned by the
broker. The broker saves `.env.local` with owner-only permissions and proxies direct text and TTS. For live voice it issues temporary credentials:

- OpenAI voice receives a short-lived Realtime client secret and connects with
  a TLS WebSocket using the GA interface.
- Gemini voice receives a one-use token restricted to a new session window and
  the selected Live model.

The OpenRouter key entered in **Settings -> API keys** remains the browser BYOK
path for Researcher, Planner, Analyst, and AI Candidate text calls. It is not
used for voice sessions. Gemini candidate TTS also runs through the broker, so a
full Gemini key never enters `localStorage`.

## Local Installer

The repository includes a local-only installer that builds the app, preserves
`.env.local` during upgrades, starts the loopback broker, and opens the browser:

```bash
curl -fsSL https://raw.githubusercontent.com/kleberAbreu/personal-interviewer-pro/main/scripts/install.sh | bash
interview-pro
```

The default installation lives at `~/.local/share/personal-interviewer-pro`.
Add the selected keys through **Settings -> API keys** before starting an
interview. Upgrades fast-forward the installed branch and keep local files.
If the installation has local edits or commits, save them and reconcile the
branch first, or choose another directory with `INTERVIEW_PRO_HOME`.

## Spectator Mode

Select **AI candidate (spectator)** in setup to let an AI answer from your
resume while you listen. The recommended engine uses a selected text model
plus Gemini TTS. The experimental dual-live engine connects two Gemini Live
sessions and therefore requires a Gemini interviewer.

## Privacy And Cost

Job descriptions, resumes, microphone audio, transcripts, and reports are sent
to the providers selected for each pipeline role. Avoid confidential documents,
trade secrets, credentials, and sensitive personal data.

Set provider-side spend limits and use restricted project keys. Voice cost uses
provider token metadata when available. Documented fallbacks are 25 audio
tokens/second for Gemini and 10 input / 20 output audio tokens/second for
OpenAI.

## Project Structure

```text
server/             Loopback voice credential broker
src/agents/         Researcher, Planner, Analyst, and AI Candidate orchestration
src/components/     Setup, live/spectator interview, settings, manual, and report UI
src/config/         Model catalog, capabilities, voices, and prompts
src/providers/      Direct OpenAI broker and browser OpenRouter text calls
src/services/       Token-based cost calculation
src/voice/          Gemini Live, OpenAI Realtime, TTS, and spectator adapters
```

## Quality Checks

Run `npm run verify` on macOS or Linux for all local checks, both builds and
the full dependency audit. To run individual checks, use the commands below.

```bash
npm run lint
npm test
bash scripts/check-installer.sh
npm run build
npm run build:visitor
npm audit --omit=dev
```

Provider credential canaries for all five voice models are opt-in and require
local keys:

```bash
RUN_VOICE_E2E=1 npm test
```

For the longer browser smoke check, start `npm run dev`, open localhost:5173
with Playwright CLI, then pass `scripts/check-voice-browser.js` to its `run-code`
command. Inspect `window.voiceSmoke`: both providers must finish five turns
without errors, and Gemini must continue for over ten minutes. This uses live,
billed provider sessions. The check counts PCM audio bytes for both providers. The smoke uses typed candidate
input; microphone/echo and output-device checks remain separate acceptance tests.

See [MANUAL.md](MANUAL.md) for the full English user guide and
[SECURITY.md](SECURITY.md) for private vulnerability reporting.

### Audio-only interface regression

Run the Playwright callback in `scripts/check-audio-only.js` against a fresh
English-language browser context on local Vite. It mocks the providers and checks
that questions stay out of preparation, live and paused screens in both modes,
then verifies that the analyst and final transcript receive the conversation.

Use a separate fresh context for each of `scripts/check-presets.js` and
`scripts/check-report-recovery.js`. These callbacks check plan reuse and
recovery from malformed reports, blocked clipboard access, transcript download
and printing. All three browser checks use synthetic data and mock providers.

## Public visitor deployment

[Open the hosted app](https://www.kleberabreu.com.br/interviwerpro/). Visitors pay their own providers. Keys live in tab memory until cleared or reloaded. OpenAI and Google requests pass through the HTTPS server with the visitor's key per request. OpenRouter is called directly. Drafts, résumés and saved plans remain in browser storage. Avoid confidential inputs.

Build with `npm run build:visitor` and serve only `dist-visitor/`. The isolated service in `deploy/interviwer-visitor.service` runs without credentials. Include the rate zone in the nginx HTTP context and `deploy/interviwerpro.conf` in the canonical HTTPS server. Never proxy the public route to the private broker, copy a private environment file or inject provider keys at build time.
