const BASE = "http://localhost:5000/api/v1";
let pass = 0,
  fail = 0;
const check = (name, ok, extra = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} ${ok ? "" : extra}`);
};
const post = (path, body, token) =>
  fetch(BASE + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });

(async () => {
  const login = await (
    await post("/auth/login", {
      email: "test@example.com",
      password: "password123",
    })
  ).json();
  const token = login.accessToken ?? login.data?.accessToken;
  check("login works", !!token, JSON.stringify(login).slice(0, 200));

  let r = await post("/ai/search", { query: "hall" });
  check("no token -> 401", r.status === 401, r.status);

  r = await post("/ai/search", { query: "x" }, token);
  check("too short query -> 400", r.status === 400, r.status);

  r = await post(
    "/ai/search",
    { query: "hall for 200 people under 50000 rupees", evil: 1 },
    token,
  );
  check("unknown field rejected (strict) -> 400", r.status === 400, r.status);

  r = await post(
    "/ai/search",
    { query: "a hall for 200 people in Calicut under 50000 rupees" },
    token,
  );
  let b = await r.json();
  check("search -> 200", r.status === 200, JSON.stringify(b).slice(0, 200));
  check(
    "extracted min_capacity 200",
    b.filters?.min_capacity === 200,
    JSON.stringify(b.filters),
  );
  check(
    "extracted max_price 50000",
    b.filters?.max_price === 50000,
    JSON.stringify(b.filters),
  );
  check("venues is an array", Array.isArray(b.venues));

  r = await post(
    "/ai/search",
    { query: "venue for 100 guests next Saturday" },
    token,
  );
  b = await r.json();
  const d = b.filters?.date;
  check(
    '"next Saturday" resolves to a real Saturday',
    !!d && new Date(d).getUTCDay() === 6,
    JSON.stringify(b.filters),
  );

  r = await post(
    "/ai/chat",
    {
      messages: [
        {
          role: "user",
          content:
            "Find me a venue for 100 guests and tell me the cheapest one",
        },
      ],
    },
    token,
  );
  b = await r.json();
  check("chat -> 200", r.status === 200, JSON.stringify(b).slice(0, 200));
  check(
    "chat used search_venues tool",
    b.trace?.some((t) => t.tool === "search_venues" && t.ok),
    JSON.stringify(b.trace),
  );
  check(
    "chat returned reply text",
    typeof b.reply === "string" && b.reply.length > 0,
  );

  r = await post(
    "/ai/chat",
    { messages: [{ role: "assistant", content: "hi" }] },
    token,
  );
  check("last message must be user -> 400", r.status === 400, r.status);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})();
