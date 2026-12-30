import { useEffect, useRef } from 'react';
import { NAV_EVENT } from '../nav-event.js';

function close(event) {
  const node = event.currentTarget.closest('details');
  node.open = false;
  node.querySelector('summary').focus();
}

// Native disclosure keeps links and controls in the normal tab order.
export function Disclosure({ label, children, className }) {
  const root = useRef(null);
  useEffect(() => {
    const node = root.current;
    const dismiss = (event) => {
      if (node.open && !node.contains(event.target) && !event.target.closest?.('[role="dialog"]')) node.open = false;
    };
    const onNavigate = () => { node.open = false; };
    window.addEventListener(NAV_EVENT, onNavigate);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      window.removeEventListener(NAV_EVENT, onNavigate);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, []);
  return (
    <details className={`studio-disclosure ${className}`} ref={root} onKeyDown={(e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && root.current.open) {
        e.preventDefault();
        close(e);
      }
    }}>
      <summary>{label}</summary>
      <div className="studio-disclosure-body">{typeof children === 'function' ? children(close) : children}</div>
    </details>
  );
}
