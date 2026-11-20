import { Download, ExternalLink, FileText } from 'lucide-react';
import { PublicLayout } from '@/components/public-site';

const presentationUrl = `${import.meta.env.BASE_URL}monetix-business-overview.pdf`;
const pageImageUrl = (page: number) => `${import.meta.env.BASE_URL}monetix-overview/page-${String(page).padStart(2, '0')}.jpg`;

export default function WhatIsMonetixPage() {
  return <PublicLayout>
    <main className="what-is-monetix-page">
      <section className="what-is-monetix-intro">
        <span className="public-eyebrow"><i /> THE MONETIX OVERVIEW</span>
        <h1>What is Monetix?</h1>
        <p>Read our six-page overview of how Monetix helps radio and TV broadcasters connect live media, members and commercial opportunities. The presentation also explains which services require setup.</p>
        <div className="what-is-monetix-actions">
          <a className="monetix-button button-deep" href={presentationUrl} target="_blank" rel="noreferrer">
            <ExternalLink size={16} /> Read PDF online
          </a>
          <a className="monetix-button button-outline" href={presentationUrl} download="Monetix-Radio-and-TV-Overview.pdf">
            <Download size={16} /> Download PDF
          </a>
        </div>
      </section>
      <section className="what-is-monetix-reader" aria-label="Monetix business presentation">
        <header><span><FileText size={16} /> MONETIX / RADIO &amp; TV OVERVIEW</span><a href={presentationUrl} target="_blank" rel="noreferrer">Open separately <ExternalLink size={14} /></a></header>
        <div className="what-is-monetix-pages">
          {Array.from({ length: 6 }, (_, index) => index + 1).map(page => <figure key={page}>
            <img src={pageImageUrl(page)} alt={`Monetix business overview, page ${page} of 6`} loading={page === 1 ? 'eager' : 'lazy'} />
            <figcaption>Page {page} of 6</figcaption>
          </figure>)}
        </div>
      </section>
    </main>
  </PublicLayout>;
}
