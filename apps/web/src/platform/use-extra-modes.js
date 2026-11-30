// The modes beyond the built-in ones, as the shell uses them: the author's custom modes, then the modes of approved extensions. React hook, no DOM.
import { useMemo } from 'react';
import { useExtensions } from '../extensions/ExtensionsContext.jsx';
import { extraModes } from './mode-registry.js';
import { customModesOf } from './workspace-state.js';
import { useWorkspace } from './WorkspaceContext.jsx';

/** @returns {import('./mode-registry.js').Mode[]} custom modes first, then extension modes (a stable array until either changes) */
export function useExtraModes() {
  const { workspace } = useWorkspace();
  const { active } = useExtensions();
  const custom = workspace.customModes;
  return useMemo(() => extraModes(customModesOf({ customModes: custom }), active.modes), [custom, active]);
}
