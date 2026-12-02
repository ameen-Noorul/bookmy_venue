# BookMyVenue

A full-stack venue booking platform for halls, lawns and banquets across Kerala. Built to explore real backend engineering problems — concurrency, distributed state, background processing, real-time communication and production deployment — beyond basic CRUD.

**Live Demo:** https://bookmy-venue.onrender.com  
**GitHub:** https://github.com/ameen-Noorul/bookmy_venue

> Hosted on Render's free tier. The first request after inactivity may take around a minute while the service wakes up.

## Demo Accounts

| Role        | Email                | Password    |
| ----------- | -------------------- | ----------- |
| Customer    | customer@example.com | password123 |
| Venue Owner | owner@example.com    | password123 |

These are shared demonstration accounts. Please don't store personal information or use real payment details.

**Payment status:** Payments are not integrated yet. Available dates can currently be booked instantly without payment.

## Screenshots

### Home page

![BookMyVenue home page](docs/screenshots/home.png)

### Venue details

![Venue details](docs/screenshots/venue.png)

### Customer bookings

![My bookings](docs/screenshots/bookings.png)

### Booking conflict protection

![Booking conflict](docs/screenshots/conflict.png)

### Venue owner dashboard

![Owner dashboard](docs/screenshots/owner.png)

## Tech Stack

- **Frontend:** React, Vite
- **Backend:** Node.js, Express
- **Database:** PostgreSQL (Neon), Prisma ORM
- **Shared state and caching:** Redis
- **Background processing:** BullMQ
- **Real-time communication:** Socket.IO
- **Deployment:** Render
- **Additional infrastructure:** Docker, Docker Compose, GitHub Actions and PgBouncer in the local development setup

## Key Engineering Decisions

Most of the effort on this project went into solving backend engineering problems rather than simply adding features.

### 1. Database-level booking concurrency protection

Two users could previously book overlapping dates for the same venue if their requests arrived close together.

Instead of relying only on application-level checks or locks, this was addressed with a PostgreSQL `EXCLUDE` constraint on a `daterange`.

The database enforces the booking conflict rule, preventing overlapping bookings even when concurrent requests reach the server.

The live deployment has been tested with two different customer accounts. The second booking attempt returns HTTP `409 Conflict`.

### 2. Distributed idempotency with Redis

The original idempotency-key check used an in-memory object. This is unreliable across multiple server processes.

Moved the idempotency mechanism to Redis using atomic `SET NX`, allowing duplicate requests to be handled safely across application instances.

### 3. Query optimization using EXPLAIN ANALYZE

Seeded the database with approximately 130,000 realistic booking rows and used `EXPLAIN ANALYZE` to investigate user-booking lookups.

The original query performed a sequential scan of the table.

Added a targeted index and measured the improvement:

**95 ms → 17 ms**

The improvement was verified through before-and-after query execution plans.

### 4. Connection pooling

Configured PgBouncer in transaction-pooling mode in the local infrastructure setup to investigate and manage PostgreSQL connection limits as application traffic grows.

### 5. Background jobs with BullMQ

Integrated Redis-backed BullMQ for asynchronous processing.

The deployed worker processes owner-booking notification jobs. Successful job completion has been verified in Render application logs.

### 6. Real-time owner notifications

Integrated Socket.IO to deliver booking notifications to venue owners.

Verified on the deployed application: when a customer makes a booking, the owner's notification bell updates without manually refreshing the page.

### 7. Authentication and role-based access

Implemented JWT-based authentication with an HttpOnly refresh cookie and role-based access for customers, venue owners and administrators.

The refresh flow has been tested on the live deployment, including automatic access-token renewal after deleting the stored access token.

### 8. Deployment and operational checks

Deployed the application using Render, with PostgreSQL hosted on Neon and Redis-backed background processing.

Added a health endpoint, structured request logging, production environment configuration and UptimeRobot availability monitoring.

## CI/CD

GitHub Actions runs the following checks on pushes and pull requests targeting `main`:

- Backend dependency installation and Prisma client generation.
- Database migrations against a PostgreSQL service.
- Backend pricing unit tests.
- API and worker startup checks.
- Backend integration tests.
- Frontend production build.

The workflow uses PostgreSQL and Redis service containers for its backend checks.

## Infrastructure and Scalability Decisions

Read replicas and sharding were evaluated but deliberately not implemented because the current workload does not justify their operational complexity.

Potential future considerations:

- **Read replicas:** If read traffic consistently saturates the primary database despite indexing and connection pooling.
- **Sharding:** Only if data volume or write throughput exceeds what a single well-indexed PostgreSQL primary can handle.

The goal is to introduce infrastructure complexity only when there is a measurable need.

## Roadmap

- [x] Booking management and role-based access
- [x] PostgreSQL booking conflict protection
- [x] Redis-backed idempotency
- [x] Database query optimization
- [x] Docker and local infrastructure setup
- [x] GitHub Actions CI
- [x] Live deployment
- [x] BullMQ background worker
- [x] Socket.IO real-time owner notifications
- [x] Health endpoint and uptime monitoring
- [ ] Razorpay payment integration and signed webhooks
- [ ] Temporary booking holds and payment expiry handling
- [ ] Prometheus metrics and distributed tracing
- [ ] Load testing and horizontal scaling validation
- [ ] API documentation with OpenAPI/Swagger
- [ ] Further authentication and security hardening

## Getting Started

### Prerequisites

- Node.js 22
- PostgreSQL
- Redis
- npm
- Docker and Docker Compose (optional)

### Clone the repository

```bash
git clone https://github.com/ameen-Noorul/bookmy_venue.git
cd bookmy_venue
```

### Configure environment variables

Configure the backend environment using `server/.env.example` as a reference.

Copy it to `server/.env` and provide the required local database URL, Redis URL, JWT secrets and other application settings.

Never commit real credentials or environment secrets.

### Run the backend

From the repository root:

```bash
cd server
npm install
npx prisma migrate deploy
node prisma/seed.js
npm run dev
```

The seed creates the demo accounts listed above and 10 sample venues.

### Run the frontend

Open another terminal from the repository root:

```bash
cd client
npm install
npm run dev
```

Vite runs the frontend using the development server configuration in the client project. Check the terminal output for the local URL.

Refer to the environment examples and project configuration for any additional local setup requirements.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
