// The agent chat's moving parts without React: load the agent and its conversations, send a message, poll the run's events every ~400 ms while it is live
// (each batch is folded into one live agent message), and when the run is done fetch the conversation again. A React hook (useAgentChat.js) only mirrors `state`;
// a test can drive this with a mocked fetch.
import { sendRequest } from '../continuity/requests.js';
import { setAgentRunning } from './agent-activity.js';
import { agentUrl, applyEvents, cancelRequest, emptyLive, eventsUrl, explainAgentFailure, messageRequest, newSessionRequest, sessionUrl, titleFrom } from './agent-model.js';

export const POLL_MS = 400;
/** Polls that may fail one after the other before the chat stops waiting for the run. */
const MAX_FAILED_POLLS = 5;

/** @typedef {{ agent: any | null, loading: boolean, sessionId: string | null, session: any | null, live: ReturnType<typeof emptyLive> | null, pendingUser: any | null, runId: string | null, running: boolean, lastMade: any[], error: string | null, finished: number, limits: { minutes: number, budget_usd: number | null } | null }} AgentState */

/** GET a JSON answer; null on any failure or a 404. @param {string} url */
async function getJson(url) {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * @param {{ bookId: string, pollMs?: number, delay?: (ms: number) => Promise<void>, onChange?: (s: AgentState) => void, onRunFinished?: () => void }} opts
 * `delay` is the wait between polls (a test passes one that returns at once); `onRunFinished` runs after the conversation was fetched again (the caller refreshes what the agent may have changed)
 */
export function createAgentController({ bookId, pollMs = POLL_MS, delay = (ms) => new Promise((r) => setTimeout(r, ms)), onChange = () => {}, onRunFinished = () => {} }) {
  /** @type {AgentState} */
  let state = { agent: null, loading: true, sessionId: null, session: null, live: null, pendingUser: null, runId: null, running: false, lastMade: [], error: null, finished: 0, limits: null };
  /** The limits chosen for each conversation (kept here for the page's lifetime); later messages of a conversation reuse them. @type {Map<string, { minutes: number, budget_usd: number | null }>} */
  const limitsOf = new Map();
  let disposed = false;
  let pollId = 0;
  const set = (/** @type {Partial<AgentState>} */ patch) => {
    state = { ...state, ...patch };
    if (!disposed) onChange(state);
  };

  async function loadSession(/** @type {string} */ id) {
    const session = await getJson(sessionUrl(bookId, id));
    if (disposed) return null;
    set({ sessionId: id, session, limits: limitsOf.get(id) ?? null });
    return session;
  }

  /** The agent's answer again (the conversation list, whether a run is going). */
  async function refreshAgent() {
    const agent = await getJson(agentUrl(bookId));
    if (!disposed && agent) set({ agent });
    return agent;
  }

  /** Poll one run to its end, folding the events into the live message; then fetch the conversation again. */
  async function follow(/** @type {string} */ runId) {
    const mine = ++pollId;
    let from = 0;
    let failures = 0;
    let live = state.live ?? emptyLive();
    setAgentRunning(bookId, true);
    set({ runId, running: true, live, lastMade: [] });
    while (!disposed && mine === pollId) {
      const res = await getJson(eventsUrl(bookId, runId, from));
      if (disposed || mine !== pollId) return;
      if (!res) {
        failures += 1;
        if (failures >= MAX_FAILED_POLLS) {
          set({ error: 'Lost contact with the agent. What it did so far is kept; reload to see the rest.' });
          break;
        }
        await delay(pollMs);
        continue;
      }
      failures = 0;
      const events = Array.isArray(res.events) ? res.events : [];
      live = applyEvents(live, events);
      from = Number.isInteger(res.next) ? res.next : from + events.length;
      set({ live });
      if (res.done || live.done) break;
      await delay(pollMs);
    }
    if (disposed || mine !== pollId) return;
    const id = state.sessionId;
    if (id) await loadSession(id);
    await refreshAgent();
    if (disposed || mine !== pollId) return;
    setAgentRunning(bookId, false);
    set({ running: false, runId: null, live: null, lastMade: live.made ?? [], pendingUser: null, finished: state.finished + 1 });
    onRunFinished();
  }

  return {
    get state() {
      return state;
    },

    /** Load the agent and its conversations; open the running one, else the newest; follow a run that is already going. */
    async load() {
      set({ loading: true });
      const agent = await refreshAgent();
      if (disposed) return;
      const running = agent?.running ?? null;
      const id = running?.session_id ?? agent?.sessions?.[0]?.id ?? null;
      if (id) await loadSession(id);
      if (disposed) return;
      set({ loading: false });
      if (running?.run_id) await follow(running.run_id);
    },

    async selectSession(/** @type {string} */ id) {
      if (state.running) return;
      set({ error: null });
      await loadSession(id);
    },

    /** A new, empty conversation. @returns {Promise<boolean>} */
    async newSession() {
      if (state.running) return false;
      const { status, json } = await sendRequest(newSessionRequest(bookId));
      if (status !== 201 || !json?.id) {
        set({ error: explainAgentFailure(status, json) });
        return false;
      }
      set({ error: null, sessionId: json.id, session: { id: json.id, title: json.title ?? '', messages: [] }, limits: null });
      await refreshAgent();
      return true;
    },

    /**
     * Send a message (a conversation is made first when none is open), then follow the run. Resolves when the message was accepted, not when the run ends.
     * `limits` ({ minutes, budget_usd }) are the ones the author confirmed; they are kept for this conversation and sent again with its later messages.
     * @param {string} text @param {string | null} [model] @param {{ minutes: number, budget_usd: number | null } | null} [limits] @returns {Promise<boolean>}
     */
    async send(text, model = null, limits = null) {
      const body = text.trim();
      if (body === '' || state.running) return false;
      set({ error: null });
      let id = state.sessionId;
      if (!id) {
        const made = await sendRequest(newSessionRequest(bookId, titleFrom(body)));
        if (made.status !== 201 || !made.json?.id) {
          set({ error: explainAgentFailure(made.status, made.json) });
          return false;
        }
        id = /** @type {string} */ (made.json.id);
        set({ sessionId: id, session: { id, title: made.json.title ?? '', messages: [] } });
      }
      const chosen = limits ?? limitsOf.get(id) ?? null;
      const { status, json } = await sendRequest(messageRequest(bookId, id, { text: body, model, limits: chosen }));
      if (status !== 202 || !json?.run_id) {
        set({ error: explainAgentFailure(status, json) });
        return false;
      }
      if (chosen) limitsOf.set(id, chosen);
      set({ pendingUser: { id: 'pending', role: 'user', text: body, at: new Date().toISOString() }, live: emptyLive(), running: true, runId: json.run_id, limits: chosen });
      follow(json.run_id);
      return true;
    },

    /** Ask the server to stop the run; the poll goes on until it reports done. */
    async cancel() {
      if (!state.runId) return;
      const { status, json } = await sendRequest(cancelRequest(bookId, state.runId));
      if (status !== 200) set({ error: explainAgentFailure(status, json) });
    },

    /** Wait for the run being followed (a test awaits this after send). */
    idle() {
      return new Promise((resolve) => {
        const tick = () => (state.running ? setTimeout(tick, 1) : resolve(state));
        tick();
      });
    },

    dispose() {
      disposed = true;
      pollId += 1;
      setAgentRunning(bookId, false);
    },
  };
}
