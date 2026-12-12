# Personal Interviewer Pro User Manual

You can install the app locally or use the [hosted visitor version](https://www.kleberabreu.com.br/interviwerpro/).
Visitors supply their own keys. The hosted app keeps them in the current tab
until reload or removal. Drafts and saved plans remain in browser storage.

## 1. Local Setup

1. Install Node.js 22.12 or newer.
2. Run `npm ci`.
3. Run `npm run dev` and open the Vite URL.
4. Open **Settings -> API keys** and add the provider keys you plan to use.

The command starts both the browser app and a broker bound to `127.0.0.1`. The
broker converts long-lived provider keys into short-lived browser credentials.
Voice keys exist briefly in the password fields while entered. They are sent
only to the loopback broker, saved in `.env.local` with owner-only permissions,
and are never stored in `localStorage`, sent to the Vite bundle, or returned by
an API response. Advanced users can still create `.env.local` from
`.env.example` and edit it directly.

The optional `curl` installer documented in `README.md` provides the same
loopback-only architecture through the `interview-pro` command.

## 2. Provider Keys

Save an OpenAI key for standard interviews. The server uses it for direct GPT
text and Realtime voice. Gemini is required for Google voice and spectator audio.
Only the optional OpenRouter key is kept in browser storage. OpenRouter models
use separate billing, including GPT models selected through that route.

## 3. Choose models

Existing choices are preserved. In **Settings → Models**, apply direct OpenAI
to select GPT-6.2 Sol for preparation and reports, GPT Realtime 2.1 for voice
and GPT-6.1 Terra for candidate text. This also selects text plus Gemini TTS.
For cheaper voice choose Realtime 2.1 mini. Google options include Gemini 4 Live
and 3.8 Live for voice and Gemini 4 text models through OpenRouter.

## 4. Prepare An Interview

Paste the complete job description and optionally your resume. Select:

- interview and report languages;
- a voice supported by the selected model;
- 15, 30, or 45 minutes;
- Fast, Balanced, or Deep reasoning when supported;
- Standard or Expressive delivery when supported;
- stress mode and scoring weights.

Changing the app language in the header translates the full interface and the
in-app manual. Interview and report languages remain independent.

## 5. Spectator Mode

Choose **AI candidate (spectator)** to listen while an AI answers from your
resume. A resume of at least 100 characters is required.

- **Text plus TTS:** recommended; the selected model writes the answer and Gemini TTS
  speaks it through the local broker.
- **Dual Gemini Live:** experimental; two Gemini sessions exchange audio and
  therefore the interviewer must also be a Gemini Live model.

The final report evaluates the AI candidate transcript, making it useful as a
reference before you run your own practice interview.

## 6. During The Interview

Questions are audio-only in both modes, including during pauses. Ask for a repeat
or clarification if needed. The transcript is available after the interview.
In automatic mode, choose interruption sensitivity before starting. Low (default)
helps reject short noises. Medium and high react faster. While checking for speech,
the interviewer briefly gets quieter, then continues at normal volume or yields
the floor. This setting does not shorten pauses allowed during your answer.

The studio shows time and estimated cost. You can mute, pause, resume, interrupt the interviewer, or end manually.
If the connection fails, reconnect or finish with the transcript already received.
A new connection can start a new conversation. Earlier turns stay in your transcript.
In automatic mode, speak to take the floor during playback. In manual mode, select **I want to speak**. In automatic
mode you can pause to think mid-answer. For explicit turn control, choose
**Only when I confirm** during setup and press **I’ve finished my answer** after
each response. This choice is saved with the interview configuration.
The interviewer can also call `end_interview` after its final goodbye.

OpenAI uses a TLS WebSocket for both audio and events. Gemini
uses Live API audio, context compression, session resumption, and proactive
reconnection on `GoAway`.

## 7. Report

The Analyst scores only evidence present in the transcript. The report includes
strengths, gaps, key moments, competency scores, question feedback, and a
two-week practice plan. With no candidate answer or less than 80 characters of
conversation excluding speaker labels, the app returns an unscored summary
without calling the Analyst. Printing includes feedback for collapsed questions
and omits the full transcript.

## 8. Privacy And Safety

The selected providers process the job description, resume, audio,
transcription, and report. Do not submit confidential documents, credentials,
trade secrets, or sensitive personal data. Configure provider spend limits and
restricted project keys.

For a public deployment, add authentication, quotas, rate limits, monitoring,
server-side text calls, and provider-specific ephemeral credentials. Do not
publish `.env.local` or expose the local broker to a public interface.

### Recovering a report

Keep the interview tab open while the report is generated. For OpenRouter reports,
the app receives the response incrementally and waits up to ten minutes. You can
copy the transcript or download a plain text file while waiting, after a failure
or from the completed report. Retrying may use more credits. The downloaded file
contains the full conversation, so keep it private.

To recover a copied interview, open the home screen, check the job, résumé, weights,
language and analyst, then expand **Generate a report from a transcript**. Paste
the conversation with speaker labels and select **Generate report only**.
Only the analyst runs. The pasted conversation is held in memory and sent to the
selected provider when you submit. Keep your own copy before leaving the page.
