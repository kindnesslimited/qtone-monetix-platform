# QTONE and Monetix universal social browser

The Expo app lives in `artifacts/qtone-social-browser`. Creator social-link
buttons in the QTONE/Monetix PWA validate and hand the saved creator URL to the
native browser through the `qtone:///browser` deep link on phones. Desktop and
web-only sessions stay in the responsive PWA browser, which uses official
embeds when supported and shows an official-site fallback for blocked pages.
Existing membership checks and channel-view accounting remain in the PWA.

The native browser uses Android WebView and iOS WKWebView. It provides an
address/search bar, navigation across supported providers, back, forward,
refresh, session history, persistent WebView cookies and fullscreen video.
Provider-restricted pages can fall back to Android Chrome Custom Tabs or the
iOS Safari browser surface. QTONE/Monetix never reads provider passwords or
stores provider cookies on its servers.

The PWA cannot override iframe restrictions imposed by social providers. For
those full-site pages, the web browser offers an explicit official-site link;
the native handoff is used on phones when the companion app is installed.
Google sign-in is sent to the approved in-app browser. A provider may keep
that browser's login session separate from the WebView.

The URL-policy tests cover allowed hosts, HTTPS-only navigation, provider
searches, rejection of unsafe destinations and secret-safe history. They do
not prove website compatibility or account sign-in. Acceptance still requires
testing creator-link handoff and provider behavior on real Android/iOS devices;
web preview tests verify only the responsive PWA and its fallback controls.
