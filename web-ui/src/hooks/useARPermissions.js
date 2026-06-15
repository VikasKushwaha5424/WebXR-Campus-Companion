import { useState, useCallback, useRef, useEffect } from 'react';

/**
 * useARPermissions — Manages camera + device motion permissions for AR mode.
 *
 * Returns:
 *   cameraGranted  — boolean: camera permission was accepted
 *   motionGranted  — boolean: DeviceOrientationEvent permission was accepted (or auto-granted on non-iOS)
 *   cameraStream   — MediaStream | null: the live camera feed
 *   error          — string | null: human-readable permission error
 *   requestPermissions() — async fn that requests both permissions, returns { success }
 *   revokePermissions()  — stops camera stream and resets state
 */
export default function useARPermissions() {
  const [cameraGranted, setCameraGranted] = useState(false);
  const [motionGranted, setMotionGranted] = useState(false);
  const [cameraStream, setCameraStream] = useState(null);
  const [error, setError] = useState(null);
  const streamRef = useRef(null);
  const wakeLockRef = useRef(null);

  // Revoke: stop all tracks, release WakeLock, and reset state
  const revokePermissions = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    // Fix #5: Release WakeLock when exiting AR
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    setCameraStream(null);
    setCameraGranted(false);
    setError(null);
  }, []);

  // Request both camera and motion
  const requestPermissions = useCallback(async () => {
    setError(null);

    // --- Camera ---
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraStream(stream);
      setCameraGranted(true);
    } catch (err) {
      const msg =
        err.name === 'NotAllowedError'
          ? 'Camera permission denied. Please allow camera access in your browser settings.'
          : `Camera unavailable: ${err.message}`;
      setError(msg);
      setCameraGranted(false);
      return { success: false };
    }

    // --- Device Orientation (motion) ---
    let motionOk = true;
    if (
      typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function'
    ) {
      // iOS 13+ requires explicit permission
      try {
        const result = await DeviceOrientationEvent.requestPermission();
        motionOk = result === 'granted';
      } catch {
        motionOk = false;
      }
    }
    // On Android / desktop, DeviceOrientationEvent doesn't need permission
    setMotionGranted(motionOk);

    // Fix #5: Acquire WakeLock to prevent screen dimming during AR walk
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      }
    } catch { /* WakeLock not supported or failed */ }

    if (!motionOk) {
      // Non-fatal: we can fall back to GPS heading
      console.warn('DeviceOrientation permission denied — falling back to GPS heading.');
    }

    return { success: true };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, []);

  return {
    cameraGranted,
    motionGranted,
    cameraStream,
    error,
    requestPermissions,
    revokePermissions,
  };
}
