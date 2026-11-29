// The one panel registry of the running app: features register their explorer and inspector contributions here.
import { createElement } from 'react';
import { Connections } from './Connections.jsx';
import { createPanelRegistry } from './panel-registry.js';

export const panelRegistry = createPanelRegistry({ onError: (id, e) => console.warn(`StoryForge: panel ${id} condition failed`, e) });

// Connections: what the selected object links to and what links to it. Sits above other explorer contributions; shown only while something is selected.
panelRegistry.register({
  id: 'core.connections',
  region: 'explorer',
  title: 'Connections',
  priority: 100,
  when: (selection) => selection !== null && selection !== undefined,
  render: ({ bookId, selection }) => createElement(Connections, { bookId, selection }),
});
