import { Canvas } from '@react-three/fiber';
import NavigationArrow from './NavigationArrow';

/**
 * ARCanvas — Transparent Three.js canvas composited over the camera feed.
 * Z-index 1 (above camera at 0, below HUD at 20).
 *
 * Props:
 *   arrowAngle          — degrees: bearing minus phone heading
 *   distanceToWaypoint  — meters to next waypoint
 *   isFinalWaypoint     — boolean: navigating to last route point
 */
export default function ARCanvas({ arrowAngle = 0, distanceToWaypoint = 999, isFinalWaypoint = false }) {
  return (
    <div className="ar-canvas-container">
      <Canvas
        gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
        camera={{ position: [0, 0, 5], fov: 55, near: 0.1, far: 100 }}
        style={{ background: 'transparent' }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
        }}
      >
        <ambientLight intensity={0.4} />
        <directionalLight position={[2, 5, 3]} intensity={0.8} castShadow />
        <NavigationArrow
          angle={arrowAngle}
          distanceToWaypoint={distanceToWaypoint}
          isFinalWaypoint={isFinalWaypoint}
        />
      </Canvas>
    </div>
  );
}
