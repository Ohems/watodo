# Watodo

[![Sponsored](https://img.shields.io/badge/chilicorn-sponsored-brightgreen.svg?logo=data%3Aimage%2Fpng%3Bbase64%2CiVBORw0KGgoAAAANSUhEUgAAAA4AAAAPCAMAAADjyg5GAAABqlBMVEUAAAAzmTM3pEn%2FSTGhVSY4ZD43STdOXk5lSGAyhz41iz8xkz2HUCWFFhTFFRUzZDvbIB00Zzoyfj9zlHY0ZzmMfY0ydT0zjj92l3qjeR3dNSkoZp4ykEAzjT8ylUBlgj0yiT0ymECkwKjWqAyjuqcghpUykD%2BUQCKoQyAHb%2BgylkAyl0EynkEzmkA0mUA3mj86oUg7oUo8n0k%2FS%2Bw%2Fo0xBnE5BpU9Br0ZKo1ZLmFZOjEhesGljuzllqW50tH14aS14qm17mX9%2Bx4GAgUCEx02JySqOvpSXvI%2BYvp2orqmpzeGrQh%2Bsr6yssa2ttK6v0bKxMBy01bm4zLu5yry7yb29x77BzMPCxsLEzMXFxsXGx8fI3PLJ08vKysrKy8rL2s3MzczOH8LR0dHW19bX19fZ2dna2trc3Nzd3d3d3t3f39%2FgtZTg4ODi4uLj4%2BPlGxLl5eXm5ubnRzPn5%2Bfo6Ojp6enqfmzq6urr6%2Bvt7e3t7u3uDwvugwbu7u7v6Obv8fDz8%2FP09PT2igP29vb4%2BPj6y376%2Bu%2F7%2Bfv9%2Ff39%2Fv3%2BkAH%2FAwf%2FtwD%2F9wCyh1KfAAAAKXRSTlMABQ4VGykqLjVCTVNgdXuHj5Kaq62vt77ExNPX2%2Bju8vX6%2Bvr7%2FP7%2B%2FiiUMfUAAADTSURBVAjXBcFRTsIwHAfgX%2FtvOyjdYDUsRkFjTIwkPvjiOTyX9%2FAIJt7BF570BopEdHOOstHS%2BX0s439RGwnfuB5gSFOZAgDqjQOBivtGkCc7j%2B2e8XNzefWSu%2BsZUD1QfoTq0y6mZsUSvIkRoGYnHu6Yc63pDCjiSNE2kYLdCUAWVmK4zsxzO%2BQQFxNs5b479NHXopkbWX9U3PAwWAVSY%2FpZf1udQ7rfUpQ1CzurDPpwo16Ff2cMWjuFHX9qCV0Y0Ok4Jvh63IABUNnktl%2B6sgP%2BARIxSrT%2FMhLlAAAAAElFTkSuQmCC)](http://spiceprogram.org/)
[![Static Badge](https://img.shields.io/badge/any_text-AI%20assisted-orange?logo=mistralai&logoColor=%23FA520F&label=Mistral)](#ai-use)
[![Tests](https://img.shields.io/github/actions/workflow/status/Ohems/watodo/test.yml?branch=main&label=tests)](https://github.com/Ohems/watodo/actions/workflows/test.yml)

> ⚠️ This project is still under development active development and testing! Not recommended for serious use cases.

Community event and responsibility management tool. Primarily aimed at organizations and communities that employ a large number of volunteers and need to manage volunteer assignments and workload.

[Documentation and hosting guides](https://ohems.github.io/watodo/)

## Tech Stack

- **Backend**: Fastify v5, TypeScript, Kysely + node-pg-migrate, PostgreSQL, Redis
- **Frontend**: React 19, Vite 7, TypeScript, Material-UI v7, React Router v7
- **Tooling**: Biome (lint + format), Vitest (unit tests), Playwright (E2E tests), Node.js 26

## Getting Started

### Prerequisites

- Node.js >= 26.13.1
- Docker (for PostgreSQL and Redis)

### Setup

```bash
# Start databases
npm run docker:up

# Install dependencies
npm install

# Set up environment
cp .env.sample .env

# Start development servers (pending database migrations are applied
# automatically on startup; set AUTO_MIGRATE=false to run them manually
# with `npm run migrate -w backend`)
npm run dev
```

### Local development with object storage (optional)

Attachments and profile pictures need S3-compatible object storage; without it
the attachment features are hidden from the UI. The compose file ships a
single-node [Garage](https://garagehq.deuxfleurs.fr) for local development:

```bash
# Start Garage in addition to PostgreSQL and Redis (config: garage.toml)
docker compose --profile garage up -d watodo-garage

# In .env, point the app at it and pick credentials (access key format:
# "GK" + 32 hex chars, e.g. GK$(openssl rand -hex 16)). The same values are
# passed to Garage as its default access key and bucket. S3_REGION must match
# s3_region in garage.toml ("garage"): the SigV4 credential scope includes the
# region, so a mismatch is rejected with AuthorizationHeaderMalformed.
export S3_ENDPOINT=http://localhost:3900
export S3_REGION=garage
export S3_BUCKET=watodo
export S3_ACCESS_KEY_ID=GK...
export S3_SECRET_ACCESS_KEY=...
export S3_FORCE_PATH_STYLE=true
```

### Run with Docker

A prebuilt image (`ohems/watodo` on Docker Hub, published on each release) with `docker run` or `docker compose` instructions (including the databases) is documented at <https://ohems.github.io/watodo/self-hosting/docker>.

### Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start both backend and frontend dev servers |
| `npm run build` | Build both backend and frontend |
| `npm run test` | Run all tests |
| `npm run test:frontend:e2e:screenshots` | Regenerate the promotional screenshots in `docs/public/screenshots/` (excluded from the normal E2E run; only run when the UI changes) |
| `npm run lint` | Lint all code with Biome |
| `npm run format:write` | Format all code with Biome |
| `npm run check:fix` | Lint + format fix all code |
| `npm run seed:data -w backend` | Generate semi-realistic test data (fresh database only: exactly one user and one organization) |

## Documentation

The documentation site is built with [VitePress](https://vitepress.dev) from the Markdown files in [`docs/`](docs/) and published to GitHub Pages at <https://ohems.github.io/watodo/> (deployed by `.github/workflows/deploy-docs.yml` on pushes to `main`; run it locally with `npm run docs:dev`).

- [Self-hosting guide](https://ohems.github.io/watodo/self-hosting/) - install, configure and run Watodo yourself
- [Organization admin guide](https://ohems.github.io/watodo/admin-guide/) - roles and permissions, teams, sites and rooms, work roles, events, staffing, notifications

For AI assistants, the whole documentation is also served as Markdown following the llms.txt convention: <https://ohems.github.io/watodo/llms.txt> and <https://ohems.github.io/watodo/llms-full.txt>.

Repository-internal documentation:

- [Events](docs/Events.md) - Recurring event series (rrule), occurrences, exceptions, work role slots, and comments
- [Release procedures](RELEASE.md) - Checklist for cutting a new release (version bump, checks, GitHub release, Docker image)

## Project Structure

```
watodo/
├── backend/          # Fastify API server
│   ├── migrations/   # node-pg-migrate database migrations
│   ├── src/
│   │   ├── db/       # Kysely database types
│   │   ├── routes/   # API routes
│   │   ├── services/ # Business logic
│   │   ├── controllers/ # Request handlers
│   │   └── schemas/  # Zod validation schemas
│   └── tests/        # Vitest tests
├── frontend/         # React SPA
│   ├── e2e/          # Playwright E2E tests
│   ├── src/
│   │   ├── components/ # Reusable UI components
│   │   ├── pages/    # Page components
│   │   ├── store/    # Redux state management
│   │   └── api/      # API client
│   └── public/       # Static assets
├── docs/             # Documentation
└── docker-compose.yml
```

## AI use

This project has created by a professional software developer who has written the specification for each component, used AI to implement that component and then reviewed the resulting code. Almost all of the code is therefore AI generated, but under active developer supervision.

Project has been mainly developed using European AI models developed and hosted by Mistral.
