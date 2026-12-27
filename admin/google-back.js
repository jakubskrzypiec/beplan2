// Google comes back here after signing in; the key goes to the panel in the other window and nowhere else.
const got = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, '', location.pathname);
new BroadcastChannel('beplan-google').postMessage({ state: got.get('state'), token: got.get('access_token'), scope: got.get('scope') || '' });
setTimeout(() => window.close(), 300);
