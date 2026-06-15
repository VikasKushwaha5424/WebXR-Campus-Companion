/**
 * EnterARButton — Toggle button for entering / exiting AR navigation mode.
 * Shown in the HUD action bar only when a route is active.
 *
 * Props:
 *   arMode        — boolean: current AR state
 *   onToggle      — () => void: called to enter or exit AR
 *   disabled      — boolean: grayed out (e.g. camera denied)
 *   disabledTip   — string: tooltip when disabled
 */
export default function EnterARButton({ arMode, onToggle, disabled = false, disabledTip = '' }) {
  return (
    <button
      className={`hud-btn enter-ar-btn ${arMode ? 'active ar-active' : ''}`}
      onClick={disabled ? undefined : onToggle}
      title={disabled ? disabledTip : arMode ? 'Exit AR view' : 'Enter AR view'}
      disabled={disabled}
    >
      {arMode ? '✕' : 'AR'}
    </button>
  );
}
