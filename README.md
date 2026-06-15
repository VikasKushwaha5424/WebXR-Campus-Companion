# Maya — GITAM Smart Campus PWA

A progressive web app for campus navigation with an AI assistant (Maya). Features a Mapbox satellite map with turn-by-turn directions, AR navigation mode, voice interface, and class timetable integration.

## Architecture

```
Frontend (React + Mapbox + Three.js + Vite)      Backend (Python FastAPI)
┌─────────────────────────────────────┐       ┌──────────────────────────┐
│  CampusMap (Mapbox GL JS)           │──────▶│  POST /api/route         │
│  ChatOverlay (subtitle)              │──────▶│  POST /generate (LLM)    │
│  HoldToTalk (Web Speech)             │──────▶│  POST /transcribe        │
│  ETAOverlay (HUD card)               │       │  GET  /api/poi/list      │
│  SettingsPanel                       │       │  GET  /locations         │
│  RoutePanel (A→B planner)            │       │  POST /api/nearest       │
│  FloorPlanView (SVG)                 │       │  GET  /api/graph         │
│  ARCanvas + NavigationArrow (3D)     │       │  GET  /api/version       │
│  CameraBackground (rear camera)      │       │  GET  /init-session      │
│  EnterARButton                       │       │  data/map.geojson        │
│  ClassStatus (timetable widget)      │       │  verify_graph.py         │
│  ErrorBoundary                       │       │                          │
└─────────────────────────────────────┘       └──────────────────────────┘
          ↕ GPS + Compass + SpeechSynthesis + DeviceOrientation (all client-side)
```

## Features

- **Mapbox satellite map** with zoom-dependent POI/location labels (labels fade in at zoom ≥ 16.5)
- **A* pathfinding** on a campus road graph (backend) with offline JS fallback
- **AR Navigation Mode** — 3D directional arrow overlaying rear camera feed; snaps to 45° angles, pulses near waypoints, displays expanding ArrivalRings at destination
- **Route snapping** — GPS marker snaps to the nearest route segment during navigation
- **Smooth GPS interpolation** — marker glides between positions (1s ease-out quadratic)
- **Compass heading arrow** — phone orientation rotates an arrow on the GPS marker via DeviceOrientation API
- **"You Have Arrived"** — auto-cancels route within 10m of destination, plays a chime (Web Audio API)
- **Humanized ETA** — displays "~5 min walk (450m)" with adaptive walking speed tracking
- **Accessibility filters** — avoid stairs, wheelchair-only routes, avoid keycard-restricted areas
- **GPS jitter protection** — requires 3 consecutive off-route readings (≥15m) before recalculating
- **LLM chat** — Maya answers campus questions and generates routes via Groq API (Llama 3.3 70B)
- **Voice input** — Web Speech Recognition (Chrome/Edge) with faster-whisper backend fallback
- **TTS output** — browser-native SpeechSynthesis on sentence boundaries
- **Floor plan SVGs** — indoor maps for CSE Dept, Library, Admin Block
- **Class timetable** — auto-detects current/next class; suggests navigation within 5 min of class start
- **PWA support** — offline-capable service worker; installable on home screen; full-screen mode
- **Session management** — TinyDB-backed chat history with 2-hour expiry; auto-cleaned every 5 min
- **Map version cache invalidation** — MD5 hash of GeoJSON on `/api/version` triggers full cache flush
- **Offline A* fallback** — graph cached in localStorage; `runOfflineAStar()` when backend is unreachable
- **Route persistence** — active navigation state saved to localStorage; recovered on reload if <30 min old
- **GPS permission banner** — red banner at top when GPS denied; PermissionsModal with setup instructions
- **Idle detection** — sets low-power state after 10s of inactivity to reduce thermal load
- **Error Boundary** — catches render crashes with reload button
- **WakeLock** — prevents screen dimming during AR walk

## Quick Start

### Backend (port 8000)
```bash
cd backend
.\venv\Scripts\activate
pip install -r requirements.txt
# Add GROQ_API_KEY to backend/.env
python app.py
```

### Frontend (port 5173)
```bash
cd web-ui
npm install
# Add VITE_MAPBOX_TOKEN to web-ui/.env.local
npm run dev
```

### Graph Health Check
```bash
cd backend
python verify_graph.py
```
Scans the road graph for isolated nodes (0 edges), dead ends (1 edge), and disconnected POIs.

## API Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/` | — | Root health check (`{"message": "Maya Campus API is running!", "version": "2.0"}`) |
| `GET` | `/init-session` | — | Generate new session UUID |
| `GET` | `/locations` | — | Campus locations + nodes + POIs |
| `POST` | `/generate` | `x-api-key` | LLM chat (SSE stream, returns `{text, route}`) |
| `POST` | `/transcribe` | `x-api-key` | Audio → text via faster-whisper |
| `POST` | `/api/route` | — | A* pathfinding with GPS snapping (`{path, distance, steps, snapped_start, start_heading}`) |
| `POST` | `/api/nearest` | — | Find nearest graph node by GPS |
| `POST` | `/api/poi/search` | — | Fuzzy search POIs by name/alias |
| `GET` | `/api/poi/list` | — | List all POI names |
| `GET` | `/api/graph` | — | Full graph data (nodes + adjacency) for offline caching |
| `GET` | `/api/version` | — | Map data MD5 hash (cache invalidation) |

> **Admin Dashboard** (`/admin/*`) was deprecated and now returns **410 Gone** — edit `data/map.geojson` directly instead.

## Tech Stack

- **Frontend**: React 19, Mapbox GL JS (satellite-v9), Three.js / @react-three/fiber / @react-three/drei, Vite 8
- **Backend**: Python FastAPI, Uvicorn, TinyDB
- **LLM**: Groq API (Llama 3.3 70B) via OpenAI SDK
- **Pathfinding**: A* on campus graph (backend) + offline JS fallback (`utils/pathfinding.js`)
- **STT**: Browser SpeechRecognition API (primary), faster-whisper (fallback)
- **TTS**: Browser-native SpeechSynthesis
- **Data**: Single `data/map.geojson` file (roads + POIs)
- **PWA**: `vite-plugin-pwa` with Workbox service worker
- **Auth**: Token-based via `x-api-key` header (configurable)

## AR Navigation Mode

1. Tap the **AR button** in the top-right HUD → grants camera + DeviceOrientation permissions
2. Phone enters AR mode: rear camera feed displays full-screen, 3D green arrow overlays the world
3. **NavigationArrow** (Three.js): 3D directional arrow that snaps to 45° increments, pulses within 15m of a waypoint, fades and tilts at <5m
4. **useARMode hook**: computes arrow angle from bearing vs phone heading, advances waypoints via perpendicular projection with hysteresis (no retreat), looks ahead for next turn, blends bearing at short range, falls back to GPS heading when compass unavailable
5. **ArrivalRings**: expanding concentric 3D rings play for 2.5s at destination, then auto-exit AR
6. **WakeLock** prevents screen dimming during the AR walk

## Voice Support

- **Chrome/Edge**: Full support — SpeechRecognition (mic) + SpeechSynthesis (TTS)
- **Safari/Firefox**: Limited — backend Whisper STT fallback, SpeechSynthesis TTS
- **Mobile**: Hold-to-talk button + GPS auto-detect nearest building + compass heading + AR navigation

## Adding Campus Data

1. Edit `backend/data/map.geojson` — add LineString roads with `isStairs`, `hasRamp`, `requiresKeycard`, `level` properties
2. Add POI features as Point or Polygon geometry with `name` and `category` properties
3. Run `python verify_graph.py` to check for broken links
4. Restart backend — data reloads automatically

## Environment Variables

### Backend (`backend/.env`)
| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GROQ_API_KEY` | Yes | — | Groq API key for LLM chat |
| `MAYA_API_TOKEN` | No | `maya_secret_token` | API token for `x-api-key` auth on `/generate` and `/transcribe` |
| `CORS_ORIGIN` | No | `*` | CORS allowed origin |

### Frontend (`web-ui/.env.*`)
| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `VITE_MAPBOX_TOKEN` | Yes | — | Mapbox GL access token |
| `VITE_API_BASE` | No | `''` | Backend API base URL (empty = Vite proxy to :8000) |
| `VITE_API_KEY` | No | `maya_secret_token` | Sent as `x-api-key` header |

Three env files are provided:
- **`.env.local`** — local dev / ngrok (`VITE_API_BASE` empty)
- **`.env.local.lan`** — LAN testing (`VITE_API_BASE=http://YOUR_LAN_IP:8000`)
- **`.env.production`** — production (`VITE_API_BASE=https://maya-api.onrender.com`)
