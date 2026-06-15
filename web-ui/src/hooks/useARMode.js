import { useState, useEffect, useRef } from 'react';

/**
 * Haversine distance in meters between two lat/lng points.
 */
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(Math.max(0, a)), Math.sqrt(Math.max(0, 1 - a)));
}

/**
 * Bearing from point 1 to point 2 in degrees (0 = north, 90 = east).
 */
function bearing(lat1, lng1, lat2, lng2) {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δλ = ((lng2 - lng1) * Math.PI) / 180;

  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  const θ = Math.atan2(y, x);

  return ((θ * 180) / Math.PI + 360) % 360;
}

/**
 * Normalize an angle to the range [-180, 180].
 */
function normalizeAngle(deg) {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a;
}

/**
 * Project user position onto segment A→B.
 * Returns parameter t: 0 = at A, 1 = at B, >1 = past B.
 * Uses equirectangular approximation (accurate enough at campus scale).
 */
function projectOntoSegment(userLat, userLng, aLat, aLng, bLat, bLng) {
  const cosLat = Math.cos(aLat * Math.PI / 180);
  const ux = (userLng - aLng) * cosLat;
  const uy = userLat - aLat;
  const vx = (bLng - aLng) * cosLat;
  const vy = bLat - aLat;
  const dot = ux * vx + uy * vy;
  const lenSq = vx * vx + vy * vy;
  return lenSq < 1e-12 ? 0 : dot / lenSq;
}

/**
 * Find the next waypoint index where the route bearing changes by >30°.
 * Returns the destination index if no significant turn is found.
 */
function findNextTurn(route, fromIdx) {
  for (let i = Math.max(fromIdx, 1); i < route.length - 1; i++) {
    const prev = route[i - 1];
    const wp = route[i];
    const next = route[i + 1];
    if (!prev?.lat || !wp?.lat || !next?.lat) continue;
    const b1 = bearing(prev.lat, prev.lng, wp.lat, wp.lng);
    const b2 = bearing(wp.lat, wp.lng, next.lat, next.lng);
    if (Math.abs(normalizeAngle(b2 - b1)) > 30) return i;
  }
  return route.length - 1; // destination
}

/**
 * Blend two bearings (in degrees) using shortest-path interpolation.
 * factor: 0 = use bearing1, 1 = use bearing2.
 */
function blendBearings(bearing1, bearing2, factor) {
  const diff = normalizeAngle(bearing2 - bearing1);
  return (bearing1 + diff * factor + 360) % 360;
}

/**
 * useARMode — The "brain" of the AR navigation overlay.
 *
 * Inputs:
 *   currentCoords   — { latitude, longitude, heading } from useGeolocation
 *   currentRoute    — route waypoint array [{ lat, lng, id, label }, ...]
 *   gpsHeading      — Position.coords.heading from useGeolocation (fallback compass)
 *   onRouteComplete — callback: fired when user reaches the final waypoint
 *
 * Outputs:
 *   arrowAngle          — degrees the 3D arrow should rotate (snapped to 45° grid)
 *   distanceToWaypoint  — meters to the next waypoint
 *   waypointIndex       — index of the current target waypoint
 *   isLastWaypoint      — boolean
 */
export default function useARMode({ currentCoords, currentRoute, gpsHeading, onRouteComplete }) {
  const [waypointIndex, setWaypointIndex] = useState(1); // skip the start node
  const [arrowAngle, setArrowAngle] = useState(0);
  const [distanceToWaypoint, setDistanceToWaypoint] = useState(999);
  const [turnLabel, setTurnLabel] = useState('');

  // Fix #2: Heading stored in ref only — no React state, no 60fps re-renders
  const headingRef = useRef(0);
  const hasCompassRef = useRef(false);

  // Fix #1: Hysteresis — track the "high water mark" index to prevent retreat
  const highWaterIdxRef = useRef(1);

  // --- Listen for device orientation (compass heading) ---
  // Fix #10: Track whether we ever receive a compass event
  useEffect(() => {
    const handler = (e) => {
      // alpha = compass heading on most devices; webkitCompassHeading on iOS
      let heading = e.webkitCompassHeading ?? e.alpha;
      if (heading == null) return;

      // alpha: 0 = north when the phone faces north on Android/Chrome.
      // webkitCompassHeading: 0 = north, increases clockwise (iOS Safari).
      // If using alpha (non-iOS), convert: heading = 360 - alpha
      if (e.webkitCompassHeading == null && e.alpha != null) {
        heading = (360 - e.alpha) % 360;
      }

      headingRef.current = heading;
      hasCompassRef.current = true;
      // Fix #2: No setDeviceHeading() — ref only, no React re-render
    };

    window.addEventListener('deviceorientation', handler, true);
    return () => window.removeEventListener('deviceorientation', handler, true);
  }, []);

  // --- Core computation: arrow angle + waypoint advancement ---
  useEffect(() => {
    if (!currentRoute || currentRoute.length < 2) return;
    if (!currentCoords?.latitude || !currentCoords?.longitude) return;

    const { latitude, longitude } = currentCoords;
    const routeLen = currentRoute.length;

    // --- Fix #1: Pass-through waypoint advancement via perpendicular projection ---
    let idx = waypointIndex;

    // Advance past waypoints the user has walked through
    while (idx < routeLen) {
      const wp = currentRoute[idx];
      if (!wp?.lat || !wp?.lng) { idx++; continue; }

      // Use perpendicular projection for advancement (not radial distance)
      if (idx > 0) {
        const prev = currentRoute[idx - 1];
        if (prev?.lat && prev?.lng) {
          const t = projectOntoSegment(latitude, longitude, prev.lat, prev.lng, wp.lat, wp.lng);
          if (t >= 1.0) {
            // User has passed this waypoint's perpendicular plane
            idx++;
            continue;
          }
        }
      }

      // Also check radial distance as a safety net (e.g. first waypoint has no "prev")
      const d = haversine(latitude, longitude, wp.lat, wp.lng);
      if (d < 3) { idx++; continue; }

      break; // haven't reached this one yet
    }

    // Fix #1 Hysteresis: Only advance, never retreat more than 1 step
    // (prevents GPS jitter from jumping backward through waypoints)
    if (idx < highWaterIdxRef.current) {
      // Allow retreat only if we're very far from the high-water waypoint (>30m)
      const hwWp = currentRoute[Math.min(highWaterIdxRef.current, routeLen - 1)];
      if (hwWp?.lat && hwWp?.lng) {
        const distToHw = haversine(latitude, longitude, hwWp.lat, hwWp.lng);
        if (distToHw < 30) {
          idx = highWaterIdxRef.current; // don't retreat
        }
      }
    }
    if (idx > highWaterIdxRef.current) {
      highWaterIdxRef.current = idx;
    }

    // All waypoints reached → route complete
    if (idx >= routeLen) {
      const lastWp = currentRoute[routeLen - 1];
      if (lastWp?.lat && lastWp?.lng) {
        const finalDist = haversine(latitude, longitude, lastWp.lat, lastWp.lng);
        setDistanceToWaypoint(finalDist);
        if (finalDist < 10 && onRouteComplete) {
          onRouteComplete();
        }
      }
      return;
    }

    if (idx !== waypointIndex) {
      setWaypointIndex(idx);
    }

    const wp = currentRoute[idx];
    const dist = haversine(latitude, longitude, wp.lat, wp.lng);
    setDistanceToWaypoint(dist);

    // --- Fix #7: Next-turn lookahead — arrow points at next real turn, not nearest breadcrumb ---
    const turnIdx = findNextTurn(currentRoute, idx);
    const turnWp = currentRoute[turnIdx];
    const newLabel = turnWp?.label || '';
    setTurnLabel(prev => prev === newLabel ? prev : newLabel);

    // Bearing to the current waypoint (for distance/advancement tracking)
    const bearingToWp = bearing(latitude, longitude, wp.lat, wp.lng);

    // Bearing to the turn target (for arrow direction)
    const bearingToTurn = (turnWp?.lat && turnWp?.lng)
      ? bearing(latitude, longitude, turnWp.lat, turnWp.lng)
      : bearingToWp;

    // --- Fix #9: Short-range bearing blending ---
    // When close to a waypoint, blend toward the next turn's bearing
    // to prevent jitter from GPS error at short range
    let effectiveBearing;
    if (dist < 15 && turnIdx !== idx) {
      // Blend factor: 0 at 15m (use waypoint bearing), 1 at 0m (use turn bearing)
      const blendFactor = Math.min(1, Math.max(0, (15 - dist) / 15));
      effectiveBearing = blendBearings(bearingToWp, bearingToTurn, blendFactor);
    } else {
      effectiveBearing = bearingToTurn;
    }

    // --- Fix #10: Compass fallback to GPS heading ---
    const effectiveHeading = hasCompassRef.current
      ? headingRef.current
      : (gpsHeading ?? 0);

    // Arrow angle = difference between bearing and current phone heading
    const angle = normalizeAngle(effectiveBearing - effectiveHeading);
    setArrowAngle(angle);
  }, [currentCoords, currentRoute, waypointIndex, onRouteComplete, gpsHeading]);

  // --- Fix #3: Smart waypoint index reset on route change ---
  // Find the nearest waypoint on the new route instead of blindly resetting to 1
  useEffect(() => {
    if (!currentRoute || currentRoute.length < 2) {
      setWaypointIndex(1);
      highWaterIdxRef.current = 1;
      return;
    }
    if (!currentCoords?.latitude || !currentCoords?.longitude) {
      setWaypointIndex(1);
      highWaterIdxRef.current = 1;
      return;
    }

    let bestIdx = 1;
    let bestDist = Infinity;
    for (let i = 1; i < currentRoute.length; i++) {
      const wp = currentRoute[i];
      if (!wp?.lat || !wp?.lng) continue;
      const d = haversine(currentCoords.latitude, currentCoords.longitude, wp.lat, wp.lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }

    setWaypointIndex(bestIdx);
    highWaterIdxRef.current = bestIdx;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRoute]); // Intentionally excludes currentCoords — only fires on route change

  const isLastWaypoint = currentRoute ? waypointIndex >= currentRoute.length - 1 : false;

  return {
    arrowAngle,
    distanceToWaypoint,
    waypointIndex,
    isLastWaypoint,
    turnLabel,
  };
}
