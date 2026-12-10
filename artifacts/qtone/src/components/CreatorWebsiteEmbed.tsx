import "./CreatorWebsiteEmbed.css";

export function CreatorWebsiteEmbed({ url, creatorName }: { url: string; creatorName: string }) {
  return (
    <section className="creator-website-embed" aria-label={`${creatorName} website`} data-testid="creator-website-embed">
      <div className="creator-website-embed__frame-wrap">
        <iframe
          className="creator-website-embed__frame"
          src={url}
          title={`${creatorName} website`}
          loading="eager"
          sandbox="allow-scripts allow-popups"
          allow="autoplay; fullscreen"
          referrerPolicy="no-referrer"
          data-testid="creator-website-frame"
        />
      </div>
      <div className="creator-website-embed__footer">
        <span>If the page is blank, the website must allow QTONE embedding.</span>
      </div>
    </section>
  );
}
