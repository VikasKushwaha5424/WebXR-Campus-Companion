import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import axios from 'axios';

const API_KEY = import.meta.env.VITE_API_KEY || 'maya_secret_token';
axios.defaults.headers.common['x-api-key'] = API_KEY;
import ChatOverlay from './components/ChatOverlay';
import HoldToTalk from './components/HoldToTalk';
import CampusMap from './components/CampusMap';
import RoutePanel from './components/RoutePanel';
import SettingsPanel from './components/SettingsPanel';
import ETAOverlay from './components/ETAOverlay';
import FloorPlanView from './components/FloorPlanView';
import PermissionsModal from './components/PermissionsModal';
import ErrorBoundary from './components/ErrorBoundary';
import CameraBackground from './components/CameraBackground';
import ARCanvas from './components/ARCanvas';
import EnterARButton from './components/EnterARButton';
import { runOfflineAStar } from './utils/pathfinding';
import useGeolocation from './hooks/useGeolocation';
import useRouteRecalculation from './hooks/useRouteRecalculation';
import { haversine } from './hooks/useRouteRecalculation';
import useARPermissions from './hooks/useARPermissions';
import useARMode from './hooks/useARMode';
import { API_BASE, CAMPUS_POI as INITIAL_POI } from './data/config';
import { hasFloorPlan } from './data/floorplans';
import './App.css';

function App() {
  const [chatHistory, setChatHistory] = useState([]);
  const [isThinking, setIsThinking] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const [location, setLocation] = useState('');
  const [destination, setDestination] = useState(null);
  const [mapVisible, setMapVisible] = useState(false);
  const [permissionsDenied, setPermissionsDenied] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const idleTimeout = useRef(null);
  const [showFloorPlan, setShowFloorPlan] = useState(false);

  const [campusLocations, setCampusLocations] = useState([]);
  const [campusPoi, setCampusPoi] = useState(INITIAL_POI);

  const [currentRoute, setCurrentRoute] = useState(null);
  const [routeStatus, setRouteStatus] = useState('idle');
  const [routeDistance, setRouteDistance] = useState(0);
  const [routeFilters, setRouteFilters] = useState({ noStairs: false, wheelchair: false, noKeycard: false });
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [routePanelOpen, setRoutePanelOpen] = useState(false);
  const [isRecalculating, setIsRecalculating] = useState(false);

  // --- AR Mode state ---
  const [arMode, setArMode] = useState(false);
  const [arErrorToast, setArErrorToast] = useState(null);
  const [cameraReady, setCameraReady] = useState(false); // Fix #6: gate ARCanvas on camera readiness
  const arErrorTimerRef = useRef(null);
  const arArrivalTimerRef = useRef(null); // Fix #11: delayed AR exit
  const {
    cameraStream,
    error: arPermError, requestPermissions: requestARPermissions, revokePermissions: revokeARPermissions,
  } = useARPermissions();

  const gpsLocatedRef = useRef(false);
  const recoveredRef = useRef(false);

  const { latitude, longitude, heading: gpsHeading, permissionDenied } = useGeolocation(); // Fix #10: extract GPS heading
  const currentCoords = useMemo(() => ({ latitude, longitude }), [latitude, longitude]);

  // Bug #6: Wire GPS permission denial to the UI banner
  useEffect(() => {
    if (permissionDenied) setPermissionsDenied(true);
  }, [permissionDenied]);

  const sessionIdRef = useRef(null);

  const currentRouteRef = useRef(null);
  useEffect(() => {
    currentRouteRef.current = currentRoute;
  }, [currentRoute]);

  const routeAbortRef = useRef(null);

  // --- FIX #2: Error toast state for route failures ---
  const [routeErrorToast, setRouteErrorToast] = useState(null);
  const toastTimerRef = useRef(null);

  const requestRoute = useCallback(async (fromNode, toNode) => {
    if (routeAbortRef.current) routeAbortRef.current.abort();
    routeAbortRef.current = new AbortController();
    const signal = routeAbortRef.current.signal;
    
    // Look up destination coordinates for snapping fallback
    const destLoc = campusLocations.find(l => l.id === toNode);
    const toLat = destLoc?.lat ?? null;
    const toLng = destLoc?.lng ?? null;

    // Resolve from coordinates: use selected location's coords when manual,
    // only fall back to live GPS when fromNode is empty (Auto Detect)
    let fromLat = null;
    let fromLng = null;
    if (fromNode) {
      const fromLoc = campusLocations.find(l => l.id === fromNode);
      fromLat = fromLoc?.lat ?? null;
      fromLng = fromLoc?.lng ?? null;
    }
    // If no manual start or location has no coords, fall back to GPS
    if (fromLat === null || fromLng === null) {
      fromLat = latitude;
      fromLng = longitude;
    }

    try {
      // Bug #5: Filter out synthetic wp_* IDs that the LLM generates — backend can't use them
      const activeRouteNodes = currentRouteRef.current
        ? currentRouteRef.current.map(n => n.id).filter(id => id && !id.startsWith('wp_'))
        : [];
      const res = await axios.post(`${API_BASE}/api/route`, {
        from_node: fromNode || null, to_node: toNode,
        from_lat: fromLat, from_lng: fromLng,
        to_lat: toLat, to_lng: toLng,
        active_route: activeRouteNodes,
        filters: routeFilters,
      }, { timeout: 10000, signal });
      if (signal.aborted) return null;
      const data = res.data;
      if (data.path?.length >= 1) {
        setCurrentRoute(data.path);
        setRouteDistance(data.distance || 0);
        setRouteStatus('active');
        setMapVisible(true);
        setRouteErrorToast(null);
        return data;
      }
      // Backend returned but no path found — show error toast
      const errMsg = data.message || 'No route found between these locations.';
      setRouteErrorToast(errMsg);
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setRouteErrorToast(null), 5000);
    } catch (err) {
      if (signal.aborted) return null;
      console.warn('Backend route fetch failed, falling back to offline JS pathfinder...', err);
      try {
         const offlineGraphStr = localStorage.getItem('campus_graph');
         if (offlineGraphStr) {
             const offlineGraph = JSON.parse(offlineGraphStr);
             const result = runOfflineAStar(fromNode, toNode, offlineGraph.nodes, offlineGraph.adj);
             if (result && result.path?.length >= 1) {
                 setCurrentRoute(result.path);
                 setRouteDistance(result.distance || 0);
                 setRouteStatus('active');
                setMapVisible(true);
                setRouteErrorToast(null);
                return result;
             }
         }
      } catch (offlineErr) { console.error('Offline pathfinding failed', offlineErr); }
      setRouteErrorToast('Route request failed. Please try again.');
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setRouteErrorToast(null), 5000);
    }
    return null;
  }, [latitude, longitude, campusLocations, routeFilters]);

  useEffect(() => {
    const init = async () => {
      try {
        const res = await axios.get(`${API_BASE}/init-session`, { timeout: 5000 });
        sessionIdRef.current = res.data.session_id;
      } catch {
        sessionIdRef.current = 'fallback_' + Date.now();
      }
      try {
        const resGraph = await axios.get(`${API_BASE}/api/graph`, { timeout: 5000 });
        if (resGraph.data) {
          localStorage.setItem('campus_graph', JSON.stringify(resGraph.data));
        }
      } catch (e) { console.warn('Could not cache offline graph'); }
      try {
        const resLocations = await axios.get(`${API_BASE}/locations`, { timeout: 5000 });
        if (resLocations.data.locations) {
            const sortedLocations = [...resLocations.data.locations].sort((a, b) =>
              (a.name || '').localeCompare(b.name || '')
            );
            setCampusLocations([{ id: '', name: '📍 Auto Detect' }, ...sortedLocations]);
            setCampusPoi(resLocations.data.pois || []);
            
            // Check for Ghost Nodes poisoning
            try {
              const navState = localStorage.getItem('maya_nav_state');
              if (navState) {
                const parsed = JSON.parse(navState);
                if (parsed.destination && !resLocations.data.locations.find(l => l.id === parsed.destination)) {
                  console.warn("Cached destination no longer exists! Clearing ghost nodes.");
                  localStorage.removeItem('maya_nav_state');
                }
              }
            } catch (e) { localStorage.removeItem('maya_nav_state'); }
        }
      } catch (err) {
        console.error('Failed to load locations', err);
      }
    };
    init();

    // Check permissions
    if (navigator.permissions) {
      navigator.permissions.query({ name: 'microphone' }).then(res => {
        if (res.state === 'denied') setPermissionsDenied(true);
        res.onchange = () => {
          if (res.state === 'denied') setPermissionsDenied(true);
        };
      }).catch(()=>{});
    }

    // Ghost map cache check
    axios.get(`${API_BASE}/api/version`).then(res => {
      const serverVersion = res.data.version;
      const localVersion = localStorage.getItem('map_version');
      if (localVersion && serverVersion !== localVersion) {
        if ('caches' in window) {
           caches.keys().then(keys => {
             Promise.all(keys.map(k => caches.delete(k))).then(() => {
                localStorage.setItem('map_version', serverVersion);
                window.location.reload();
             });
           });
        } else {
           localStorage.setItem('map_version', serverVersion);
        }
      } else if (!localVersion) {
        localStorage.setItem('map_version', serverVersion);
      }
    }).catch(()=>{});

    // Idle detector for thermal throttling
    const resetIdle = () => {
      setIsIdle(false);
      clearTimeout(idleTimeout.current);
      idleTimeout.current = setTimeout(() => setIsIdle(true), 10000);
    };
    window.addEventListener('touchstart', resetIdle);
    window.addEventListener('mousemove', resetIdle);
    resetIdle();
    
    return () => {
      window.removeEventListener('touchstart', resetIdle);
      window.removeEventListener('mousemove', resetIdle);
      clearTimeout(idleTimeout.current);
    };
  }, []);

  useEffect(() => {
    if (latitude === null || longitude === null || gpsLocatedRef.current) return;
    gpsLocatedRef.current = true;
    (async () => {
      try {
        const res = await axios.post(`${API_BASE}/api/nearest`, { lat: latitude, lng: longitude }, { timeout: 5000 });
        const data = res.data;
        if (data.poi_name) {
          setLocation(data.node_id);
        }
      } catch {
        // GPS auto-detect failed; user can select manually
      }
    })();
  }, [latitude, longitude]);

  useEffect(() => {
    if (recoveredRef.current) return;
    recoveredRef.current = true;
    try {
      const saved = localStorage.getItem('maya_nav_state');
      if (saved) {
        const state = JSON.parse(saved);
        const age = Date.now() - state.timestamp;
        if (age < 30 * 60 * 1000 && state.routeStatus === 'active' && state.currentRoute) {
          setDestination(state.destination);
          setCurrentRoute(state.currentRoute);
          setRouteDistance(state.routeDistance);
          setRouteStatus('active');
          setMapVisible(true);
        } else {
          localStorage.removeItem('maya_nav_state');
        }
      }
    } catch {
      // Corrupted localStorage entry; ignore
    }
  }, []);

  const handleSendText = useCallback(async (text) => {
    if (!text?.trim()) return;

    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const unlock = new SpeechSynthesisUtterance('');
      unlock.volume = 0;
      window.speechSynthesis.speak(unlock);
    }

    const userMsg = { id: Date.now(), sender: 'user', text, npc: 'maya' };
    setChatHistory((prev) => [...prev, userMsg]);
    setIsThinking(true);

    try {
      const msgId = Date.now() + 1;
      setChatHistory((prev) => [...prev, { id: msgId, sender: 'ai', text: '', npc: 'maya' }]);
      
      // Using fetch instead of axios here because axios doesn't support SSE streaming
      const res = await fetch(`${API_BASE}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
        body: JSON.stringify({
          text,
          session_id: sessionIdRef.current || 'default',
          location: location || '',
          user_lat: latitude,
          user_lng: longitude,
        })
      });

      if (!res.ok) {
        throw new Error('Connection error');
      }

      if (!res.body) {
        throw new Error('Response body is empty');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      
      setIsThinking(false);
      let fullText = '';
      let speechBuffer = '';
      let networkBuffer = '';
      let fallbackTimeout = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        
        networkBuffer += decoder.decode(value, { stream: true });
        
        let boundary = networkBuffer.indexOf('\n\n');
        while (boundary !== -1) {
          const chunkStr = networkBuffer.slice(0, boundary);
          networkBuffer = networkBuffer.slice(boundary + 2);
          
          const lines = chunkStr.split('\n');
          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const dataStr = line.slice(6).trim();
              if (dataStr === '[DONE]' || !dataStr) continue;
              try {
                const data = JSON.parse(dataStr);
                if (data.text) {
                  fullText += data.text;
                  speechBuffer += data.text;
                  setChatHistory((prev) => prev.map(msg => 
                    msg.id === msgId ? { ...msg, text: fullText } : msg
                  ));
                  
                  // Trigger speech on sentence boundaries
                  if (speechBuffer.match(/[.!?]\s/)) {
                    if ('speechSynthesis' in window) {
                      const utterance = new SpeechSynthesisUtterance(speechBuffer);
                      utterance.rate = 1.0;
                      utterance.onstart = () => {
                        setIsPlaying(true);
                        clearTimeout(fallbackTimeout);
                        const expectedDuration = utterance.text.length * 100 + 2000;
                        fallbackTimeout = setTimeout(() => setIsPlaying(false), expectedDuration);
                      };
                      utterance.onend = () => {
                        clearTimeout(fallbackTimeout);
                        setIsPlaying(false);
                      };
                      window.speechSynthesis.speak(utterance);
                    }
                    speechBuffer = '';
                  }
                }
                if (data.route && data.route.coordinates?.length >= 1) {
                  const pathData = data.route.coordinates.map((c, i) => ({
                    lat: c[0], lng: c[1],
                    label: data.route.steps?.[i] || `Step ${i + 1}`,
                    id: `wp_${i}`,
                  }));
                  setDestination(data.route.to);
                  setCurrentRoute(pathData);
                  setDestination(data.route.to);
                  setRouteDistance(data.route.distance || 0);
                  setRouteStatus('active');
                  setMapVisible(true);
                }
              } catch (e) { /* ignore parse errors for partial chunks */ }
            }
          }
          boundary = networkBuffer.indexOf('\n\n');
        }
      }
      
      if (speechBuffer.trim() && 'speechSynthesis' in window) {
         const utterance = new SpeechSynthesisUtterance(speechBuffer);
         utterance.rate = 1.0;
         utterance.onstart = () => {
           setIsPlaying(true);
           clearTimeout(fallbackTimeout);
           const expectedDuration = utterance.text.length * 100 + 2000;
           fallbackTimeout = setTimeout(() => setIsPlaying(false), expectedDuration);
         };
         utterance.onend = () => {
           clearTimeout(fallbackTimeout);
           setIsPlaying(false);
         };
         window.speechSynthesis.speak(utterance);
      }

    } catch (err) {
      setIsThinking(false);
      const errMsg = 'Connection error. Is the backend running?';
      setChatHistory((prev) => [...prev, { id: Date.now(), sender: 'ai', text: errMsg, npc: 'maya' }]);
    }
  }, [location, latitude, longitude]);

  const handleVoiceResult = useCallback(async (result) => {
    if ('speechSynthesis' in window) {
      const unlock = new SpeechSynthesisUtterance('');
      unlock.volume = 0;
      window.speechSynthesis.speak(unlock);
    }

    if (typeof result === 'string') {
      handleSendText(result);
      return;
    }
    try {
      const fd = new FormData();
      fd.append('file', result, 'recording.webm');
      const res = await axios.post(`${API_BASE}/transcribe`, fd, { timeout: 15000 });
      const transcript = res.data.transcript;
      if (transcript && transcript !== '[Error transcribing audio]') {
        handleSendText(transcript);
      }
    } catch (err) {
      console.warn('Transcribe error:', err);
    }
  }, [handleSendText]);

  const handleCancelRoute = useCallback(() => {
    clearTimeout(arArrivalTimerRef.current); // Fix #11: cancel any pending arrival delay
    setCurrentRoute(null);
    setRouteDistance(0);
    setRouteStatus('idle');
    setDestination(null);
    // Auto-exit AR when route is cancelled
    if (arMode) {
      setArMode(false);
      setCameraReady(false);
      revokeARPermissions();
    }
    try { localStorage.removeItem('maya_nav_state'); } catch { /* localStorage unavailable */ }
  }, [arMode, revokeARPermissions]);

  // Fix #11: AR-specific arrival handler — shows ArrivalRings for 2.5s before exiting
  const handleARRouteComplete = useCallback(() => {
    // Play success chime immediately
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.setValueAtTime(523, ctx.currentTime);
      osc.frequency.setValueAtTime(659, ctx.currentTime + 0.15);
      osc.frequency.setValueAtTime(784, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.8);
      osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.8);
    } catch(e) { /* audio not supported */ }
    const msg = { id: Date.now(), sender: 'ai', text: "🎉 You've reached your destination!", npc: 'maya' };
    setChatHistory(prev => [...prev, msg]);
    // Delay AR exit so ArrivalRings animation plays
    arArrivalTimerRef.current = setTimeout(() => handleCancelRoute(), 2500);
  }, [handleCancelRoute]);

  const recalcTimeoutRef = useRef(null);

  const handleRecalculate = useCallback(async (dist) => {
    if (!destination || recalcTimeoutRef.current) return;
    
    // Throttle iOS Safari GPS tsunami
    recalcTimeoutRef.current = setTimeout(() => { recalcTimeoutRef.current = null; }, 5000);

    setIsRecalculating(true);
    setTimeout(() => setIsRecalculating(false), 4000);
    const msg = {
      id: Date.now(),
      sender: 'ai',
      text: `You've wandered ${Math.round(dist)}m off the route. I've recalculated directions from your current position.`,
      npc: 'maya',
    };
    setChatHistory((prev) => [...prev, msg]);
    const result = await requestRoute(location || '', destination);
    if (result) {
      setRouteStatus('active');
      const state = { destination, currentRoute: result.path, routeDistance: result.distance, routeStatus: 'active', timestamp: Date.now() };
      try { localStorage.setItem('maya_nav_state', JSON.stringify(state)); } catch { /* localStorage unavailable */ }
    }
  }, [location, destination, requestRoute]);

  useRouteRecalculation({
    currentRoute,
    currentCoords,
    routeStatus,
    onRecalculate: handleRecalculate,
  });

  // --- AR Mode toggle ---
  const toggleAR = useCallback(async () => {
    if (arMode) {
      setArMode(false);
      revokeARPermissions();
      return;
    }
    try {
      const { success } = await requestARPermissions();
      if (success) {
        setArMode(true);
        setArErrorToast(null);
      } else {
        setArErrorToast('Camera unavailable, staying in 2D view');
        clearTimeout(arErrorTimerRef.current);
        arErrorTimerRef.current = setTimeout(() => setArErrorToast(null), 4000);
      }
    } catch (err) {
      setArMode(false);
      setArErrorToast('Camera unavailable, staying in 2D view');
      clearTimeout(arErrorTimerRef.current);
      arErrorTimerRef.current = setTimeout(() => setArErrorToast(null), 4000);
    }
  }, [arMode, requestARPermissions, revokeARPermissions]);

  // Sensor fusion for AR arrow
  const { arrowAngle, distanceToWaypoint, waypointIndex, isLastWaypoint, turnLabel } = useARMode({
    currentCoords,
    currentRoute,
    gpsHeading, // Fix #10: compass fallback
    onRouteComplete: handleARRouteComplete, // Fix #11: delayed AR exit
  });

  // Item 6: "You Have Arrived" — auto-cancel route when within 10m of destination
  // Skipped in AR mode — useARMode's onRouteComplete handles arrival instead
  useEffect(() => {
    if (arMode) return; // Fix #2: avoid dual arrival handling
    if (routeStatus !== 'active' || !currentCoords?.latitude || !currentRoute || currentRoute.length < 2) return;
    const dest = currentRoute[currentRoute.length - 1];
    if (!dest?.lat || !dest?.lng) return;

    const dist = haversine(currentCoords.latitude, currentCoords.longitude, dest.lat, dest.lng);
    if (dist < 10) {
      handleCancelRoute();
      // Play success chime
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.setValueAtTime(523, ctx.currentTime);
        osc.frequency.setValueAtTime(659, ctx.currentTime + 0.15);
        osc.frequency.setValueAtTime(784, ctx.currentTime + 0.3);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.8);
        osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.8);
      } catch(e) { /* audio not supported */ }
      const msg = { id: Date.now(), sender: 'ai', text: "🎉 You've reached your destination!", npc: 'maya' };
      setChatHistory(prev => [...prev, msg]);
    }
  }, [currentCoords, currentRoute, routeStatus, handleCancelRoute, arMode]);

  useEffect(() => {
    if (routeStatus === 'active' && destination && currentRoute) {
      const state = { destination, currentRoute, routeDistance, routeStatus, timestamp: Date.now() };
      try { localStorage.setItem('maya_nav_state', JSON.stringify(state)); } catch { /* localStorage unavailable */ }
    }
  }, [routeStatus, destination, currentRoute, routeDistance]);

  const currentLocName = campusLocations.find((l) => l.id === location)?.name || (location ? location.replace(/_/g, ' ') : '');

  return (
    <div className="app-container dark-mode">
      <PermissionsModal open={permissionsDenied} onClose={() => setPermissionsDenied(false)} />

      {permissionsDenied && (
        <div className="gps-permission-banner">
          <span>📍 Location access denied.</span>
          <span>Please select your starting point manually.</span>
        </div>
      )}

      <div className="hud-top">
        <select
          className="location-pill"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          title="Current location"
        >
          {campusLocations.map((loc) => (
            <option key={loc.id} value={loc.id}>{loc.name}</option>
          ))}
        </select>

        <div className="hud-actions">
          {!arMode && (
            <button className="hud-btn" onClick={() => setRoutePanelOpen(v => !v)} title="Plan a route">🗺️</button>
          )}

          {routeStatus !== 'idle' && (
            <>
              <EnterARButton
                arMode={arMode}
                onToggle={toggleAR}
                disabled={arPermError != null && !arMode}
                disabledTip={arPermError || ''}
              />
              <button className="hud-btn cancel-nav" onClick={handleCancelRoute} title="Cancel navigation">✕</button>
            </>
          )}

          {!arMode && (
            <>
              {hasFloorPlan(location) && (
                <button
                  className={`hud-btn ${showFloorPlan ? 'active' : ''}`}
                  onClick={() => setShowFloorPlan((v) => !v)}
                  title="Floor plan"
                >🏛️</button>
              )}

              <button
                className={`hud-btn ${settingsVisible ? 'active' : ''}`}
                onClick={() => setSettingsVisible((v) => !v)}
                title="Route preferences"
              >♿</button>
            </>
          )}
        </div>

        {isRecalculating && (
          <div className="recalc-toast">
            ⚠️ OFF ROUTE: RECALCULATING...
          </div>
        )}

        {/* --- FIX #2: Route error toast --- */}
        {routeErrorToast && (
          <div className="recalc-toast" style={{ background: '#d32f2f' }}>
            ❌ {routeErrorToast}
          </div>
        )}

        {arErrorToast && (
          <div className="recalc-toast" style={{ background: '#d32f2f' }}>
            📷 {arErrorToast}
          </div>
        )}

        {routePanelOpen && (
          <RoutePanel
            from={location}
            onFromChange={setLocation}
            onToChange={(id) => setDestination(id)}
            locations={campusLocations}
            onNavigate={(fromId, toId) => requestRoute(fromId, toId)}
            onClose={() => setRoutePanelOpen(false)}
          />
        )}
      </div>

      {arMode ? (
        <>
          <CameraBackground stream={cameraStream} visible={arMode} onReady={setCameraReady} />
          {cameraReady && (
            <ARCanvas
              arrowAngle={arrowAngle}
              distanceToWaypoint={distanceToWaypoint}
              isFinalWaypoint={isLastWaypoint}
            />
          )}
          {distanceToWaypoint != null && (
            <div className="ar-distance-badge">
              <span className="ar-badge-dist">{Math.round(distanceToWaypoint)} m</span>
              {currentRoute && (
                <span className="ar-badge-step-count">
                  Step {Math.min((waypointIndex ?? 0) + 1, currentRoute.length)} of {currentRoute.length}
                </span>
              )}
              {turnLabel && !turnLabel.startsWith('n_') && (
                <span className="ar-badge-step-text">Towards {turnLabel}</span>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <ErrorBoundary>
            <CampusMap
              currentId={location}
              destinationId={destination}
              locations={campusLocations}
              pois={campusPoi}
              currentRoute={currentRoute}
              currentCoords={currentCoords}
              filters={routeFilters}
            />
          </ErrorBoundary>

          <FloorPlanView
            locationId={location}
            visible={showFloorPlan}
            onClose={() => setShowFloorPlan(false)}
          />
        </>
      )}

      {routeStatus === 'active' && (
        <ETAOverlay
          visible
          currentRoute={currentRoute}
          onCancel={handleCancelRoute}
        />
      )}

      <ChatOverlay
        activeNpc="maya"
        npcDetails={{ maya: { name: 'Maya (Campus Guide)', color: '#4CAF50' } }}
        chatHistory={chatHistory}
        isThinking={isThinking}
        isPlaying={isPlaying}
      />

      <HoldToTalk onVoiceResult={handleVoiceResult} />

      {settingsVisible && (
        <SettingsPanel
          filters={routeFilters}
          onToggle={(key) => setRouteFilters((prev) => ({ ...prev, [key]: !prev[key] }))}
          onClose={() => setSettingsVisible(false)}
        />
      )}
    </div>
  );
}

export default App;
