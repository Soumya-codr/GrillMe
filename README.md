# 🔥 GrillMe

**A voice AI interviewer that cross-questions you on your own resume, so you find
your weak spots before a real interviewer does.**

Every student stretches their resume a little. Interviewers know it, and they
spend the interview drilling into exactly those lines. GrillMe reads your resume,
picks the 4 claims most likely to be tested, and grills you on each one by voice,
follow-up after follow-up. Then it tells you which lines would get you caught,
what to study, and how to rewrite them honestly.

## How it works
1. **Claim extraction**: the LLM picks the 4 most testable claims for your target role.
2. **Adaptive interview loop**: for each claim, 1 opening question + up to 3 follow-ups.
   Each follow-up drills into what you *just* said (trade-offs, numbers, failures).
3. **Per-claim verdict**: ✅ Legit / 🧢 LARP / 🤷 Unclear, with a quote of your own words as evidence.
4. **Report**: readiness score, study topics, honest rewrite of each line, shareable card,
   and "Retry this claim" to close the loop.

## Engineering decisions
- **Stateless server, no database.** Interview state lives in the browser; nothing is stored.
- **Rules enforced in code, not just prompts.** Follow-up limit, verdict values, field
  lengths and the first-question rule are all checked server-side.
- **Score computed in code** (legit = 100, unclear = 50, larp = 0, averaged), so it is
  consistent and explainable. The LLM only writes the title, summary and advice.
- **Never trust model output or user input.** Every field is type-checked and clipped;
  invalid model output falls back to safe defaults instead of crashing the UI.
- **Prompt-injection aware.** Candidate answers are wrapped and treated as data.
- **No error leaks.** Real errors are logged server-side; users get a clean message.
- **Graceful degradation.** No mic or non-Chrome browser → typing works. Scanned PDF →
  paste text. AI failure → "Try again" button.

## Stack
Next.js (App Router, TypeScript) · any OpenAI-compatible LLM with JSON mode ·
Web Speech API (speech-to-text) · speechSynthesis (text-to-speech) · unpdf · html-to-image.

## Run locally
```bash
npm install
cp .env.example .env.local   # add LLM_API_KEY
npm run dev                  # open http://localhost:3000 in Chrome
```
Click **Use a sample resume** to try it without your own resume.

## Deploy
Push to GitHub → import in Vercel → add `LLM_API_KEY` (and optionally
`LLM_BASE_URL`, `LLM_MODEL`) as environment variables.

## Next steps
Rate limiting, company-specific interviewer modes, job-description matching,
progress tracking across sessions.
