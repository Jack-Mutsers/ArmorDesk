// The line to the Windows app, which holds the Bungie keys. On localhost a simulated account answers instead.
let next = 0; const waiting = new Map(), webview = window.chrome?.webview;
webview?.addEventListener('message', e => {
  const m = JSON.parse(e.data), w = waiting.get(m.id); waiting.delete(m.id);
  if (w) m.error ? w.fail(new Error(m.error)) : w.ok(m.result);
});
const simulated = async (method, args) => {
  const r = await (await fetch('/fake', { method: 'POST', body: JSON.stringify({ method, ...args }) })).json();
  if (r.error) throw new Error(r.error); return r.result;
};
export const available = !!webview || location.hostname === 'localhost';
export const host = (method, args = {}) => webview
  ? new Promise((ok, fail) => { const id = ++next; waiting.set(id, { ok, fail }); webview.postMessage(JSON.stringify({ id, method, ...args })); })
  : simulated(method, args);
export const bungie = (path, body) => host('api', body ? { path, body } : { path });
export async function read(path) { // like bungie(), but an error answer becomes an exception
  const r = await bungie(path);
  if (r.ErrorCode !== 1) throw Object.assign(new Error(r.ErrorCode === 5 ? 'Destiny is down for maintenance.' : r.Message || 'Bungie gave no answer.'), { code: r.ErrorCode });
  return r.Response;
}
