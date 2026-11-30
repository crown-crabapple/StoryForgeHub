// Project Home: the small shared pieces of its cards (a read with a test seam, the card frame, number formats, decorative icons).
import { useApi } from '../api.js';

export const nf = new Intl.NumberFormat('en-US');
export const words = (n) => `${nf.format(n)} ${n === 1 ? 'word' : 'words'}`;
export const signed = (n) => (n > 0 ? `+${nf.format(n)}` : nf.format(n));

/**
 * One read. `injected` (a { data, error, loading } state) replaces the fetch: the test seam. `refreshKey` reads again when it changes.
 * @param {string | null} url @param {{ data?: any, error?: string | null, loading?: boolean } | undefined} injected @param {string} [refreshKey]
 */
export function useTile(url, injected, refreshKey = '') {
  const live = useApi(injected === undefined ? url : null, refreshKey);
  if (injected !== undefined) return { data: injected.data ?? null, error: injected.error ?? null, loading: injected.loading === true };
  return live;
}

/** A card: a labelled section; says "Loading" or "Not available" instead of its body when it has none. */
export function Card({ id, title, icon = null, count = null, state, children }) {
  const head = `home-${id}-h`;
  let body;
  if (state?.loading) body = <p className="home-note">Loading...</p>;
  else if (state && (state.error || state.data === null)) body = <p className="home-note">Not available.</p>;
  else body = children;
  return (
    <section className="sf-card home-card" aria-labelledby={head}>
      <div className="sf-card-head">
        {icon}
        <h2 id={head} className="sf-card-title">
          {title}
        </h2>
        {count !== null && count !== undefined && <span className="sf-count">{count}</span>}
      </div>
      {body}
    </section>
  );
}

export function Meter({ label, value, text }) {
  return (
    <div className="home-meter">
      <div className="sf-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <div className="sf-progress-fill" style={{ width: `${value}%` }} />
      </div>
      <span className="home-meter-text">{text}</span>
    </div>
  );
}

const svg = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false', className: 'home-icon' };
export const PlayIcon = () => (
  <svg {...svg}>
    <circle cx="12" cy="12" r="9" />
    <path d="M10 8l6 4-6 4z" />
  </svg>
);
export const CheckIcon = () => (
  <svg {...svg}>
    <path d="M5 12l5 5 9-10" />
  </svg>
);
export const WarnIcon = () => (
  <svg {...svg}>
    <path d="M12 3l10 18H2z" />
    <path d="M12 10v5M12 18v.01" />
  </svg>
);
export const LinkIcon = () => (
  <svg {...svg}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </svg>
);
