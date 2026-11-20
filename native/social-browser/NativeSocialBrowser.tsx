import React, { useEffect, useRef, useState } from "react";
import {
  Alert, BackHandler, FlatList, Keyboard, Linking, Pressable,
  StyleSheet, Text, TextInput, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import WebView, { type WebViewNavigation } from "react-native-webview";
import { addressDestination, appendHistory, navigationPolicy } from "./policy.mjs";
import type { SocialBrowserProvider } from "./policy.mjs";

export interface NativeSocialBrowserProps {
  /** The host must pass the saved creator URL only after existing access checks. */
  initialUrl: string;
  searchProvider: SocialBrowserProvider;
  creatorLabel: string;
  onClose: () => void;
  /** Host supplies QTONE or Monetix's own palette. No brand switching here. */
  colors: { background: string; foreground: string; surface: string; border: string };
}

/** Source module only: requires a native host; it is not a PWA replacement. */
export function NativeSocialBrowser(props: NativeSocialBrowserProps) {
  // A changed creator destination starts a new native navigation session.
  return <BrowserSession key={props.initialUrl} {...props} />;
}

function BrowserSession({ initialUrl, creatorLabel, searchProvider, onClose, colors }: NativeSocialBrowserProps) {
  const browser = useRef<WebView<{}>>(null);
  const insets = useSafeAreaInsets();
  const validInitial = navigationPolicy(initialUrl) === "allowed";
  const [source, setSource] = useState<{ uri: string } | null>(validInitial ? { uri: initialUrl } : null);
  const [current, setCurrent] = useState(validInitial ? initialUrl : "");
  const [address, setAddress] = useState(validInitial ? initialUrl : "");
  const [canBack, setCanBack] = useState(false);
  const [canForward, setCanForward] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(validInitial ? "" : "The saved social-media address is not supported.");
  const [history, setHistory] = useState<string[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (showHistory) setShowHistory(false);
      else if (canBack) browser.current?.goBack();
      else onClose();
      return true;
    });
    return () => handler.remove();
  }, [canBack, onClose, showHistory]);

  const explicitFallback = (url: string) => {
    if (navigationPolicy(url) === "blocked") return;
    Alert.alert("Use the system browser?", "Some providers require their approved browser for sign-in. This will leave the in-app browser.", [
      { text: "Stay here", style: "cancel" },
      { text: "Continue", onPress: () => {
        void Linking.openURL(url).catch(() => setError("The system browser could not be opened."));
      } },
    ]);
  };
  const navigate = (input: string) => {
    const destination = addressDestination(input, searchProvider);
    if (!destination) {
      setError("Enter a supported HTTPS social-media address or a search phrase for this platform.");
      return;
    }
    Keyboard.dismiss();
    setShowHistory(false);
    setError("");
    setAddress(destination);
    if (destination === current) browser.current?.reload();
    else setSource({ uri: destination });
  };
  const changed = (state: WebViewNavigation) => {
    if (navigationPolicy(state.url) !== "allowed") return;
    setCurrent(state.url);
    setAddress(state.url);
    setCanBack(state.canGoBack);
    setCanForward(state.canGoForward);
    setLoading(state.loading);
    if (!state.loading) setHistory(items => appendHistory(items, state.url));
  };
  const control = (label: string, action: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled }} testID={`native-browser-${label.toLowerCase().replaceAll(" ", "-")}`}
      disabled={disabled} onPress={action} style={[styles.button, { opacity: disabled ? 0.4 : 1 }]}>
      <Text style={{ color: colors.foreground }}>{label}</Text>
    </Pressable>
  );

  return <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
    <View style={styles.row}>
      {control("Close", onClose)}
      <Text numberOfLines={1} style={[styles.title, { color: colors.foreground }]}>{creatorLabel}</Text>
    </View>
    <View style={[styles.row, { backgroundColor: colors.surface }]}>
      <TextInput testID="native-browser-address" accessibilityLabel={`Search or address on ${searchProvider}`}
        value={address} onChangeText={setAddress} onSubmitEditing={() => navigate(address)}
        autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="go"
        selectTextOnFocus style={[styles.address, { color: colors.foreground, borderColor: colors.border }]} />
      {control("Go", () => navigate(address))}
    </View>
    <View style={styles.row}>
      {control("Back", () => browser.current?.goBack(), !canBack)}
      {control("Forward", () => browser.current?.goForward(), !canForward)}
      {control("Reload", () => { setError(""); browser.current?.reload(); }, !source)}
      {control("History", () => setShowHistory(value => !value))}
    </View>
    {loading && <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground }}>Loading website…</Text>}
    {!!error && <View style={styles.notice}>
      <Text accessibilityRole="alert" style={{ color: colors.foreground }}>{error}</Text>
      {control("Open system browser", () => explicitFallback(current), !current)}
    </View>}
    {showHistory ? <View style={styles.root}>
      {control("Clear history", () => setHistory([]))}
      <FlatList data={history} keyExtractor={url => url}
        ListEmptyComponent={<Text style={{ color: colors.foreground }}>No browsing history in this session.</Text>}
        renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => navigate(item)} style={styles.notice}>
          <Text style={{ color: colors.foreground }}>{item}</Text>
        </Pressable>} />
    </View> : null}
    {source && <WebView<{}> ref={browser} source={source}
      style={[styles.root, showHistory && styles.hidden]} testID="native-social-webview"
      // Catch all destinations so non-HTTPS/custom schemes cannot auto-launch another app.
      originWhitelist={["*"]} javaScriptEnabled domStorageEnabled
      mixedContentMode="never" allowFileAccess={false} allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false} javaScriptCanOpenWindowsAutomatically={false}
      allowsInlineMediaPlayback mediaPlaybackRequiresUserAction
      sharedCookiesEnabled={false} thirdPartyCookiesEnabled={false}
      onShouldStartLoadWithRequest={request => {
        const decision = navigationPolicy(request.url);
        if (decision === "allowed") return true;
        if (request.isTopFrame !== false) {
          setError(decision === "system-auth"
            ? "This sign-in provider requires a system-browser authentication flow."
            : "This destination is outside the supported social-media websites.");
          if (decision === "system-auth") explicitFallback(request.url);
        }
        return false;
      }}
      onOpenWindow={event => {
        const url = event.nativeEvent.targetUrl;
        if (navigationPolicy(url) === "allowed") navigate(url);
        else if (navigationPolicy(url) === "system-auth") explicitFallback(url);
        else setError("This window uses an unsupported destination.");
      }}
      onNavigationStateChange={changed}
      onLoadStart={() => { setLoading(true); setError(""); }}
      onLoadEnd={() => setLoading(false)}
      onError={() => { setLoading(false); setError("The website could not load. Retry or explicitly open the system browser."); }}
      onHttpError={event => { if (event.nativeEvent.url === current) setError(`Website returned HTTP ${event.nativeEvent.statusCode}.`); }}
      onContentProcessDidTerminate={() => setError("The browser process stopped. Tap Reload to reconnect.")}
      onRenderProcessGone={() => setError("The browser process stopped. Close and reopen this channel.")}
    />}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 }, hidden: { display: "none" },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", paddingHorizontal: 8 },
  button: { minHeight: 44, minWidth: 44, justifyContent: "center", paddingHorizontal: 10 },
  title: { flex: 1, fontSize: 16, fontWeight: "600" },
  address: { flex: 1, minWidth: 180, minHeight: 44, paddingHorizontal: 10, borderWidth: 1, borderRadius: 8 },
  notice: { padding: 12 },
});
