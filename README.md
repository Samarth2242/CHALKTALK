# CHALKTALK — Interactive AI Study Studio

**[Check out the app →](https://chacktalk.vercel.app/)**

An editorial, live-meeting-style AI tutoring studio featuring live voice/vision mentoring, shared infinite-canvas drawing & highlighting over artifacts, drag-and-drop PDF/image/YouTube study modes, multi-chat sessions, and interactive **A2UI** + animated SVG learning visuals.

## Stack & Models

- **UI & Aesthetics**: React 19, Vite, Tailwind CSS v4, `Space Grotesk` + `DM Sans` + `JetBrains Mono`, high-contrast Sui Overflow 2025 studio palette (`#F7F7F5`, `#DCE8F7`, `#0D1520`, `#5298FF`, `#FF5D22`), and tactile pressable controls.
- **Live Voice & Screen Vision**: **Gemini 3.8 Live** (`gemini-3.8-live`) via Google AI Studio WebSocket proxied over `/ws/live`. Streams 16kHz PCM mic audio + live canvas snapshots so the teacher sees your workspace and draws/speaks back with queued post-speech wake-ups.
- **Screen Orchestrator & Visual Generation**: **Gemini 3.8 Flash** (`gemini-3.8-flash`) via Google AI Studio API (`@google/genai`), orchestrating pen color/tool selection, live drawings, view switching, and interactive A2UI / animated SVG artifacts.
- **Decision / Intent Router (Optional)**: `perplexity/pplx-decider-v1.3:free` via OpenRouter.
- **Interactive Artifacts**: **A2UI** (`@a2ui/react/v0_8` + `@a2ui/web_core`) extended with `AnimatedSvgDiagram`, `FormulaLab`, `ConceptNodeGraph`, `InteractiveStepper`, `QuizCard`, `ComparisonTable`, `VideoTimeline`, and `CalloutCard`.
- **Study Modes**: Infinite-canvas interactive whiteboard, drag-and-drop PDFs (`pdfjs-dist`), images/notes, and YouTube lecture mode with synced clickable timestamps.

## Quick Start with Docker (Port 3000)

1. Copy `.env.example` to `.env` and add your API keys (or paste them anytime inside the in-app **Settings** modal):
   ```bash
   cp .env.example .env
   ```
2. Build and start on port `3000`:
   ```bash
   docker compose up --build
   ```
3. Open `http://localhost:3000`.

## Local Development

```bash
npm install
npm run dev
```
- Frontend dev server: `http://localhost:5173` (proxies `/api` and `/ws` to `http://localhost:3000`)
- Backend server: `http://localhost:3000`

Thank you, WisprFlow, for helping me build this ❤️

