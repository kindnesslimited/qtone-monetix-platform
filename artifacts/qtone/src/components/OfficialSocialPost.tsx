import { useState } from "react";
import { brandName } from "@/lib/platform-brand";

/** Cross-origin iframe loads are NOT playback/qualified-view observations. */
export default function OfficialSocialPost({ embedUrl, title, platform, onBack }: {
  embedUrl: string; title: string; platform: string; onBack: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [help, setHelp] = useState(false);
  return <section className="official-social-post" aria-label={title}>
    <div className="official-social-post__actions">
      <span>{platform === "x" ? "X" : platform} · {title}</span>
      <button type="button" className="button button-outline small-button" onClick={() => setHelp(value => !value)} aria-expanded={help}>Details</button>
      <button type="button" className="button button-outline small-button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
      <button type="button" className="button button-outline small-button" onClick={onBack}>Back</button>
    </div>
    {help && <p role="status">Official public player. The source may restrict private, removed or login-only posts. Playback statistics are not available to {brandName} from this frame.</p>}
    <iframe key={attempt} src={embedUrl} title={title}
      sandbox="allow-scripts allow-same-origin allow-presentation"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen referrerPolicy="strict-origin-when-cross-origin"
      onError={() => setHelp(true)} data-testid="creator-official-post"/>
  </section>;
}
