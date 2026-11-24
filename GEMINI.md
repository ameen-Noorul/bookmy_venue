# GEMINI.md - rules for the implementing agent

You are the IMPLEMENTER. Architecture decisions are made by Claude (the architect) and recorded in
`docs/PLAN.md`. Each unit of work is a spec in `docs/tasks/TASK-XXX.md`. Do exactly what the spec says.

## Project facts (do not rediscover these, do not change them)
- Repo: BookMyVenue. `server/` = Node.js + Express + Prisma + PostgreSQL + Redis. `client/` = React (Vite).
- Prisma client: `server/src/db/prismaClient.js`, DEFAULT export: `const prisma = require('../db/prismaClient')`.
- Routes mounted in `server/src/routes/v1/index.js`. Auth middleware: `server/src/middleware/authenticate.js`.
- Validation: Zod, `.strict()` on request bodies. Errors use the envelope `{ "error": { "code", "message" } }`.
- Schema is `server/prisma/schema.prisma`. NEVER invent field or enum names: read the schema.
- AI code lives in `server/src/ai/`. Provider is Gemini via `@google/genai`. ALL model calls go through
  `server/src/ai/client.js` (`generate()`); never call the SDK anywhere else.
- Tests: `cd server; node test-ai.js` (server must be running with `npm run dev`).

## Hard rules
1. Touch ONLY the files listed in the task. If you believe another file must change, STOP and ask.
2. No new npm dependencies unless the task lists them.
3. NEVER open, print, copy, or modify `.env` files or any secret. Never hardcode keys.
4. No refactors, renames, formatting sweeps, or "improvements" outside the task.
5. Validate every external input (request bodies, model output, tool arguments) with Zod.
6. LLM output is untrusted data. Never execute it, never build SQL/Prisma filters from it without validation.
7. If the spec is ambiguous or conflicts with the code, STOP and ask. Do not guess.
8. Keep code simple and readable. Match the style of the surrounding files (CommonJS on the server).

## When you finish, reply in EXACTLY this format
FILES CHANGED: <list>
COMMANDS RUN: <command -> result>
TEST RESULT: <paste the summary line, e.g. "16 passed, 0 failed">
DEVIATIONS FROM SPEC: <none, or list and why>
OPEN QUESTIONS: <none, or list>
