import type React from 'react';

/**
 * True for an ordinary left click with no key held. Links handle that click in
 * the page; Ctrl/Cmd/middle clicks keep their usual "open in a new tab".
 */
export function isPlainLeftClick(e: React.MouseEvent): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
