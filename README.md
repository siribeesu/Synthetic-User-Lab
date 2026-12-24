# Synthetic User Intelligence Platform

A full-stack, AI-powered product research and behavioural simulation laboratory built with React, Node.js/Express/Prisma, Python/FastAPI/LangGraph, Gemini API, Sentence Transformers, Playwright, PostgreSQL, and Redis/BullMQ.

## Architecture

- **`frontend/`**: React 19 + TypeScript + Vite + React Router + Recharts + Lucide React.
- **`backend/`**: Node.js + Express + TypeScript + Prisma ORM + BullMQ + PDFKit + Multer.
- **`ai-service/`**: Python + FastAPI + LangGraph (9 specialized agents) + Gemini API (`google-genai`) + Sentence Transformers (`all-MiniLM-L6-v2`) + Playwright browser sandbox.
- **`docker-compose.yml`**: Full-stack container orchestration with PostgreSQL (`pgvector/pgvector:pg16`), Redis 7, AI service, Backend, and Frontend.

## Quick Start with Docker

1. Copy `.env.example` files or export `GEMINI_API_KEY` and `JWT_SECRET` in your shell.
2. Run:
   ```bash
   docker compose up --build
   ```
3. Open `http://localhost:5173`.

## Local Development Setup

### 1. Database & Redis
Ensure PostgreSQL (with `synthetic_users` database) and optionally Redis are running.
- In `backend/`: copy `.env.example` to `.env` and update `DATABASE_URL`.
- Push schema & generate Prisma client:
  ```bash
  cd backend
  npm install
  npx prisma db push
  ```

### 2. Python AI Service (`ai-service/`)
```bash
cd ai-service
python -m venv .venv
# Windows: .venv\Scripts\activate
# Linux/Mac: source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
cp .env.example .env
# Set GEMINI_API_KEY in .env (or ALLOW_MOCK_AI=true for offline dev)
uvicorn app.main:app --reload --port 8000
```

### 3. Node.js Backend (`backend/`)
```bash
cd backend
npm run dev
```

### 4. React Frontend (`frontend/`)
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

## Running Tests

- **Backend**: `cd backend && npm test`
- **Frontend**: `cd frontend && npm test`
- **AI Service**: `cd ai-service && pytest`
