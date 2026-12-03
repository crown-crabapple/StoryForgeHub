// The middle of the AI Workspace: the header of the current stage, the conversation picker, the messages (with thinking and tool cards), and the composer.
// Presentational: WorkspaceView.jsx owns the state (useAgentChat.js) and passes it down, so a test can render every state from fixtures.
import { useEffect, useId, useRef, useState } from 'react';
import { MarkdownView } from '../MarkdownView.jsx';
import { Link } from '../router.jsx';
import { AgentDot } from './AgentPipeline.jsx';
import { PATH_TOOLS, formatCost, isNearBottom, runLogRows, thinkingTokens, toolLabel, toolTree } from './agent-model.js';
import { workspaceHref } from './model.js';
import { limitsText, outcomeText } from './studio-model.js';

/**
 * The header: the stage's title, its agent, the files it works from (chips), the Continue button, and (below 1200 px) the Reader toggle.
 * @param {{ bookId: string, title: string, agent: string, chips?: { key: string, label: string, path: string }[], canContinue?: boolean, running?: boolean, onContinue?: () => void,
 *   readerOpen?: boolean, onReader?: () => void, limits?: { minutes: number, budget_usd: number | null } | null }} props `limits`: the time and spend limits chosen for this conversation, shown under the agent's name
 */
export function AgentHeader({ bookId, title, agent, chips = [], canContinue = true, running = false, onContinue = () => {}, readerOpen = false, onReader = () => {}, limits = null }) {
  return (
    <header className="aw-head">
      <div className="aw-head-id">
        <h1>{title}</h1>
        <p className="aw-head-agent">
          <AgentDot name={agent} />
          {agent}
        </p>
        {limits && <p className="aw-head-limits">Limits: {limitsText(limits)}</p>}
      </div>
      {chips.length > 0 && (
        <ul className="aw-chips" aria-label="Files the agent works from">
          {chips.map((c) => (
            <li key={c.key}>
              <Link to={workspaceHref(bookId, { section: 'docs', doc: c.path })} className="aw-file-chip">
                {c.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="aw-head-actions">
        <button type="button" className="btn aw-reader-toggle" aria-expanded={readerOpen} onClick={onReader}>
          Reader
        </button>
        {canContinue && (
          <button type="button" className="btn btn-primary" disabled={running} onClick={onContinue}>
            Continue
          </button>
        )}
      </div>
    </header>
  );
}

/** One tool call: its name in words, what it worked on, and whether it is running, done or failed; a sub-agent's tools are nested under their Task card. @param {{ tool: any }} props */
function ToolCard({ tool }) {
  const state = tool.ok === null || tool.ok === undefined ? 'running' : tool.ok ? 'done' : 'failed';
  return (
    <li className="aw-tool" data-state={state} data-tool={tool.name}>
      <div className="aw-tool-row">
        <span className="aw-tool-name">{toolLabel(tool.name)}</span>
        {tool.summary && (PATH_TOOLS.has(tool.name) ? <code className="aw-tool-detail">{tool.summary}</code> : <span className="aw-tool-detail">{tool.summary}</span>)}
        <span className="aw-tool-state">{state}</span>
      </div>
      {tool.children?.length > 0 && (
        <ul className="aw-tools aw-tools-nested" aria-label={`Inside ${toolLabel(tool.name)}`}>
          {tool.children.map((c) => (
            <ToolCard key={c.id} tool={c} />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The run log (ADR 0017): what the Story Engine made, updated or suggested in the run, and what it left alone because the author had edited it. Each title links to the item
 * (a suggestion and a kept item link to the Review queue). Nothing when the run made nothing.
 * @param {{ made?: any[] }} props
 */
export function RunLog({ made }) {
  const rows = runLogRows(made);
  if (rows.length === 0) return null;
  return (
    <ul className="aw-runlog" aria-label="What the Story Engine made in this run">
      {rows.map((r) => (
        <li key={r.key} className="aw-runlog-row" data-op={r.op}>
          <span className="aw-runlog-icon" aria-hidden="true">
            {r.icon}
          </span>
          <span className="aw-runlog-verb">{r.verb}</span>
          {r.op === 'refused' ? (
            <>
              <span>: </span>
              <Link to={r.href}>{r.title}</Link>
              <span>{r.note}</span>
            </>
          ) : (
            <>
              <span className="muted aw-runlog-kind">{r.kind}</span>
              <Link to={r.href}>{r.title}</Link>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** @param {{ message: any, agent: string, entryHref?: (id: string) => string }} props */
export function AgentMessage({ message, agent }) {
  const tree = toolTree(message.tools ?? []);
  const outcome = outcomeText(message.outcome);
  const empty = !message.text && !message.thinking && tree.length === 0 && !message.error && !outcome && !(message.made?.length > 0);
  return (
    <article className="aw-msg aw-msg-agent" aria-label={`${agent} message`} aria-busy={message.live && !message.done ? 'true' : undefined} data-live={message.live ? 'true' : undefined}>
      <p className="aw-who">
        <AgentDot name={agent} />
        {agent}
      </p>
      {message.thinking && (
        <details className="aw-thinking">
          <summary>
            Thinking <span className="aw-tok">{thinkingTokens(message.thinking)}</span>
          </summary>
          <p>{message.thinking}</p>
        </details>
      )}
      {tree.length > 0 && (
        <ul className="aw-tools" aria-label="Tool calls">
          {tree.map((t) => (
            <ToolCard key={t.id} tool={t} />
          ))}
        </ul>
      )}
      {message.text && <MarkdownView source={message.text} className="aw-md" />}
      <RunLog made={message.made} />
      {empty && message.live && <p className="aw-working muted">Working&hellip;</p>}
      {outcome && (
        <p className="aw-msg-outcome" data-outcome={message.outcome}>
          {outcome}
        </p>
      )}
      {message.error && (
        <p className="error aw-msg-error" role="alert">
          {message.error}
        </p>
      )}
      {formatCost(message.cost) && <p className="aw-cost">{formatCost(message.cost)}</p>}
    </article>
  );
}

/** @param {{ messages: any[], agent: string }} props */
export function MessageList({ messages, agent }) {
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  // Follow new text only while the reader is at the bottom; scrolling up to read stops it until they scroll back down or send a message.
  const follow = useRef(true);
  const count = useRef(0);
  useEffect(() => {
    const el = box.current;
    const sent = messages.length > count.current && messages[messages.length - 1]?.role === 'user';
    count.current = messages.length;
    if (sent) follow.current = true;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  return (
    <div
      ref={box}
      className="aw-messages"
      role="log"
      aria-label="Conversation"
      aria-live="polite"
      tabIndex={0}
      onScroll={(e) => {
        follow.current = isNearBottom(e.currentTarget);
      }}
    >
      {messages.length === 0 && <p className="muted aw-empty">Nothing here yet. Ask for the next step, or use Quick actions.</p>}
      {messages.map((m) =>
        m.role === 'user' ? (
          <div key={m.id} className="aw-msg aw-msg-user">
            <p>{m.text}</p>
          </div>
        ) : (
          <AgentMessage key={m.id} message={m} agent={agent} />
        ),
      )}
    </div>
  );
}

/** The conversation picker and "New conversation". @param {{ sessions: { id: string, title: string }[], sessionId: string | null, disabled?: boolean, onSelect: (id: string) => void, onNew: () => void }} props */
export function ConversationBar({ sessions, sessionId, disabled = false, onSelect, onNew }) {
  const id = useId();
  return (
    <div className="aw-convo">
      <label htmlFor={id} className="sr-only">
        Conversation
      </label>
      <select id={id} className="aw-convo-select" value={sessionId ?? ''} disabled={disabled || sessions.length === 0} onChange={(e) => onSelect(e.target.value)}>
        {sessions.length === 0 && <option value="">No conversations yet</option>}
        {sessions.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title || 'Untitled conversation'}
          </option>
        ))}
      </select>
      <span className="aw-convo-count">
        {sessions.length} {sessions.length === 1 ? 'conversation' : 'conversations'}
      </span>
      <button type="button" className="btn btn-small" disabled={disabled} onClick={onNew}>
        New conversation
      </button>
    </div>
  );
}

/**
 * The composer: Enter sends, Shift+Enter is a new line; Stop while a run is going; the model; Quick actions.
 * @param {{ agent: string, running: boolean, models: { id: string, label: string }[], model: string, onModel: (id: string) => void, quick: { id: string, label: string, prompt: string }[],
 *   onSend: (text: string) => Promise<boolean> | boolean | void, onStop: () => void }} props `onSend` resolves true when the message was accepted (the box is emptied then)
 */
export function Composer({ agent, running, models, model, onModel, quick, onSend, onStop }) {
  const [text, setText] = useState('');
  const [menu, setMenu] = useState(false);
  const fieldId = useId();
  const modelId = useId();
  const menuId = useId();
  async function submit(/** @type {string} */ value) {
    const body = value.trim();
    if (body === '' || running) return;
    const ok = await onSend(body);
    if (ok !== false && value === text) setText('');
  }
  return (
    <form
      className="aw-composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit(text);
      }}
    >
      <label htmlFor={fieldId} className="sr-only">
        Message {agent}
      </label>
      <div className="aw-input-row">
        <textarea
          id={fieldId}
          className="aw-input"
          rows={2}
          value={text}
          placeholder={`Message ${agent}…`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit(text);
            }
          }}
        />
        {running ? (
          <button type="button" className="btn aw-send" onClick={onStop}>
            Stop
          </button>
        ) : (
          <button type="submit" className="btn btn-primary aw-send" disabled={text.trim() === ''}>
            Send
          </button>
        )}
      </div>
      <div className="aw-input-meta">
        {models.length > 0 && (
          <>
            <label htmlFor={modelId} className="sr-only">
              Model
            </label>
            <select id={modelId} className="aw-model" value={model} disabled={running} onChange={(e) => onModel(e.target.value)}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </>
        )}
        <div className="aw-quick">
          <button type="button" className="btn btn-small" aria-expanded={menu} aria-controls={menu ? menuId : undefined} disabled={running} onClick={() => setMenu((o) => !o)}>
            Quick actions ▾
          </button>
          {menu && (
            <ul id={menuId} className="aw-quick-menu" aria-label="Quick actions" onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}>
              {quick.map((q) => (
                <li key={q.id}>
                  <button
                    type="button"
                    className="aw-quick-item"
                    onClick={() => {
                      setMenu(false);
                      onSend(q.prompt);
                    }}
                  >
                    {q.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </form>
  );
}

/**
 * The whole chat column body (below the header).
 * @param {{ agent: string, available: boolean, reason?: string | null, sessions: { id: string, title: string }[], sessionId: string | null, messages: any[], running: boolean, error?: string | null, readOnly?: boolean,
 *   models?: { id: string, label: string }[], model?: string, onModel?: (id: string) => void, quick: { id: string, label: string, prompt: string }[],
 *   onSend: (text: string) => Promise<boolean> | boolean | void, onStop: () => void, onSelect: (id: string) => void, onNew: () => void, workshop?: import('react').ReactNode }} props
 * `workshop`: the tool-less AI workshop, shown under the reason when the agent is not available
 */
export function AgentChat({ agent, available, reason = null, sessions, sessionId, messages, running, error = null, readOnly = false, models = [], model = '', onModel = () => {}, quick, onSend, onStop, onSelect, onNew, workshop = null }) {
  if (!available) {
    return (
      <div className="aw-chat">
        <section className="aw-unavailable" aria-labelledby="aw-unavailable-h">
          <h2 id="aw-unavailable-h">The agent is not available</h2>
          <p role="alert">{reason ?? 'The agent cannot be reached right now.'}</p>
          <p className="muted">The AI workshop below still works: it talks about the book but cannot read or change its files.</p>
        </section>
        {workshop}
      </div>
    );
  }
  return (
    <div className="aw-chat">
      <ConversationBar sessions={sessions} sessionId={sessionId} disabled={running || readOnly} onSelect={onSelect} onNew={onNew} />
      <MessageList messages={messages} agent={agent} />
      {error && (
        <p className="error aw-chat-error" role="alert">
          {error}
        </p>
      )}
      {readOnly ? (
        <p className="muted aw-chat-error">You can read the conversation here; only an owner or editor can send messages.</p>
      ) : (
        <Composer agent={agent} running={running} models={models} model={model} onModel={onModel} quick={quick} onSend={onSend} onStop={onStop} />
      )}
    </div>
  );
}

/**
 * The status line at the foot: what the agent is doing (idle, thinking, running a tool), what the conversation has cost, and the link to AI activity.
 * @param {{ bookId: string, agent: string, status: string, cost: number, running: boolean }} props
 */
export function AgentStatusBar({ bookId, agent, status, cost, running }) {
  return (
    <footer className="aw-status">
      <span className="aw-status-task" role="status">
        <span className="aw-status-dot" data-running={running ? 'true' : 'false'} aria-hidden="true" />
        {agent} · {status}
      </span>
      <span className="aw-status-fill" />
      <span className="aw-status-cost">{formatCost(cost) ? `This conversation ${formatCost(cost)}` : 'No cost yet'}</span>
      <Link to={workspaceHref(bookId, { section: 'activity' })} className="aw-status-link">
        AI activity
      </Link>
    </footer>
  );
}
