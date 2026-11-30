import { Card } from '../home/parts.jsx';
import { ActivityList } from './ActivityList.jsx';
import { FEED_EMPTY_TEXT, FEED_OFF_TEXT, FEED_UNAVAILABLE_TEXT, feedModel } from './feed-model.js';

/**
 * The Activity card of Project Home. `state` is the { data, error, loading } of the feed read; a feed that cannot be read (not a member, server down) says so quietly.
 * @param {{ state: { data: any, error: string | null, loading: boolean }, now?: number }} props
 */
export function ActivityCard({ state, now }) {
  if (!state.loading && (state.error || state.data === null)) {
    return (
      <section className="sf-card home-card" aria-labelledby="home-feed-h">
        <div className="sf-card-head">
          <h2 id="home-feed-h" className="sf-card-title">
            Activity
          </h2>
        </div>
        <p className="home-note">{FEED_UNAVAILABLE_TEXT}</p>
      </section>
    );
  }
  const model = state.data ? feedModel(state.data) : null;
  return (
    <Card id="feed" title="Activity" state={state}>
      {model?.state === 'off' && <p className="home-note">{FEED_OFF_TEXT}</p>}
      {model?.state === 'empty' && <p className="home-note">{FEED_EMPTY_TEXT}</p>}
      {model?.state === 'rows' && <ActivityList rows={model.rows} now={now} />}
    </Card>
  );
}
