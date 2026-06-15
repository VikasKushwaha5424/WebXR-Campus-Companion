import { useRef, useEffect } from 'react';

/**
 * CameraBackground — Full-screen <video> showing the rear camera feed.
 * Positioned at z-index 0 behind the Three.js canvas.
 *
 * Props:
 *   stream   — MediaStream from useARPermissions
 *   visible  — boolean: whether AR mode is active
 *   onReady  — callback(boolean): fires when video is actively playing (true) or stopped (false)
 */
export default function CameraBackground({ stream, visible, onReady }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (stream && visible) {
      video.srcObject = stream;

      // Fix #6: Track when video is actually rendering frames
      const handlePlaying = () => {
        if (onReady) onReady(true);
      };
      video.addEventListener('playing', handlePlaying);

      // Ensure playback starts (some browsers block autoplay without user gesture)
      video.play().catch(() => {
        /* autoplay blocked — user will see frozen first frame */
      });

      return () => {
        video.removeEventListener('playing', handlePlaying);
      };
    } else {
      video.srcObject = null;
      if (onReady) onReady(false);
    }
  }, [stream, visible, onReady]);

  // Reset ready state when component unmounts
  useEffect(() => {
    return () => {
      if (onReady) onReady(false);
    };
  }, [onReady]);

  if (!visible || !stream) return null;

  return (
    <video
      ref={videoRef}
      className="ar-video-background"
      autoPlay
      playsInline
      muted
    />
  );
}
