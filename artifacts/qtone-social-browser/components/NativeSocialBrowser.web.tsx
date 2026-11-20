import React from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";

interface Props {
  initialUrl: string;
  creatorLabel: string;
  searchProvider: string;
  onClose: () => void;
  colors: { background: string; foreground: string; surface: string; border: string };
}

/** A browser preview cannot impersonate a native WebView with an iframe. */
export function NativeSocialBrowser({ initialUrl, creatorLabel, onClose, colors }: Props) {
  const topInset = Platform.OS === "web" ? 67 : 0;
  const bottomInset = Platform.OS === "web" ? 34 : 0;
  return (
    <View style={[styles.root, {
      backgroundColor: colors.background,
      paddingTop: topInset,
      paddingBottom: bottomInset,
    }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.eyebrow, { color: colors.foreground }]}>{creatorLabel}</Text>
        <Text style={[styles.title, { color: colors.foreground }]}>Continue in the mobile app</Text>
        <Text style={[styles.copy, { color: colors.foreground }]}>
          This web preview cannot display a native website session. The QTONE & Monetix mobile app opens the creator’s saved address inside its WebView. Current destination: {initialUrl}
        </Text>
        <Pressable accessibilityRole="button" onPress={onClose} style={[styles.button, { borderColor: colors.border }]}>
          <Text style={{ color: colors.foreground }}>Back</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "center", paddingHorizontal: 20 },
  card: { gap: 14, padding: 20, borderWidth: 1, borderRadius: 18 },
  eyebrow: { fontSize: 12, opacity: 0.75 },
  title: { fontSize: 23, fontWeight: "700" },
  copy: { fontSize: 15, lineHeight: 22, opacity: 0.9 },
  button: { minHeight: 46, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 12 },
});
