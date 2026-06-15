# Maya Web UI — Campus Navigation Frontend

React-based progressive web app for GITAM University campus navigation with Mapbox maps, AR mode, voice assistant, and class timetable integration.

## Tech Stack

- **React** 19
- **Mapbox GL JS** 3.x + **react-map-gl** 8.x (satellite-v9 style)
- **Three.js** 0.170 + **@react-three/fiber** 9 + **@react-three/drei** 10 (AR arrow rendering)
- **Axios** 1.x (HTTP client)
- **Vite** 8 (build tool + dev server)
- **vite-plugin-pwa** 1.x (service worker + installable PWA)

## Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Vite dev server on :5173 (proxies API to :8000) |
| `npm run build` | Production build to `dist/` |
| `npm run preview` | Preview production build locally |
| `npm run lint` | ESLint check |
| `npm test` | Vitest test runner |

## Components

| Component | File | Purpose |
|-----------|------|---------|
| `CampusMap` | `src/components/CampusMap.jsx` | Mapbox satellite map, route line with marching ants animation, GPS/destination/POI markers, compass arrow, zoom-dependent filtering |
| `ChatOverlay` | `src/components/ChatOverlay.jsx` | Subtitle toast at bottom for AI responses; auto-dismiss after 3s |
| `HoldToTalk` | `src/components/HoldToTalk.jsx` | Green voice orb; hold-to-talk via Web SpeechRecognition |
| `ETAOverlay` | `src/components/ETAOverlay.jsx` | HUD card showing destination, ETA, distance with adaptive walking speed |
| `RoutePanel` | `src/components/RoutePanel.jsx` | Manual A→B route planner with From/To dropdowns |
| `SettingsPanel` | `src/components/SettingsPanel.jsx` | Accessibility filter toggles (stairs, wheelchair, keycard) |
| `FloorPlanView` | `src/components/FloorPlanView.jsx` | Indoor SVG floor plan modal (CSE, Library, Admin) |
| `ARCanvas` | `src/components/ARCanvas.jsx` | Transparent Three.js canvas for 3D navigation arrow |
| `NavigationArrow` | `src/components/NavigationArrow.jsx` | 3D green arrow with 45° snapping, proximity pulse, ArrivalRings |
| `CameraBackground` | `src/components/CameraBackground.jsx` | Full-screen rear camera `<video>` |
| `EnterARButton` | `src/components/EnterARButton.jsx` | Toggle button to enter/exit AR mode |
| `ClassStatus` | `src/components/ClassStatus.jsx` | Current/upcoming class widget with "Go" navigation button |
| `ErrorBoundary` | `src/components/ErrorBoundary.jsx` | Catches render crashes with reload button |
| `PermissionsModal` | `src/components/PermissionsModal.jsx` | Setup instructions for mic/location/camera permissions |

## Hooks

| Hook | File | Purpose |
|------|------|---------|
| `useGeolocation` | `src/hooks/useGeolocation.jsx` | Context-based GPS tracking via `watchPosition`; provides lat/lng/heading/speed/accuracy |
| `useRouteRecalculation` | `src/hooks/useRouteRecalculation.jsx` | Polls GPS distance to route every 5s; 3-strike off-route detection before recalculating |
| `useARMode` | `src/hooks/useARMode.js` | Computes arrow angle from bearing vs phone heading; waypoint advancement with hysteresis; compass fallback |
| `useARPermissions` | `src/hooks/useARPermissions.js` | Camera + DeviceOrientation permission flow; WakeLock management |
| `useTimetable` | `src/hooks/useTimetable.js` | Polls timetable every 30s; identifies current/next class; auto-suggests destination |

## Data & Utils

| File | Purpose |
|------|---------|
| `src/data/config.js` | API base URL, campus locations/POI definitions |
| `src/data/floorplans.js` | SVG floor plan configs with room markers |
| `src/data/timetable.js` | Default weekly class schedule + lookup functions |
| `src/utils/pathfinding.js` | Offline A* pathfinder fallback (`runOfflineAStar`) using cached graph |

## Environment Variables

See `web-ui/.env.local`, `web-ui/.env.local.lan`, and `web-ui/.env.production`.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `VITE_MAPBOX_TOKEN` | Yes | — | Mapbox GL access token |
| `VITE_API_BASE` | No | `''` | Backend URL (empty = Vite proxy) |
| `VITE_API_KEY` | No | `maya_secret_token` | API key for backend auth |

## Running Locally

```bash
npm install
# Create .env.local with VITE_MAPBOX_TOKEN=your_token
npm run dev
```

The app boots at `http://localhost:5173` and proxies `/api/*`, `/generate`, `/transcribe`, etc. to `http://localhost:8000`.
