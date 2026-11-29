// The one panel registry of the running app: features register their explorer and inspector contributions here.
import { createPanelRegistry } from './panel-registry.js';

export const panelRegistry = createPanelRegistry({ onError: (id, e) => console.warn(`StoryForge: panel ${id} condition failed`, e) });
