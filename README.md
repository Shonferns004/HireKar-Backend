# Backend Overview

This backend powers the HireKar job lifecycle: booking, scheduling, worker matching, offer handling, assignment, and recovery after restarts.

## Assignment Algorithm

The worker assignment flow is event-driven and sequential.

1. A job is created.
2. The backend decides whether that job should start in `SEARCHING` or remain in `SCHEDULED`.
3. When a job enters `SEARCHING`, the dispatch engine picks it up.
4. The dispatcher asks the database for nearby eligible workers using the `nearby_workers` RPC.
5. Workers are offered the job one at a time.
6. Each offer is stored in `job_offers`, and the worker is temporarily moved to `RESERVED`.
7. The system waits 12 seconds for a response.
8. If the worker accepts, the offer listener finalizes the assignment.
9. If the worker does not accept, the offer is marked `TIMED_OUT`, the worker returns to `IDLE`, and the next candidate is tried.
10. If nobody accepts, the job remains unresolved until another dispatch or recovery cycle runs.

Why it is sequential instead of broadcast-to-all:

- avoids double acceptance races
- reduces worker spam
- keeps state changes easier to reason about
- leaves an audit trail for each offer and timeout

## Main Components

### Dispatch Engine

File: `src/nexus/dispatchEngine.js`

This starts the realtime listeners that drive matching:

- `startJobListener()`
- `startOfferListener()`

### Job Listener

File: `src/nexus/jobListener.js`

This listens for jobs that need worker search.

- New `SEARCHING` jobs are dispatched immediately.
- Jobs updated into `SEARCHING` are also dispatched.

### Dispatcher

File: `src/nexus/dispatcher.js`

This contains the core assignment loop.

Important checks:

- re-fetches the job first to make sure it still needs a worker
- skips jobs that are no longer `SEARCHING`
- skips scheduled jobs that are not due yet
- queries nearby workers within a 6 km radius for the requested service type

Offer flow:

- create a `job_offers` row
- mark the worker as `RESERVED`
- wait 12 seconds
- inspect the latest offer response
- if accepted, stop
- if not accepted, mark timeout and restore worker availability

### Offer Listener

File: `src/nexus/offerListener.js`

This listens for accepted offers.

When a worker accepts:

- the job is checked again to confirm it is still `SEARCHING`
- the job is updated with worker details
- the job status becomes `ASSIGNED`
- the worker is marked as on a job
- the worker state becomes `EN_ROUTE`

That second job check is the main protection against duplicate assignment races.

### Recovery

File: `src/nexus/recovery.js`

This runs on server startup and repairs in-flight state.

- `SEARCHING` jobs are dispatched again
- due `SCHEDULED` jobs are activated and dispatched

This matters because hosts can restart and in-memory timers are not permanent.

### Scheduled Job Activation

Files:

- `src/utils/jobScheduling.js`
- `src/utils/scheduledJobTimers.js`

Scheduled jobs are stored as `SCHEDULED` until their due time.

At activation time:

- the job status changes to `SEARCHING`
- `search_started_at` is set
- the normal dispatcher takes over

There is both a timer-based activation path and a recovery path, so scheduled jobs still work even if the server restarts.

## State Flow

### Job states

A common lifecycle is:

- `SCHEDULED`
- `SEARCHING`
- `ASSIGNED`
- `ARRIVED`
- `IN_PROGRESS`
- `COMPLETED`

Other terminal states include:

- `CANCELLED_BY_USER`
- `CANCELLED_BY_WORKER`
- `AUTO_CANCELLED`
- `EXPIRED`

### Worker availability states

The dispatch flow uses worker availability states such as:

- `IDLE`
- `RESERVED`
- `EN_ROUTE`

This helps prevent one worker from being offered too many jobs at the same time.

## Startup Sequence

After the Fastify server starts in `app.js`, the backend:

1. registers routes
2. starts the dispatch engine
3. schedules cleanup jobs
4. restores pending scheduled timers
5. recovers unfinished searchable or due scheduled jobs

That sequence is what makes the system resilient after restarts.

## Health Endpoint

The backend exposes:

- `GET /health`

This is useful for uptime checks and keepalive pings from external schedulers.
