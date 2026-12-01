export interface BrandingNodeDescriptor {
  id?: string;
  className?: string;
  tagName?: string;
  textContent?: string;
  href?: string;
  src?: string;
  title?: string;
  ariaLabel?: string;
  insideAppRoot?: boolean;
}

export const NETLIFY_CLEANER_SELECTORS = [
  '#netlify-identity-widget',
  '[id*="netlify" i]',
  '[class*="netlify" i]',
  '[data-netlify-badge]',
  '[data-netlify-drawer]',
  'iframe[src*="netlify" i]',
  'iframe[title*="Netlify" i]',
  'a[href*="netlify.com"][aria-label*="Netlify" i]',
  'a[href*="netlify.com"][title*="Netlify" i]',
].join(', ');

const NETLIFY_PHRASES = [
  'powered by netlify',
  'deploys by netlify',
  'hosted on netlify',
  'netlify drawer',
  'netlify badge',
];

export function isNetlifyBrandingDescriptor(node: BrandingNodeDescriptor): boolean {
  if (node.insideAppRoot) return false;

  const id = (node.id || '').toLowerCase();
  const className = (node.className || '').toLowerCase();
  const text = (node.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const href = (node.href || '').toLowerCase();
  const src = (node.src || '').toLowerCase();
  const title = (node.title || '').toLowerCase();
  const aria = (node.ariaLabel || '').toLowerCase();

  if (id.includes('netlify') || className.includes('netlify')) return true;
  if (src.includes('netlify') || title.includes('netlify') || aria.includes('netlify')) return true;

  if (text.length > 0 && text.length <= 160 && NETLIFY_PHRASES.some((phrase) => text.includes(phrase))) {
    return true;
  }

  if (href.includes('netlify.com') && (text.includes('netlify') || text.includes('powered by'))) {
    return true;
  }

  return false;
}

function inspectAndRemoveElement(el: Element, appRoot: Element | null): number {
  if (appRoot && (el === appRoot || appRoot.contains(el))) {
    return 0;
  }

  const descriptor: BrandingNodeDescriptor = {
    id: el.id,
    className: typeof el.className === 'string' ? el.className : '',
    tagName: el.tagName,
    textContent: el.textContent || '',
    href: el.getAttribute('href') || '',
    src: el.getAttribute('src') || '',
    title: el.getAttribute('title') || '',
    ariaLabel: el.getAttribute('aria-label') || '',
    insideAppRoot: Boolean(appRoot && appRoot.contains(el)),
  };

  if (isNetlifyBrandingDescriptor(descriptor)) {
    el.remove();
    return 1;
  }
  return 0;
}

export function purgeNetlifyBranding(doc: Document = document): number {
  let removed = 0;
  const appRoot = doc.getElementById('root');

  try {
    const candidates = doc.querySelectorAll(NETLIFY_CLEANER_SELECTORS);
    candidates.forEach((el) => {
      removed += inspectAndRemoveElement(el, appRoot);
    });
  } catch {
    // Ignore unsupported selector engines
  }

  // Also sweep top-level siblings outside #root (e.g., floating fixed bottom-right badges)
  if (doc.body) {
    Array.from(doc.body.children).forEach((child) => {
      if (child === appRoot) return;
      removed += inspectAndRemoveElement(child, appRoot);
      const anyChild = child as Element & { shadowRoot?: ShadowRoot | null };
      if (anyChild.shadowRoot) {
        try {
          anyChild.shadowRoot.querySelectorAll('*').forEach((shadowEl) => {
            if (
              isNetlifyBrandingDescriptor({
                id: shadowEl.id,
                className: typeof shadowEl.className === 'string' ? shadowEl.className : '',
                textContent: shadowEl.textContent || '',
                href: shadowEl.getAttribute('href') || '',
                src: shadowEl.getAttribute('src') || '',
              })
            ) {
              child.remove();
              removed += 1;
            }
          });
        } catch {
          // Ignore closed shadow DOM access
        }
      }
    });

    // Check direct anchors or floating fixed badges outside #root
    doc.body.querySelectorAll('a, div, aside, footer, iframe').forEach((el) => {
      if (appRoot && appRoot.contains(el)) return;
      removed += inspectAndRemoveElement(el, appRoot);
    });
  }

  return removed;
}

export function startNetlifyBrandingRemover(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  purgeNetlifyBranding(document);

  let observer: MutationObserver | null = null;
  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    observer = new MutationObserver(() => {
      purgeNetlifyBranding(document);
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  const intervalId = window.setInterval(() => {
    purgeNetlifyBranding(document);
  }, 1500);

  return () => {
    observer?.disconnect();
    window.clearInterval(intervalId);
  };
}
