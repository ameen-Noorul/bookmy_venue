# TASK-002 - Chat UI, conversation history, usage log

## Goal
A chat panel in the browser that keeps conversation history, shows which tools the AI called, and a
server-side log of latency and token usage per AI request.

## Files to create or edit (touch nothing else)
1. `server/src/ai/usageLog.js` (NEW)
2. `server/src/ai/ai.routes.js` (EDIT)
3. `client/src/components/AiChat.jsx` (NEW)
4. `client/src/App.jsx` (EDIT: render `<AiChat />` once)
5. `server/test-ai.js` (EDIT: add 3 checks)

## 1. usageLog.js
- In-memory ring buffer holding the last 200 entries.
- `record(entry)`: stores `{ at: ISO string, route, userId, ok, ms, steps, input_tokens, output_tokens }`
  and prints one line: `[ai-usage] <route> user=<id> <ms>ms steps=<n> in=<n> out=<n> ok=<bool>`.
- `summary()`: returns `{ total, failed, avg_ms, avg_input_tokens, avg_output_tokens, recent }`.
  Averages are over successful entries only (0 if none). `recent` = newest 10 first.
- Export `{ record, summary }`.

## 2. ai.routes.js changes
- Wrap each handler so that it measures time and calls `usageLog.record` on BOTH success and failure
  (failure: ok=false, tokens 0).
- Success responses keep their current fields and add `latency_ms` (number).
- userId comes from the authenticated user object. Read `server/src/middleware/authenticate.js` to see
  where the user id is stored; fall back to the string 'unknown'.
- Add `GET /stats` (still behind authentication) that returns `usageLog.summary()`.
  When `process.env.NODE_ENV === 'production'` respond 404 `{ error: { code: 'NOT_FOUND' } }`.
- Do not change validation, rate limiting, or existing error mapping.

## 3. AiChat.jsx
- Floating button "Ask VenueAI" bottom-right. Click opens a 380x520 panel; Close hides it.
- State: `messages` (array of `{ role, content, trace?, ms? }`), `input`, `loading`, `error`.
- On submit: append the user message, then POST `/ai/chat` with
  `{ messages: last 20 messages mapped to { role, content } only }` using the existing axios instance
  in `client/src/lib/api.js` (check how it is exported).
- On success append `{ role: 'assistant', content: reply, trace, ms: latency_ms }`.
- On failure show `error.response.data.error.message` or "Something went wrong"; do not append a message.
- Disable Send while loading or when input is empty. Input maxLength 2000.
- Under each assistant message, a collapsed `<details>` summarizing the tool trace:
  "N tool call(s), Xms" and one line per call: `ok|failed tool(input) ms`.
- A "Clear" button empties the history. Auto-scroll to the newest message. Inline styles only.

## 4. App.jsx
- Import and render `<AiChat />` once at the top level. No other change.

## 5. test-ai.js - add before the final summary log
a) Multi-turn: messages = [user "Find me venues for 100 guests", assistant "I found a few venues for 100 guests.",
   user "Which of those is the cheapest? Search again if you need to."] -> status 200 and non-empty `reply`.
b) The response from (a) contains `latency_ms` of type number.
c) `GET /ai/stats` with the auth token -> 200 and `total > 0`.

## API contract (unchanged apart from latency_ms)
POST /api/v1/ai/chat -> `{ reply, trace: [{tool,input,ok,ms,error?}], usage: {input_tokens,output_tokens}, steps, latency_ms }`

## Acceptance
- `node test-ai.js` prints `16 passed, 0 failed`.
- Manual: in the browser, ask "Find venues for 100 guests", then "which is the cheapest?"; the second
  answer must make sense using the first (history works).
- No new dependencies.

## Out of scope
Streaming, saving chats to the database, markdown rendering, styling beyond inline styles.
