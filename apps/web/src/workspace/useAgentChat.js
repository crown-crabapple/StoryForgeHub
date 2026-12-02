import { useEffect, useRef, useState } from 'react';
import { createAgentController } from './agent-controller.js';

/** @type {import('./agent-controller.js').AgentState} */
const INITIAL = { agent: null, loading: true, sessionId: null, session: null, live: null, pendingUser: null, runId: null, running: false, lastMade: [], error: null, finished: 0, limits: null };

/**
 * The agent chat of one book: its state (see agent-controller.js) and the actions on it. `enabled` false (the AI module is off) loads nothing.
 * @param {string} bookId @param {{ enabled?: boolean, onRunFinished?: () => void }} [opts]
 */
export function useAgentChat(bookId, { enabled = true, onRunFinished = () => {} } = {}) {
  const [state, setState] = useState(INITIAL);
  const [controller, setController] = useState(/** @type {ReturnType<typeof createAgentController> | null} */ (null));
  const finished = useRef(onRunFinished);
  useEffect(() => {
    finished.current = onRunFinished;
  });
  useEffect(() => {
    if (!enabled) return undefined;
    const c = createAgentController({ bookId, onChange: setState, onRunFinished: () => finished.current() });
    setController(c);
    c.load();
    return () => {
      c.dispose();
      setController(null);
      setState(INITIAL);
    };
  }, [bookId, enabled]);
  return {
    state,
    send: (/** @type {string} */ text, /** @type {string | null} */ model, /** @type {{ minutes: number, budget_usd: number | null } | null} */ limits = null) => (controller ? controller.send(text, model, limits) : Promise.resolve(false)),
    cancel: () => controller?.cancel(),
    newSession: () => (controller ? controller.newSession() : Promise.resolve(false)),
    selectSession: (/** @type {string} */ id) => controller?.selectSession(id),
  };
}
