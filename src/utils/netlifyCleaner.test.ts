import test from 'node:test';
import assert from 'node:assert/strict';
import { isNetlifyBrandingDescriptor } from './netlifyCleaner';

test('isNetlifyBrandingDescriptor detects Powered by Netlify badges, iframes, and widgets outside root', () => {
  assert.equal(
    isNetlifyBrandingDescriptor({
      tagName: 'a',
      href: 'https://www.netlify.com',
      textContent: 'Powered by Netlify',
      insideAppRoot: false,
    }),
    true
  );

  assert.equal(
    isNetlifyBrandingDescriptor({
      tagName: 'iframe',
      id: 'netlify-drawer-iframe',
      src: 'https://app.netlify.com/drawer',
      insideAppRoot: false,
    }),
    true
  );

  assert.equal(
    isNetlifyBrandingDescriptor({
      tagName: 'div',
      className: 'netlify-badge-wrapper',
      textContent: 'Deploys by Netlify',
      insideAppRoot: false,
    }),
    true
  );
});

test('isNetlifyBrandingDescriptor never removes app nodes inside #root or unrelated elements', () => {
  assert.equal(
    isNetlifyBrandingDescriptor({
      tagName: 'div',
      textContent: 'Powered by Netlify',
      insideAppRoot: true,
    }),
    false
  );

  assert.equal(
    isNetlifyBrandingDescriptor({
      tagName: 'div',
      id: 'sonora-player-bar',
      textContent: 'Sonora AI Tocando agora',
      insideAppRoot: false,
    }),
    false
  );
});
