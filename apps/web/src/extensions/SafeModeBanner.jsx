import { useStatus } from '../status.jsx';

/** The words of the safe-mode banner. */
export const SAFE_MODE_TEXT = 'Safe mode: extensions are turned off.';

/** The banner itself, from GET /api/status `safeMode`. Nothing when safe mode is off. @param {{ safeMode: boolean }} props */
export function SafeModeNotice({ safeMode }) {
  if (safeMode !== true) return null;
  return (
    <aside role="status" className="banner banner-warning" aria-label="Safe mode">
      <strong>{SAFE_MODE_TEXT}</strong> Your own custom modes still work.
    </aside>
  );
}

/** The banner the shell shows while the server is running in safe mode (--safe-mode or STORYFORGE_SAFE_MODE=1). */
export function SafeModeBanner() {
  const { status } = useStatus();
  return <SafeModeNotice safeMode={status?.safeMode === true} />;
}
