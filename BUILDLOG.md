# BUILDLOG

How AI was used to build this project: where it helped, where it was wrong, and what I changed. The AI tool was Claude
Code, used in the terminal on this repository.

## How I worked with it

- I wrote my own design first (tables, plans, idempotency key, 429 vs 402, pricing constants in config) and asked the AI
  to check my reasoning and point out mistakes before any code was written.
- I built one phase at a time on its own branch and reviewed each piece before it was committed. Each commit is one
  piece.
- I ran the database and infrastructure commands myself (Docker, migrations, `.env`, Stripe CLI) and pasted the output
  back when something failed.
- For each file, I asked the AI to explain what the code does and why, until I could explain it myself.

## Where AI helped

| Area            | What it did                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design review   | Pointed out that token counts must be nested (cached ⊂ input, reasoning ⊂ output) to avoid double billing, and that the quota check and insert must be one locked step or concurrent requests pass the limit together. |
| Money unit      | Showed that micro-dollars can't hold the cached-input rate ($0.25 per 1M tokens = 0.25 µ$ per token), so money is stored in integer nano-dollars and rounded to cents only for display.                                |
| Concurrency     | Suggested the per-tenant `SELECT … FOR UPDATE` lock, and helped write the evidence run that fires 10 identical and 5 boundary requests in parallel.                                                                    |
| Stripe webhooks | Explained why the signature has to be checked against the raw body (so the webhook route is mounted before `express.json()`), and the queue table + `SKIP LOCKED` worker with retries.                                 |
| Documentation   | Drafted the PRD/TRD (kept local), README, EVIDENCE transcripts and this log from the session.                                                                                                                          |

## Where AI was wrong, or I changed what it did

| What happened                                                                                                                                           | What I did                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| The first schema it wrote had a teaching comment on nearly every column.                                                                                | Rejected it and asked for code without unnecessary comments; explanations go in the conversation instead.                                   |
| The README said Node 20.12+, but `--env-file-if-exists` (used by the scripts) needs Node 22.9+.                                                         | Caught when checking the setup; corrected to 22.9+.                                                                                         |
| `pnpm db:migrate` kept failing. The real cause was another project's Postgres container already holding port 5432, so the app reached the wrong server. | Moved this project's database to host port 5433. I first wrote the mapping as `5433:5433`; it is `5433:5432` (host:container).              |
| My curl to `/usage` returned a 404 in a different error format: another local API was already on port 3000.                                             | Ran this API on 3001 through my local `.env`. The documented default stays 3000.                                                            |
| `stripe listen` failed with "must specify events".                                                                                                      | Added `--events checkout.session.completed,customer.subscription.updated,customer.subscription.deleted`.                                    |
| It started installing the Stripe SDK when I wanted to do the Stripe phase myself.                                                                       | Stopped it, did the Stripe dashboard, CLI and `.env` setup myself, then asked it for specific steps.                                        |
| It proposed simplifying the seed script's `try/catch`.                                                                                                  | Kept my version.                                                                                                                            |
| Stored responses are `jsonb`, so replayed responses come back with keys in a different order. It proposed switching to `json`.                          | Kept `jsonb` (the values are identical) and listed it as a limitation instead of changing the schema.                                       |
| Its first worker let a late event from an old, canceled subscription overwrite a tenant's newer subscription.                                           | It flagged this itself after writing it; I had it fixed: the upsert only replaces a different subscription when the incoming one is active. |

## What I can explain myself

- Why the same `Idempotency-Key` gives one row even with 10 parallel requests (row lock + unique constraint).
- Why the boundary request at exactly 1,000 calls is allowed and the next one gets `429` (`used + requested ≤ limit`).
- How a request's cost is calculated and why the categories can't simply be added.
- Why a forged webhook gets `400`, and why a replayed event id is stored once and processed once.
