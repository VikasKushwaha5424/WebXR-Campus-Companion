import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { DoubleSide } from 'three';

/**
 * NavigationArrow — 3D directional arrow rendered in the AR canvas.
 *
 * Props:
 *   angle              — degrees: bearing-to-waypoint minus phone heading
 *   distanceToWaypoint — meters to the next waypoint
 *   isFinalWaypoint    — boolean: true when navigating to the last point on the route
 */
export default function NavigationArrow({ angle = 0, distanceToWaypoint = 999, isFinalWaypoint = false }) {
  const groupRef = useRef();
  const smoothRotation = useRef(0);
  const pulsePhase = useRef(0);

  useFrame((_, delta) => {
    if (!groupRef.current) return;

    // --- Fix #8: Snap to nearest 45° for rock-solid feel on straight roads ---
    const SNAP_ANGLES = [0, 45, 90, 135, 180, -135, -90, -45];
    const snapped = SNAP_ANGLES.reduce((best, a) => {
      const diffA = ((angle - a) % 360 + 540) % 360 - 180; // normalize to [-180, 180]
      const diffB = ((angle - best) % 360 + 540) % 360 - 180;
      return Math.abs(diffA) < Math.abs(diffB) ? a : best;
    });
    const target = (-snapped * Math.PI) / 180;

    // Shortest-path angle wrapping to avoid 360° spin
    let diff = target - smoothRotation.current;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;

    smoothRotation.current += diff * Math.min(1, delta * 4);
    groupRef.current.rotation.y = smoothRotation.current;

    // --- Waypoint proximity animations ---
    const dist = distanceToWaypoint;

    if (dist < 15) {
      // Pulse scale when within 15 m
      pulsePhase.current += delta * 4;
      const pulse = 1 + 0.15 * Math.sin(pulsePhase.current);
      groupRef.current.scale.setScalar(pulse);
    } else {
      pulsePhase.current = 0;
      groupRef.current.scale.setScalar(1);
    }

    if (dist < 5) {
      // Tilt downward + fade when very close
      groupRef.current.rotation.x = 0.2;
      const opacity = Math.max(0, dist / 5);
      groupRef.current.traverse((child) => {
        if (child.material) {
          child.material.opacity = opacity;
          child.material.transparent = true;
        }
      });
    } else {
      groupRef.current.rotation.x = 0;
      groupRef.current.traverse((child) => {
        if (child.material && child.material.opacity !== 1) {
          child.material.opacity = 1;
        }
      });
    }
  });

  // Arrival rings for the final destination
  if (isFinalWaypoint && distanceToWaypoint < 10) {
    return (
      <group ref={groupRef} position={[0, -0.3, -2]}>
        <ArrivalRings />
      </group>
    );
  }

  return (
    <group ref={groupRef} position={[0, -0.3, -2]}>
      {/* Shaft */}
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.04, 0.04, 0.6, 8]} />
        <meshStandardMaterial color="#4CAF50" emissive="#4CAF50" emissiveIntensity={0.3} />
      </mesh>

      {/* Head (cone) */}
      <mesh position={[0, 0, -0.44]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
        <coneGeometry args={[0.14, 0.28, 8]} />
        <meshStandardMaterial color="#4CAF50" emissive="#4CAF50" emissiveIntensity={0.4} />
      </mesh>

      {/* Glow ring */}
      <mesh position={[0, 0, -0.44]} rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.16, 0.28, 16]} />
        <meshStandardMaterial
          color="#4CAF50"
          transparent
          opacity={0.25}
          emissive="#4CAF50"
          emissiveIntensity={0.2}
          side={DoubleSide}
        />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------
   ArrivalRings — expanding concentric rings shown when you reach
   the final destination (< 10 m away).
   ------------------------------------------------------------------ */
function ArrivalRings() {
  const ring1 = useRef();
  const ring2 = useRef();
  const ring3 = useRef();
  const phase = useRef(0);

  useFrame((_, delta) => {
    phase.current += delta;
    const t = phase.current;
    [ring1, ring2, ring3].forEach((ref, i) => {
      if (!ref.current) return;
      const offset = i * 0.6;
      const s = 1 + 0.5 * Math.sin(t * 2 + offset);
      ref.current.scale.setScalar(s);
      ref.current.material.opacity = 0.5 * (1 - (s - 1));
    });
  });

  const ringMaterial = (
    <meshStandardMaterial
      color="#4CAF50"
      emissive="#4CAF50"
      emissiveIntensity={0.6}
      transparent
      opacity={0.5}
      side={DoubleSide}
    />
  );

  return (
    <>
      <mesh ref={ring1}>
        <ringGeometry args={[0.2, 0.25, 32]} />
        {ringMaterial}
      </mesh>
      <mesh ref={ring2}>
        <ringGeometry args={[0.3, 0.35, 32]} />
        {ringMaterial}
      </mesh>
      <mesh ref={ring3}>
        <ringGeometry args={[0.4, 0.45, 32]} />
        {ringMaterial}
      </mesh>
    </>
  );
}
