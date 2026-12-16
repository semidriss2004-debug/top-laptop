// ============================================================================
// ARABIC FOR THE ADMIN PANELS
// ----------------------------------------------------------------------------
// The admin screens are written in French. When Arabic is selected, this
// translator replaces every French phrase it knows (src/i18n/adminAr.*) in the
// admin DOM: text, placeholders, titles and the browser's confirm/alert boxes.
// Text that is data (product names, customers, amounts) is left as it is.
// Printed commercial documents (marked data-admin-i18n="off") stay in French.
// Switching back to French restores the original text.
// ============================================================================
import { useEffect } from 'react';
import { ADMIN_AR_PART1 } from './adminAr.part1';
import { ADMIN_AR_PART2, ADMIN_AR_TEMPLATES } from './adminAr.part2';

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

const DICT: Map<string, string> = new Map(
  Object.entries({ ...ADMIN_AR_PART1, ...ADMIN_AR_PART2 }).map(([fr, ar]) => [norm(fr), ar])
);

const TEMPLATES: Array<{ re: RegExp; ar: string }> = ADMIN_AR_TEMPLATES.map(([fr, ar]) => {
  const escaped = norm(fr)
    .split(/(\{\d+\})/)
    .map((part) => (/^\{\d+\}$/.test(part) ? '(.+?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('');
  return { re: new RegExp(`^${escaped}$`), ar };
});

/** Arabic for a French admin phrase, or null when unknown. Keeps outer spaces. */
export function translateAdminText(value: string): string | null {
  if (!value || !/[A-Za-zÀ-ÿ]/.test(value)) return null;
  const core = norm(value);
  if (!core) return null;
  let ar = DICT.get(core) ?? null;
  if (ar === null) {
    for (const t of TEMPLATES) {
      const m = core.match(t.re);
      if (m) {
        ar = t.ar.replace(/\{(\d+)\}/g, (_, i) => m[Number(i) + 1] ?? '');
        break;
      }
    }
  }
  if (ar === null) return null;
  const lead = value.match(/^\s*/)?.[0] ?? '';
  const trail = value.match(/\s*$/)?.[0] ?? '';
  return lead + ar + trail;
}

const ATTRS = ['placeholder', 'title', 'aria-label'] as const;
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE']);

function isExcluded(node: Node, forAttributes = false): boolean {
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!el) return true;
  // A textarea's typed content stays as is, but its placeholder is translated.
  if (SKIP_TAGS.has(el.tagName) && !(forAttributes && el.tagName === 'TEXTAREA')) return true;
  // The nearest data-admin-i18n marker decides ("off" = keep French).
  return el.closest('[data-admin-i18n]')?.getAttribute('data-admin-i18n') === 'off';
}

/**
 * Translates the admin DOM under `root` to Arabic while `enabled` is true, and
 * keeps translating what React renders later. Restores French when disabled.
 */
export function useAdminArabic(root: HTMLElement | null, enabled: boolean): void {
  useEffect(() => {
    if (!root || !enabled) return;

    const textOriginal = new Map<Text, { fr: string; ar: string }>();
    const attrOriginal = new Map<Element, Record<string, { fr: string; ar: string }>>();

    const doText = (node: Text) => {
      if (isExcluded(node)) return;
      const value = node.nodeValue || '';
      const known = textOriginal.get(node);
      if (known && value === known.ar) return; // our own translation
      const ar = translateAdminText(value);
      if (ar !== null && ar !== value) {
        textOriginal.set(node, { fr: value, ar });
        node.nodeValue = ar;
      } else if (known) {
        textOriginal.delete(node);
      }
    };

    const doAttrs = (el: Element) => {
      if (isExcluded(el, true)) return;
      for (const attr of ATTRS) {
        const value = el.getAttribute(attr);
        if (!value) continue;
        const rec = attrOriginal.get(el) || {};
        if (rec[attr] && rec[attr].ar === value) continue;
        const ar = translateAdminText(value);
        if (ar !== null && ar !== value) {
          rec[attr] = { fr: value, ar };
          attrOriginal.set(el, rec);
          el.setAttribute(attr, ar);
        }
      }
    };

    const walk = (start: Node) => {
      if (start.nodeType === Node.TEXT_NODE) {
        doText(start as Text);
        return;
      }
      if (start.nodeType !== Node.ELEMENT_NODE) return;
      doAttrs(start as Element);
      const tw = document.createTreeWalker(start, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      let n: Node | null = tw.nextNode();
      while (n) {
        if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
        else doAttrs(n as Element);
        n = tw.nextNode();
      }
    };

    walk(root);
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData') doText(m.target as Text);
        else if (m.type === 'attributes') doAttrs(m.target as Element);
        else m.addedNodes.forEach((n) => walk(n));
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...ATTRS],
    });

    // Browser dialogs (confirm / alert / prompt) raised by the admin screens.
    const original = { confirm: window.confirm, alert: window.alert, prompt: window.prompt };
    const tr = (msg?: unknown) => (typeof msg === 'string' ? translateAdminText(msg) ?? msg : msg);
    window.confirm = (msg?: string) => original.confirm.call(window, tr(msg) as string);
    window.alert = (msg?: unknown) => original.alert.call(window, tr(msg));
    window.prompt = (msg?: string, def?: string) => original.prompt.call(window, tr(msg) as string, def);

    return () => {
      observer.disconnect();
      window.confirm = original.confirm;
      window.alert = original.alert;
      window.prompt = original.prompt;
      textOriginal.forEach(({ fr, ar }, node) => {
        if (node.isConnected && node.nodeValue === ar) node.nodeValue = fr;
      });
      attrOriginal.forEach((rec, el) => {
        for (const [attr, { fr, ar }] of Object.entries(rec)) {
          if (el.isConnected && el.getAttribute(attr) === ar) el.setAttribute(attr, fr);
        }
      });
    };
  }, [root, enabled]);
}
