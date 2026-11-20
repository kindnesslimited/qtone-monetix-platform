chrome.commands.onCommand.addListener(() => {});
chrome.action.onClicked.addListener(() => {});

// Handle ONLY this private local proxy's authentication. Keeping these
// credentials out of Playwright's Fetch interception preserves Chromium's cache.
// Never answer a website's own HTTP authentication challenge with proxy secrets.
let proxy;
const answered = new Set();
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id ||
      sender.url !== `chrome-extension://${chrome.runtime.id}/capture.html` ||
      message?.type !== "configure-private-proxy") return;
  if (message.host !== "127.0.0.1" || !Number.isInteger(message.port) ||
      message.port < 1 || message.port > 65535 ||
      typeof message.username !== "string" || typeof message.password !== "string") return;
  proxy = { host: message.host, port: message.port, username: message.username, password: message.password };
  // Session storage survives service-worker suspension, never browser closure,
  // and is unavailable to websites or untrusted extension contexts.
  void chrome.storage.session.set({ proxy }).then(() => reply({ configured: true }), () => reply({ configured: false }));
  return true;
});
chrome.webRequest.onAuthRequired.addListener((details, callback) => {
  if (!details.isProxy) { callback({}); return; }
  void (async () => {
    proxy ??= (await chrome.storage.session.get("proxy")).proxy;
    if (!proxy || details.challenger.host !== proxy.host || details.challenger.port !== proxy.port) {
      callback({ cancel: true }); return;
    }
    if (answered.has(details.requestId)) { callback({ cancel: true }); return; }
    answered.add(details.requestId);
    callback({ authCredentials: { username: proxy.username, password: proxy.password } });
  })().catch(() => callback({ cancel: true }));
}, { urls: ["<all_urls>"] }, ["asyncBlocking"]);
const clear = details => answered.delete(details.requestId);
chrome.webRequest.onCompleted.addListener(clear, { urls: ["<all_urls>"] });
chrome.webRequest.onErrorOccurred.addListener(clear, { urls: ["<all_urls>"] });
