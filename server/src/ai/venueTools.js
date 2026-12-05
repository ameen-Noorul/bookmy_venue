const { z } = require("zod");
const prisma = require("../db/prismaClient");
const { calculateBookingAmounts } = require("../utils/pricing");
const logger = require("../utils/logger");

// ADJUST from your enums (see the Select-String command)
const ACTIVE = "ACTIVE"; // VenueStatus that means listed and bookable
const NON_BLOCKING = ["CANCELLED"]; // BookingStatus values that do NOT occupy the date

const SELECT = {
  id: true,
  name: true,
  city: true,
  capacity: true,
  pricePerDay: true,
};
const norm = (v) => ({
  id: v.id,
  name: v.name,
  city: v.city,
  capacity: v.capacity,
  price_per_day_inr: Number(v.pricePerDay), // Prisma Decimal -> number
});

// ---------- schemas (tool input is untrusted: always validate) ----------
const dateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
  .refine(
    (val) => {
      const d = new Date(val);
      return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
    },
    { message: "Invalid calendar date" },
  );
const filtersSchema = z.object({
  city: z.string().max(80).nullish(),
  min_capacity: z.number().int().positive().max(100000).nullish(),
  max_price: z.number().positive().nullish(),
  date: dateStr.nullish(),
});
const getVenueSchema = z.object({ venue_id: z.string().min(1).max(100) });
const availabilitySchema = z.object({
  venue_id: z.string().min(1).max(100),
  date: dateStr,
});
const proposeBookingSchema = z
  .object({
    venueId: z.string().min(1).max(100),
    date: dateStr,
    guests: z.number().int().positive().max(100000),
  })
  .refine((data) => new Date(data.date) > new Date(), {
    message: "eventDate must be in the future",
    path: ["date"],
  });

const FILTER_PROPS = {
  city: {
    type: "string",
    description: "City or area name, as the user said it",
  },
  min_capacity: { type: "integer", description: "Minimum guest capacity" },
  max_price: { type: "number", description: "Maximum price per day in INR" },
  date: {
    type: "string",
    description:
      "Event date, YYYY-MM-DD. Only venues free on this date are returned.",
  },
};

// ---------- tool definitions sent to the model ----------
const TOOLS = [
  {
    name: "search_venues",
    description:
      "Search active venues. Returns up to 10 cheapest matches. Omit any filter the user did not mention.",
    input_schema: { type: "object", properties: FILTER_PROPS },
  },
  {
    name: "get_venue",
    description: "Get details of one venue by id.",
    input_schema: {
      type: "object",
      properties: { venue_id: { type: "string" } },
      required: ["venue_id"],
    },
  },
  {
    name: "check_availability",
    description: "Check whether one venue is free on a given date.",
    input_schema: {
      type: "object",
      properties: { venue_id: { type: "string" }, date: FILTER_PROPS.date },
      required: ["venue_id", "date"],
    },
  },
  {
    name: "propose_booking",
    description:
      "Propose a booking for a venue on a date for a given number of guests. Returns price and availability without creating a database booking.",
    input_schema: {
      type: "object",
      properties: {
        venueId: { type: "string", description: "Venue ID" },
        date: FILTER_PROPS.date,
        guests: { type: "integer", description: "Number of guests" },
      },
      required: ["venueId", "date", "guests"],
    },
  },
];

// A venue is free on date d if: no live booking covers d (multi-day aware) AND the owner has not blocked d.
function freeOn(date) {
  const d = new Date(date); // YYYY-MM-DD parses as UTC midnight, matching @db.Date
  return {
    bookings: {
      none: {
        eventDate: { lte: d },
        eventEndDate: { gte: d },
        status: { notIn: NON_BLOCKING },
      },
    },
    availability: { none: { blockedDate: d } },
  };
}

// ---------- implementations (read-only) ----------
async function searchVenues(raw) {
  const f = filtersSchema.parse(raw);
  const where = { status: ACTIVE };
  if (f.city) where.city = { contains: f.city, mode: "insensitive" };
  if (f.min_capacity) where.capacity = { gte: f.min_capacity };
  if (f.max_price) where.pricePerDay = { lte: f.max_price };
  if (f.date) Object.assign(where, freeOn(f.date));
  const rows = await prisma.venue.findMany({
    where,
    select: SELECT,
    orderBy: { pricePerDay: "asc" },
    take: 10,
  });
  return { count: rows.length, venues: rows.map(norm) };
}

async function getVenue(raw) {
  const { venue_id } = getVenueSchema.parse(raw);
  const v = await prisma.venue.findFirst({
    where: { id: venue_id, status: ACTIVE },
    select: SELECT,
  });
  return v ? norm(v) : { found: false };
}

async function checkAvailability(raw) {
  const { venue_id, date } = availabilitySchema.parse(raw);
  const n = await prisma.venue.count({
    where: { id: venue_id, status: ACTIVE, ...freeOn(date) },
  });
  return { venue_id, date, available: n === 1 };
}

async function proposeBooking(raw) {
  try {
    const { venueId, date, guests } = proposeBookingSchema.parse(raw);

    const venue = await prisma.venue.findFirst({
      where: { id: venueId, status: ACTIVE },
      select: { id: true, name: true, capacity: true, pricePerDay: true },
    });
    if (!venue) {
      return { error: "Venue not found" };
    }

    if (guests > venue.capacity) {
      return {
        error: `Guest count ${guests} exceeds venue capacity ${venue.capacity}`,
      };
    }

    const n = await prisma.venue.count({
      where: { id: venueId, status: ACTIVE, ...freeOn(date) },
    });
    if (n !== 1) {
      return { error: "Venue is not available on this date" };
    }

    const pricePerDay = Number(venue.pricePerDay);
    const eventDate = new Date(date);
    const eventEndDate = new Date(date);
    const { totalAmount } = calculateBookingAmounts(
      pricePerDay,
      eventDate,
      eventEndDate,
    );

    return {
      venueId: venue.id,
      venueName: venue.name,
      date,
      eventDate: date,
      eventEndDate: date,
      guests,
      guestCount: guests,
      eventType: "Event",
      totalPrice: totalAmount,
      available: true,
    };
  } catch (e) {
    if (e instanceof z.ZodError) {
      return { error: e.issues?.[0]?.message ?? "Invalid input" };
    }
    logger.error(e);
    return { error: "Could not check this booking right now" };
  }
}

const EXECUTORS = {
  search_venues: searchVenues,
  get_venue: getVenue,
  check_availability: checkAvailability,
  propose_booking: proposeBooking,
};

async function executeTool(name, input) {
  const fn = EXECUTORS[name];
  if (!fn) throw new Error(`Unknown tool: ${name}`);
  return fn(input);
}

module.exports = {
  TOOLS,
  FILTER_PROPS,
  filtersSchema,
  searchVenues,
  proposeBooking,
  executeTool,
};
