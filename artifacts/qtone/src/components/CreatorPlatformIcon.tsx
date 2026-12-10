import type { IconType } from "react-icons";
import {
  SiApplemusic, SiAudiomack, SiDailymotion, SiDeezer, SiFacebook, SiInstagram,
  SiPandora, SiSnapchat, SiSoundcloud, SiSpotify, SiTiktok, SiTidal, SiVimeo,
  SiX, SiYoutube, SiYoutubemusic,
} from "react-icons/si";
import { Globe2, Music2 } from "lucide-react";

const icons: Record<string, IconType> = {
  youtube: SiYoutube,
  youtube_music: SiYoutubemusic,
  instagram: SiInstagram,
  tiktok: SiTiktok,
  facebook: SiFacebook,
  x: SiX,
  snapchat: SiSnapchat,
  vimeo: SiVimeo,
  dailymotion: SiDailymotion,
  spotify: SiSpotify,
  apple_music: SiApplemusic,
  deezer: SiDeezer,
  soundcloud: SiSoundcloud,
  tidal: SiTidal,
  pandora: SiPandora,
  audiomack: SiAudiomack,
};

export function CreatorPlatformIcon({ platform, size = 17 }: { platform: string; size?: number }) {
  const Icon = icons[platform];
  if (Icon) return <Icon size={size} aria-hidden="true" focusable="false"/>;
  return platform === 'website' || platform === 'other'
    ? <Globe2 size={size} aria-hidden="true"/>
    : <Music2 size={size} aria-hidden="true"/>;
}
