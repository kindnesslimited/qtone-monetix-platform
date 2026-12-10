import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Radio, Save, ShieldCheck } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetQtoneAdminMainLiveGameQueryKey,
  getGetQtoneMainLiveGameQueryKey,
  useGetQtoneAdminMainLiveGame,
  useGetQtoneMainLiveGame,
  useSaveQtoneAdminMainLiveGame,
} from "@workspace/api-client-react";
import type { QtoneMainLiveGameInput } from "@workspace/api-client-react";
import { Link } from "wouter";
import { brandName, brandText } from "@/lib/platform-brand";

const emptyForm: QtoneMainLiveGameInput = {
  title: "",
  playerUrl: "",
  enabled: false,
};

export function AdminMainLiveGame() {
  const queryClient = useQueryClient();
  const query = useGetQtoneAdminMainLiveGame({
    query: { queryKey: getGetQtoneAdminMainLiveGameQueryKey() },
  });
  const save = useSaveQtoneAdminMainLiveGame();
  const [form, setForm] = useState<QtoneMainLiveGameInput>(emptyForm);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const game = query.data?.game;
    if (game) setForm({ title: game.title, playerUrl: game.playerUrl, enabled: game.enabled });
  }, [query.data?.game]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    save.mutate({ data: { ...form, title: form.title.trim(), playerUrl: form.playerUrl.trim() } }, {
      onSuccess: async ({ game }) => {
        if (game) setForm({ title: game.title, playerUrl: game.playerUrl, enabled: game.enabled });
        setMessage("Main Live Game settings saved for QTONE and Monetix.");
        await Promise.all([
          query.refetch(),
          queryClient.invalidateQueries({ queryKey: getGetQtoneMainLiveGameQueryKey() }),
        ]);
      },
      onError: error => setMessage(error instanceof Error
        ? brandText(error.message)
        : "The main Live Game could not be saved."),
    });
  };

  return <section className="admin-section main-live-game-admin" data-testid="admin-main-live-game">
    <div className="admin-section-heading">
      <div>
        <div className="eyebrow"><Radio size={13}/> MAIN LIVE GAME</div>
        <h2>Featured live player</h2>
        <p>Set one player link shown inside both QTONE and Monetix. Customers stay in the app; no external launch link is provided.</p>
      </div>
      <Link href="/live-game" className="button button-outline small-button">Preview player</Link>
    </div>

    {query.isLoading && <p className="main-live-game-note">Loading the current player…</p>}
    {query.isError && <div className="main-live-game-error" role="alert">Live-game settings could not be loaded. <button type="button" className="text-button" onClick={() => void query.refetch()}>Retry</button></div>}
    {message && <div className="notice" role="status">{brandText(message)}</div>}

    <div className="main-live-game-provider-warning">
      <AlertTriangle size={16}/>
      <p><strong>camel1.tv cannot be framed right now.</strong> Its response sets <code>X-Frame-Options: SAMEORIGIN</code> and <code>frame-ancestors 'self'</code>. The homepage will not play inside QTONE or Monetix. Use an official player/embed URL whose provider allows framing; we will not bypass its policy or open it outside the app.</p>
    </div>

    <form className="form-grid main-live-game-form" onSubmit={submit}>
      <label className="field">
        <span>Game title</span>
        <input required minLength={3} maxLength={160} value={form.title} onChange={event => setForm(current => ({ ...current, title: event.target.value }))} placeholder="Live match"/>
      </label>
      <label className="field full-field">
        <span>Official HTTPS player or embed URL</span>
        <input required type="url" maxLength={2000} value={form.playerUrl} onChange={event => setForm(current => ({ ...current, playerUrl: event.target.value }))} placeholder="https://player.example.com/embed/..."/>
        <small>Paste the provider’s iframe/player URL, not a homepage. Playback stays inside a restricted frame.</small>
      </label>
      <label className="main-live-game-toggle full-field">
        <input type="checkbox" checked={form.enabled} onChange={event => setForm(current => ({ ...current, enabled: event.target.checked }))}/>
        <span><strong>Show as the main Live Game</strong><small>When off, the compact logo badge remains, but customers see the player as unavailable.</small></span>
      </label>
      <div className="form-actions full-field">
        <button className="button button-gold" type="submit" disabled={save.isPending || query.isLoading || query.isError}>
          {save.isPending ? "Saving…" : "Save main Live Game"} <Save size={14}/>
        </button>
      </div>
    </form>
    {query.data?.game && <p className="main-live-game-saved"><ShieldCheck size={14}/> Current player: <strong>{query.data.game.title}</strong> · {query.data.game.enabled ? "visible to customers" : "hidden from customers"}</p>}
  </section>;
}

export function MainLiveGamePage() {
  const query = useGetQtoneMainLiveGame({
    query: {
      queryKey: getGetQtoneMainLiveGameQueryKey(),
      staleTime: 20_000,
      refetchOnWindowFocus: true,
    },
  });
  const game = query.data?.game;

  return <div className="main-live-game-page" data-testid="main-live-game-page">
    <Link href="/" className="back-link">← Back home</Link>
    <div className="eyebrow"><span className="main-live-game-pulse"/> LIVE GAME</div>
    <h1>{game?.title ?? "Main Live Game"}</h1>
    <p className="main-live-game-intro">Watch inside {brandName}. The player stays within this page.</p>
    {query.isLoading
      ? <div className="main-live-game-state" role="status">Loading the live player…</div>
      : query.isError
        ? <div className="main-live-game-state" role="alert">The live player could not be loaded. Try again shortly.</div>
        : game
          ? <section className="main-live-game-player" aria-label={`${game.title} live player`}>
              <iframe
                src={game.playerUrl}
                title={`${game.title} — ${brandName} Live Game`}
                sandbox="allow-scripts allow-presentation"
                referrerPolicy="strict-origin-when-cross-origin"
                allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                allowFullScreen
                data-testid="main-live-game-frame"
              />
              <p>If the player is blank, its provider may block in-app framing. Ask the provider for an approved embed URL. This page will not open the source in another app or tab.</p>
            </section>
          : <div className="main-live-game-state" role="status">There is no published live player right now.</div>}
  </div>;
}
