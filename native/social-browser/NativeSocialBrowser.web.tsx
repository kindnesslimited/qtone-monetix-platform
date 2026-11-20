import React from "react";
/** Never turn this native module into another iframe on web builds. */
export function NativeSocialBrowser() {
  return <div role="status">Actual website browsing requires the native mobile app. This web version cannot host a native WebView.</div>;
}
