import React from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { NativeSocialBrowser } from "@/components/NativeSocialBrowser";
import colors from "@/constants/colors";
import type { SocialBrowserProvider } from "./policy.mjs";

const providers: SocialBrowserProvider[] = [
  "instagram", "facebook", "tiktok", "youtube", "x", "snapchat",
];

const homePages: Record<SocialBrowserProvider, string> = {
  instagram: "https://www.instagram.com/",
  facebook: "https://www.facebook.com/",
  tiktok: "https://www.tiktok.com/",
  youtube: "https://www.youtube.com/",
  x: "https://x.com/",
  snapchat: "https://www.snapchat.com/",
};

export function BrowserScreen() {
  const params = useLocalSearchParams<{
    url?: string;
    creator?: string;
    brand?: string;
    provider?: string;
  }>();
  const router = useRouter();
  const isMonetix = params.brand === "monetix";
  const provider = typeof params.provider === "string" && providers.includes(params.provider as SocialBrowserProvider)
    ? params.provider as SocialBrowserProvider
    : "youtube";
  const initialUrl = typeof params.url === "string" ? params.url : homePages[provider];
  const creatorLabel = typeof params.creator === "string"
    ? params.creator.slice(0, 80)
    : isMonetix ? "Monetix Social Browser" : "QTONE Social Browser";
  const palette = isMonetix ? colors.monetix : {
    background: colors.light.background,
    foreground: colors.light.foreground,
    surface: colors.light.card,
    border: colors.light.border,
  };

  return (
    <NativeSocialBrowser
      initialUrl={initialUrl}
      creatorLabel={creatorLabel}
      searchProvider={provider}
      onClose={() => {
        if (router.canGoBack()) router.back();
        else router.replace("/");
      }}
      colors={palette}
    />
  );
}
