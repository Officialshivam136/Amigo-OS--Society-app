/** Where the person's text size choice is kept (this device only). */
export const TEXT_SIZE_KEY = 'amigo_text_size';

/**
 * Inline script for each app's root layout: applies a saved text size before the page paints,
 * so larger text does not flash in after load. Plain module (no 'use client') so server layouts
 * can import the string.
 */
export const TEXT_SIZE_BOOT = `try{var s=localStorage.getItem('${TEXT_SIZE_KEY}');if(s==='large'||s==='xlarge')document.documentElement.dataset.textSize=s}catch(e){}`;

/**
 * Inline script for each app's root layout: keeps the browser's "this app can be installed" event (Chrome, Edge and
 * Samsung Internet fire it once, often before React has loaded) so an Install button can use it later.
 */
export const INSTALL_BOOT = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__amigoInstall=e;window.dispatchEvent(new Event('amigo-installable'))});window.addEventListener('appinstalled',function(){window.__amigoInstall=null;window.dispatchEvent(new Event('amigo-installed'))});`;
