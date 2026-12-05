const BASE = "http://localhost:5000/api/v1";
const { executeTool } = require("./src/ai/venueTools");
const prisma = require("./src/db/prismaClient");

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
    { messages: [{ role: "assistant", content: "hi" }] },
    token,
  );
  check("last message must be user -> 400", r.status === 400, r.status);

  // Test propose_booking directly via tool executor (no Gemini call), comparing booking count before/after
  const venue = await prisma.venue.findFirst({ where: { status: "ACTIVE" } });
  const vId = venue?.id;

  if (vId) {
    const futureDate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    // 1. Proposal returned for a valid request, no DB booking row created
    const countBefore = await prisma.booking.count();
    const propRes = await executeTool("propose_booking", {
      venueId: vId,
      date: futureDate,
      guests: 10,
    });
    const countAfter = await prisma.booking.count();

    check(
      "proposal returned for a valid request via direct tool executor",
      propRes &&
        propRes.venueId === vId &&
        propRes.available === true &&
        typeof propRes.totalPrice === "number",
      JSON.stringify(propRes),
    );
    check(
      "no DB booking row created (count unchanged)",
      countBefore === countAfter,
      `before: ${countBefore}, after: ${countAfter}`,
    );

    // 2. Past date rejected
    const pastRes = await executeTool("propose_booking", {
      venueId: vId,
      date: "2020-01-01",
      guests: 10,
    });
    check(
      "past date rejected returns error object",
      pastRes && !!pastRes.error,
      JSON.stringify(pastRes),
    );

    // 3. Unavailable / booked date gives error object and no DB row
    const bookedDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    let testBookingId = null;
    try {
      const user = await prisma.user.findFirst();
      const testBooking = await prisma.booking.create({
        data: {
          venueId: vId,
          userId: user.id,
          eventDate: new Date(bookedDate),
          eventEndDate: new Date(bookedDate),
          eventType: "Test Event",
          guestCount: 10,
          totalAmount: 1000,
          platformFee: 100,
          ownerAmount: 900,
          status: "CONFIRMED",
          policySnapshot: {},
        },
      });
      testBookingId = testBooking.id;

      const unavailRes = await executeTool("propose_booking", {
        venueId: vId,
        date: bookedDate,
        guests: 10,
      });
      check(
        "unavailable (booked) date gives error object",
        unavailRes && !!unavailRes.error,
        JSON.stringify(unavailRes),
      );
    } finally {
      if (testBookingId) {
        await prisma.booking
          .delete({ where: { id: testBookingId } })
          .catch(() => {});
      }
    }

    // 4. Guests above venue capacity returns an error
    const overCapacityRes = await executeTool("propose_booking", {
      venueId: vId,
      date: futureDate,
      guests: (venue.capacity || 100) + 100,
    });
    check(
      "guests above capacity returns error object",
      overCapacityRes && !!overCapacityRes.error,
      JSON.stringify(overCapacityRes),
    );
  }

  // 4. At most one real chat test
  let chatRes = await post(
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
  let chatBody = await chatRes.json();
  check(
    "at most one real chat test -> 200",
    chatRes.status === 200,
    JSON.stringify(chatBody).slice(0, 200),
  );
  check(
    "chat used search_venues tool",
    chatBody.trace?.some((t) => t.tool === "search_venues" && t.ok),
    JSON.stringify(chatBody.trace),
  );
  check(
    "chat returned reply text",
    typeof chatBody.reply === "string" && chatBody.reply.length > 0,
  );
  check("chat returned venues array", Array.isArray(chatBody.venues));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
  await prisma.$disconnect();
})();
