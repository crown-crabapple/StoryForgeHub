// The studio's explorer and inspector slots that pages fill through React portals (V3 Phase 2).
//
// StudioShell renders two stable DOM elements (explorer slot, inspector region) and provides them through ShellRegionsContext. A page wraps what belongs in the
// explorer in <ShellExplorer label> and what belongs on the right in <ShellInspector label>. In the studio the content is portalled into the slot, so the React
// tree stays under the page (page contexts such as the editor bridge keep working) and nothing remounts when the shell shows or hides a panel.
// Outside the studio (the classic shell, tests without the provider) both components render their children exactly in place.
//
// Test seam: server rendering has no portals and no elements yet. With `inline: true` in the context value (StudioShell's `inlineRegions` prop) the wrapped content
// is rendered in place instead of nothing, so SSR tests can check the studio markup (the wrapper element, its label, the landmarks). Without the seam a studio render
// with no element yet draws nothing (the first client render, before the slots are attached).
import { createContext, useContext, useEffect } from 'react';
import { createPortal } from 'react-dom';

/**
 * @typedef {{ inStudio: true, explorerEl: HTMLElement | null, inspectorEl: HTMLElement | null, registerInspector: () => () => void, formatEl?: HTMLElement | null, referenceEl?: HTMLElement | null, setHasReference?: (on: boolean) => void, setSceneLabel?: Function, inline?: boolean }} ShellRegions
 * @type {import('react').Context<ShellRegions | null>}
 */
export const ShellRegionsContext = createContext(null);

/** Is this component inside the studio shell (so its explorer and inspector go to the shell's regions)? */
export function useInStudio() {
  return useContext(ShellRegionsContext)?.inStudio === true;
}

/**
 * Put `children` in the studio explorer, before Recent, inside `<section class="studio-explorer-page" aria-label={label}>`.
 * Outside the studio: `children`, unchanged and in place.
 * @param {{ label: string, children?: import('react').ReactNode }} props
 */
export function ShellExplorer({ label, children }) {
  const ctx = useContext(ShellRegionsContext);
  if (!ctx || ctx.inStudio !== true) return children ?? null;
  const body = (
    <section className="studio-explorer-page" aria-label={label}>
      {children}
    </section>
  );
  if (ctx.explorerEl) return createPortal(body, ctx.explorerEl);
  return ctx.inline === true ? body : null;
}

/**
 * Put `children` in the studio inspector (the right region), inside `<aside class="studio-inspector-page" aria-label={label}>`, and tell the shell an inspector is
 * present (it then shows the "Details" toggle and the region). Outside the studio: `children`, unchanged and in place.
 * @param {{ label: string, children?: import('react').ReactNode }} props
 */
export function ShellInspector({ label, children }) {
  const ctx = useContext(ShellRegionsContext);
  const register = ctx?.inStudio === true ? ctx.registerInspector : null;
  useEffect(() => (register ? register() : undefined), [register]);
  if (!ctx || ctx.inStudio !== true) return children ?? null;
  const body = (
    <aside className="studio-inspector-page" aria-label={label}>
      {children}
    </aside>
  );
  if (ctx.inspectorEl) return createPortal(body, ctx.inspectorEl);
  return ctx.inline === true ? body : null;
}
