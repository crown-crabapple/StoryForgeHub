import { Component } from 'react';

/** Keeps one broken panel contribution from taking the shell down. Never wraps a page. */
export class ContributionBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.warn('StoryForge: a panel failed to render', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="status" className="contribution-unavailable">
        This panel is unavailable.{' '}
        <button type="button" className="btn" onClick={() => this.setState({ failed: false })}>
          Try again
        </button>
      </div>
    );
  }
}
