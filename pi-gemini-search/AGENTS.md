# pi-gemini-search — project instructions

## What this package is

A pi extension that registers two tools the LLM can call autonomously for
fresh web information:

- `web_search`  — quick fact-check / verification (short answer)
- `web_research` — complex, multi-faceted topics (long, structured answer)

Both are backed by the Gemini API with Google Search grounding + `url_context`.
The search/reading happens inside the tool; only a synthesized answer + source
URLs enter the main conversation. That is the whole point: keep context lean.

## When to touch the extension vs. leave it alone

The extension is a single file (`extensions/gemini-search.ts`). It is small
and readable on purpose. Prefer editing it directly over adding abstraction.
Don't add config files, don't add frameworks.

## Models & cost behavior

Two models are used and must be kept in sync with the `detail` tiers:

- short  → `gemini-3.1-flash-lite` (cheap, fast)
- long   → `gemini-3.5-flash`

Requests try the **Flex** service tier first (cheaper, but slow / sheddable),
then fall back to the standard tier on timeout. Do not remove the Flex-first
strategy without a reason — it roughly halves cost. Do not change model names
without verifying they exist in the Gemini API.

## API key

Resolved from `GEMINI_API_KEY` env var, then `~/.pi/agent/auth.json` →
`{ "gemini": { "key": "..." } }`. Keep both resolution paths working — users
rely on both.

## Source URL handling

Gemini returns `vertexaisearch.cloud.google.com` redirect links. These are
resolved to pure destination URLs via the 302 `location` header (no body
download), best-effort with a bounded timeout. Preserve this — clean source
links in context is a feature.

## Git workflow: always use feature branches

Never commit or push directly to `main`. The installed permission gate blocks
direct pushes to `main` for a reason — respect it.

- For any change, create a feature branch first (e.g. `feat/...`,
  `fix/...`, `release/...`, `chore/...`).
- Push the feature branch, open a PR to `main`.
- Land changes via PR merge, not direct pushes to `main`.

## Publishing: you can do it

You are authorized to publish this package to npm yourself (`npm publish`).
It is part of finishing a release — do it without asking. When cutting a
release:

1. Bump `version` in `package.json`.
2. Update the pinned version in `README.md` (the `pi install ...@vX.Y.Z` line).
3. Merge the release PR to `main`.
4. Tag the merged commit: `git tag vX.Y.Z && git push origin vX.Y.Z`
   (push the tag — it is NOT a push of code to `main`).
5. Publish to npm from the merged `main`: `npm publish`.

Keep the git tag and the npm release in sync.

## What this package is

A pi extension that registers two tools the LLM can call autonomously for
fresh web information:

- `web_search`  — quick fact-check / verification (short answer)
- `web_research` — complex, multi-faceted topics (long, structured answer)

Both tools support **two modes**:

### Mode 1: Native Google Gemini API (default)
Backed by the Gemini API with Google Search grounding + `url_context`.
The search/reading happens inside the tool; only a synthesized answer + source
URLs enter the main conversation. That is the whole point: keep context lean.

### Mode 2: OpenAI-compatible (set GEMINI_OPENAI_BASE_URL to enable)
Uses an OpenAI-compatible endpoint (e.g. one-api, new-api) with `-search`
suffix models (like `gemini-2.5-flash-search`) that have Google Search
grounding built in. The search context stays inside the model — only the
synthesized answer enters the main conversation.

## When to touch the extension vs. leave it alone

The extension is a single file (`extensions/gemini-search.ts`). It is small
and readable on purpose. Prefer editing it directly over adding abstraction.
Don't add config files, don't add frameworks.

## Mode detection

The extension auto-detects which mode to use:
- If `GEMINI_OPENAI_BASE_URL` is set → **OpenAI-compatible mode**
- Otherwise → **Native Google Gemini API mode**

## Models & cost behavior

### Native mode
Two models are used and must be kept in sync with the `detail` tiers:

- short  → `gemini-3.1-flash-lite` (cheap, fast)
- long   → `gemini-3.5-flash`

Requests try the **Flex** service tier first (cheaper, but slow / sheddable),
then fall back to the standard tier on timeout. Do not remove the Flex-first
strategy without a reason — it roughly halves cost. Do not change model names
without verifying they exist in the Gemini API.

### OpenAI-compatible mode
Models configured via env vars (with sensible defaults):

- short  → `GEMINI_OPENAI_SHORT_MODEL` (default: `gemini-2.5-flash-search`)
- long   → `GEMINI_OPENAI_LONG_MODEL`  (default: `gemini-2.5-pro-search`)

Use `-search` suffix models so Google Search grounding is built into the
response.

## API key

### Native mode
Resolved from `GEMINI_API_KEY` env var, then `~/.pi/agent/auth.json` →
`{ "gemini": { "key": "..." } }`. Keep both resolution paths working — users
rely on both.

### OpenAI-compatible mode
Resolved from:
1. `GEMINI_OPENAI_KEY` env var (falls back to `GEMINI_API_KEY`)
2. `~/.pi/agent/auth.json` → `{ "gemini_openai": { "key": "...", "baseUrl": "..." } }`

## Source URL handling

### Native mode
Gemini returns `vertexaisearch.cloud.google.com` redirect links. These are
resolved to pure destination URLs via the 302 `location` header (no body
download), best-effort with a bounded timeout. Preserve this — clean source
links in context is a feature.

### OpenAI-compatible mode
Search grounding is handled internally by the model (via `-search` suffix).
Source URLs are embedded in the answer text when the model includes them.
