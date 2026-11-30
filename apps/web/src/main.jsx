import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installFocusRestore } from './shell/focus-restore.js';
// Self-hosted fonts (no request leaves the app): Inter for the UI, Literata for headings and prose.
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/literata/wght.css';
import '@fontsource-variable/literata/wght-italic.css';
import './theme/tokens.css';
import './theme/base.css';
import './theme/cards.css';
import { App } from './App.jsx';
import './styles.css';
import './insights/insights.css';
import './canvas/canvas.css';
import './chapter/chapter.css';
import './workspace/workspace.css';
import './platform/platform.css';
import './platform/palette-search.css';
import './home/home.css';
import './series/series.css';
import './revise/review-queue.css';
import './world/world-graph.css';
import './notes/ideas.css';
import './publish/publish.css';
import './platform/studio-world.css';
import './platform/studio-plan.css';
import './platform/studio-develop.css';
import './platform/studio-revise.css';
import './platform/studio-publish.css';
import './responsive.css';

installFocusRestore();
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
