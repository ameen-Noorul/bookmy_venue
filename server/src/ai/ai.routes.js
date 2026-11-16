const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { nlSearch, runAgent } = require('./agent');

const authMod = require('../middleware/authenticate'); // ADJUST if the export differs
const authenticate = authMod.authenticate || authMod;

// Protects your free quota from abuse
router.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false }));
router.use(authenticate);

const searchBody = z.object({ query: z.string().trim().min(3).max(300) }).strict();
const chatBody = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(2000),
  }).strict()).min(1).max(20),
}).strict().refine((b) => b.messages[b.messages.length - 1].role === 'user', 'last message must be from user');

function wrap(handler) {
  return async (req, res, next) => {
    try {
      res.json(await handler(req));
    } catch (err) {
      if (err.name === 'ApiError') { // error thrown by the Gemini SDK
        console.error('[ai] Gemini error', err.status, err.message);
        if (err.status === 429) {
          return res.status(429).json({ error: { code: 'AI_BUSY', message: 'AI is busy, try again in a minute' } });
        }
        return res.status(502).json({ error: { code: 'AI_UNAVAILABLE', message: 'The AI service is unavailable right now' } });
      }
      if (err.statusCode === 422 || err.statusCode === 504) {
        return res.status(err.statusCode).json({ error: { code: 'AI_FAILED', message: err.message } });
      }
      next(err); // ZodError etc. go to your existing error handler
    }
  };
}

router.post('/search', wrap((req) => nlSearch(searchBody.parse(req.body).query)));
router.post('/chat', wrap((req) => runAgent(chatBody.parse(req.body).messages)));

module.exports = router;