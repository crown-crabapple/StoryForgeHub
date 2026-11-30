// A vertical resize handle for a side panel of the studio (explorer on the left, inspector on the right). A real separator: focusable, role=separator with
// aria-valuenow, resized with the pointer (drag) and the keyboard (arrows, Shift for big steps, Home and End for the limits). It does not save anything itself:
// `onChange(width, commit)` is called for every step, with commit=false while a drag is in progress and commit=true when a key press or a drag ends.
import { useRef } from 'react';

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/**
 * The width a key press asks for, or null when the key is not a resize key (or a modifier other than Shift is held). Pure.
 * `side` is the side the panel is on: the panel grows toward the page, so ArrowRight grows a left panel and ArrowLeft grows a right one.
 * @param {{ key: string, shiftKey?: boolean, altKey?: boolean, ctrlKey?: boolean, metaKey?: boolean }} e
 * @param {{ value: number, min: number, max: number, step: number, side?: 'left' | 'right' }} r @returns {number | null}
 */
export function resizeKeyWidth(e, { value, min, max, step, side = 'left' }) {
  if (e.altKey || e.ctrlKey || e.metaKey) return null;
  const big = e.shiftKey ? step * 4 : step;
  const grow = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
  const shrink = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
  let next = null;
  if (e.key === grow) next = value + big;
  else if (e.key === shrink) next = value - big;
  else if (e.key === 'Home') next = min;
  else if (e.key === 'End') next = max;
  return next === null ? null : clamp(next, min, max);
}

/**
 * The width after dragging the pointer from `startX` to `x`. Pure.
 * @param {{ startX: number, startValue: number, x: number, min: number, max: number, side?: 'left' | 'right' }} d
 */
export function dragWidth({ startX, startValue, x, min, max, side = 'left' }) {
  const dx = side === 'left' ? x - startX : startX - x;
  return clamp(Math.round(startValue + dx), min, max);
}

/**
 * @param {{ label: string, value: number, min: number, max: number, step: number, side?: 'left' | 'right', onChange: (width: number, commit: boolean) => void }} props
 *   `label`: what the separator is called ("Resize the explorer"). `side`: which side of the page the panel is on (default 'left').
 */
export function ResizeHandle({ label, value, min, max, step, side = 'left', onChange }) {
  const drag = useRef(/** @type {{ startX: number, startValue: number } | null} */ (null));
  const at = (e) => (drag.current ? dragWidth({ ...drag.current, x: e.clientX, min, max, side }) : null);

  function onKeyDown(e) {
    const next = resizeKeyWidth(e, { value, min, max, step, side });
    if (next === null) return;
    e.preventDefault();
    onChange(next, true);
  }
  function onPointerDown(e) {
    if (e.button !== 0) return;
    drag.current = { startX: e.clientX, startValue: value };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }
  function onPointerMove(e) {
    const w = at(e);
    if (w !== null) onChange(w, false);
  }
  function onPointerUp(e) {
    const w = at(e);
    if (w === null) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    onChange(w, true);
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${value} pixels wide`}
      className="resize-handle"
      data-side={side}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    />
  );
}
