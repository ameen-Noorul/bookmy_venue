# VenueAI - plan and decisions (owned by Claude the architect)

Goal: AI layer on Book My Venue that proves six skills: structured output, tool calling, RAG, evals,
production concerns (cost, latency, queues), security (prompt injection, permissions).

## Decisions (do not change without asking Claude)
- D1. Provider is Gemini free tier. Isolated in `server/src/ai/client.js` so it can be swapped in one file.
- D2. Model name comes from `AI_MODEL` in `.env`. Never hardcode it elsewhere.
- D3. The model never touches the database. It can only request tools; the server validates and runs them.
- D4. Tools are read-only until the booking task. The AI proposes, the user confirms, existing RBAC and the
  overlap constraint stay the authority. The AI can never book by itself.
- D5. Chat API is stateless: the client sends the last 20 messages each turn (role + content only).
- D6. RAG uses pgvector inside the existing Postgres container. No separate vector database.
- D7. Everything must run on free tiers. No paid services.
- D8. Every feature ships with an automated test. A task is done only when tests pass.

## Roadmap
| Task | Scope | Status |
|---|---|---|
| 001 | NL search + tool loop, `test-ai.js` | DONE (13/13) |
| 002 | Chat UI + usage log + stats endpoint | TODO |
| 003 | RAG: pgvector, embeddings, citations | TODO |
| 004 | Booking tool with user confirmation | TODO |
| 005 | Queue, streaming, cache, injection tests | TODO |
| 006 | Eval suite in CI, MCP server, README | TODO |
