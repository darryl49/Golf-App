import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="light-screen">
          <h1 className="screen-title">This screen could not load</h1>
          <p className="muted">Go back and open the Scorecard again. Your hole scores are still saved.</p>
          <a className="btn" href="/" style={{ textDecoration: 'none', display: 'grid', placeItems: 'center' }}>Home</a>
        </div>
      );
    }
    return this.props.children;
  }
}
