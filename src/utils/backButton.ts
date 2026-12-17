// Lets the phone's Back button (and the browser's) close an open panel, such as
// the cart or the order form, instead of leaving the site.
//
// While at least one panel is open, one extra history entry (a "marker") sits on
// top, with the same URL. Back removes the marker: we close the newest panel and,
// if others are still open, add the marker again. When the last panel closes by
// its own button, we remove the marker ourselves, so Back works normally again.
import { useEffect, useRef } from 'react';

const MARKER_KEY = '__tlOverlay';

interface Entry {
  id: number;
  close: () => void;
}

const stack: Entry[] = [];
let nextId = 1;
let markerActive = false;
let listening = false;
let cleanupScheduled = false;

function isSupported(): boolean {
  return typeof window !== 'undefined' && window.location.protocol !== 'file:' && !!window.history;
}

function currentStateIsMarker(): boolean {
  const state = window.history.state as Record<string, unknown> | null;
  return Boolean(state && state[MARKER_KEY]);
}

function pushMarker(): void {
  const prev = (window.history.state as Record<string, unknown> | null) || {};
  window.history.pushState({ ...prev, [MARKER_KEY]: true }, '', window.location.href);
  markerActive = true;
}

function onPopState(): void {
  if (!markerActive) return;
  // Back was pressed: the marker is gone.
  markerActive = false;
  const top = stack.pop();
  if (stack.length > 0) pushMarker();
  top?.close();
}

function ensureListener(): void {
  if (listening) return;
  window.addEventListener('popstate', onPopState);
  listening = true;
}

function scheduleMarkerCleanup(): void {
  if (cleanupScheduled) return;
  cleanupScheduled = true;
  // Wait a moment: another panel may open right after this one closes
  // (order form -> confirmation); it then keeps the same marker.
  setTimeout(() => {
    cleanupScheduled = false;
    if (stack.length > 0 || !markerActive) return;
    markerActive = false;
    // Only go back if the marker is still the current entry. If the page moved
    // on (a product link opened), going back would undo that move.
    if (currentStateIsMarker()) window.history.back();
  }, 0);
}

function register(close: () => void): number {
  ensureListener();
  const id = nextId++;
  stack.push({ id, close });
  if (!markerActive || !currentStateIsMarker()) pushMarker();
  return id;
}

function unregister(id: number): void {
  const index = stack.findIndex((e) => e.id === id);
  if (index === -1) return; // already closed by Back
  stack.splice(index, 1);
  if (stack.length === 0) scheduleMarkerCleanup();
}

/** While `isOpen` is true, the Back button calls `onClose` instead of leaving the page. */
export function useBackButtonClose(isOpen: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!isOpen || !isSupported()) return;
    const id = register(() => closeRef.current());
    return () => unregister(id);
  }, [isOpen]);
}
