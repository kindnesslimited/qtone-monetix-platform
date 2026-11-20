# QTONE / MONETIX self-hosted browser

## Hosting and publishing

- Use the existing API service on one always-running **Replit Reserved VM**.
- In Publishing, choose **Adjust settings → Deployment type → Reserved VM**, then publish. Do not delete the project or replace its domains.
- Autoscale and multiple API instances are unsuitable: active Chromium processes and viewer connections belong to one running API instance. Durable profiles alone do not provide cross-instance session routing.
- Keep the existing build/start commands. Chromium and FFmpeg are installed through the project's Nix packages; the API build copies its first-party capture extension into the deployment output.
- Chromium's operating-system sandbox must work in the published runtime. Startup fails closed rather than disabling it.
- No Browserbase, Browserless, Steel cloud or other browser API is required. Replit compute, storage and network usage still have their normal costs.

References: [Publishing](https://docs.replit.com/features/publishing/overview), [deployment types](https://docs.replit.com/features/publishing/deployment-types).

## Capacity and lifetime

The application accepts registered users without a purchased browser quota. Simultaneous workers are admitted according to server memory and current headroom, not the number of registered accounts. Each account/device/market gets an isolated Chromium process; its tabs share that private browser.

The memory budget allows approximately two workers on a 4 GiB machine and six on an 8 GiB machine, before additional live-headroom checks. These are admission estimates, not load-test guarantees. Video-heavy pages and phone-format transcoding also need CPU. One small VM cannot serve millions of simultaneous browsers.

Connected viewers have no duration countdown or forced browsing deadline. Abandoned/disconnected workers are eventually reclaimed. Their saved website state survives reclamation; websites may independently expire or revoke their own sessions.

## Private saved logins

- Cookies, local storage and IndexedDB are checkpointed into private App Storage.
- Saved state is encrypted with AES-GCM and isolated by market, application account and signed device identity. Guest identity is not derived from an IP address.
- Keep `SESSION_SECRET` stable: it participates in browser-state key derivation. Changing it requires a planned state/key migration.
- Saved browser data is never published as a media asset. Viewer documents, WebSocket tickets and downloads require the current owner and protected browser cookie.
- Website keystrokes and browser actions pass through this self-hosted service. They are not logged as page content or keyboard recordings.
- Shared-device users should sign out of the website or use **Clear data**. Signing out of QTONE/MONETIX is not the same operation as signing out of every external website.
- These are website-storage snapshots, not complete operating-system Chrome profiles. Hardware passkeys, native password managers, cache files and open tabs are not promised to survive a restart.

## Display and interaction

The first-party capture extension sends actual Chromium tab video/audio. The PWA plays continuous media over its authenticated WebSocket. Target websites are not embedded in third-party iframes or reconstructed from screenshot polling. The PWA iframe contains only our trusted player and controls.

Compatible clients receive native WebM. Clients that need MP4 receive locally transcoded H.264/AAC. Sound can be enabled in the browser options. Navigation, real tabs/popups, touch input, page typing and authorized download links are supported.

Rendering preserves aspect ratio and adapts to the available viewport and device density, with a UHD-sized frame budget. Transport is encoded video, not mathematically lossless image delivery. Full-screen landscape mode affects only the browser; Close returns to the existing workspace.

## Verified and remaining limits

Development checks covered decoded live frames, navigation/tabs, desktop and portrait-phone layouts, remote text entry, separate users, encrypted cookie/local-storage/IndexedDB restoration in fresh Chromium processes, audible captured audio, and changing pixels from a real looping public video.

During the November 13, 2026 website checks:

- Google loaded, but a search received an unusual-traffic/reCAPTCHA challenge.
- Instagram, Facebook, TikTok and YouTube displayed their own consent or sign-in flows.
- X returned HTTP 403. No challenge or provider access control was bypassed.
- YouTube playback was not verified past its consent screen.

Native OS prompts, device authenticators, DRM-protected video and some browser-specific integrations may not work through tab capture. Website account requirements and consent choices remain the website's responsibility.

Physical Android/iPhone compatibility, sustained UHD performance, large concurrent loads, and the published VM's sandbox/media behavior still require environment-specific verification. Viewport emulation and a native codec probe are not physical-device tests.
