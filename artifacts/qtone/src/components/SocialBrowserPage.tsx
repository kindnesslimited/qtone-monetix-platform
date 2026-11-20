import { useLocation } from "wouter";
import { SocialBrowser } from "./SocialBrowser";
import { brandName } from "@/lib/platform-brand";

const homeUrl = "https://www.google.com/";

export default function SocialBrowserPage() {
  const [, setLocation] = useLocation();
  return (
    <section className="social-browser-page" data-testid="social-browser-page">
      <SocialBrowser
        platform="web"
        initialUrl={homeUrl}
        creatorLabel={`${brandName} browser`}
        onClose={() => setLocation("/")}
      />
    </section>
  );
}
