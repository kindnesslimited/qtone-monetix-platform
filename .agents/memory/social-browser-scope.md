---
name: Social browser scope
description: User's repeated scope boundary and acceptance requirements for QTONE and Monetix social browsing.
---

**Historical, superseded:** Follow [Native creator platform direction](native-creator-platform-direction.md). External creator links now open the actual external browser/application; the older in-app browser scope below is not current authorization.

Change the social-media access module only. Preserve the existing QTONE/Monetix website/PWA across phones and computers. Use its responsive browser on web, and hand off to the in-workspace native browser on phones when installed. Do not change dashboards, authentication, memberships, subscriptions, payments, creator management, monetisation, database, or other live functionality.

**Why:** The user clarified that the website/PWA is the primary product, then specified a hybrid browser with native iOS/Android surfaces and a web iframe fallback.

**How to apply:** Reuse the existing PWA browser and creator-link flow. Reuse creators' registered social URLs as destinations and preserve existing visit accounting and access checks. The native mobile browser is a companion handoff in the same workspace; desktop and web-only visits stay in the PWA.

The user wants one browser experience: Android WebView with Chrome Custom Tabs fallback, iOS WKWebView with Safari fallback, and responsive iframe browsing where allowed on web. Include address/search, navigation, cookies, video, and history. Social providers can block full-site embedding or authentication; never proxy around those protections or claim cross-provider access has passed without real-device tests.

**Why:** The user provided the cross-platform implementation direction and referenced the browser screen they expect.

**How to apply:** Verify the responsive PWA on desktop/phone viewports and run native exports. Keep provider limitations explicit; final embedded sign-in/content acceptance needs real device testing.
