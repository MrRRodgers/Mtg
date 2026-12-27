import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";

import { useAudioContext } from "../audio/useAudioContext";
import { ScreenChrome } from "../components/chrome/ScreenChrome";
import { MenuParticles } from "../components/menu/MenuParticles";
import { MenuShell } from "../components/menu/MenuShell";
import { MyDecks } from "../components/menu/MyDecks";
import { launchImportedDeck, prepareImportedDeckLaunch, type ImportedDeckLaunch } from "../services/deckImport";
import { parseDeckImportLink, type DeckImportLink } from "../services/deckImportLink";
import { captureParsedLaunchDeck } from "../services/deckSubmission";
import { loadActiveGame } from "../services/gamePersistence";
import { useCardDataStore } from "../stores/cardDataStore";
import { JAWS_GAME_READY_DECK_LIST } from "../data/jawsPracticeDeck";
import { AI_DECK_RANDOM } from "../stores/preferencesStore";

export function MyDecksPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation("menu");
  useAudioContext("deck_builder");
  const [linkDialog, setLinkDialog] = useState<{ id: number; link: DeckImportLink; error: string | null } | null>(
    null,
  );
  const [immediateLink, setImmediateLink] = useState<DeckImportLink | null>(null);
  // Each opened dialog gets a fresh id, so a link that replaces an open dialog remounts it with its own text.
  const linkDialogSeq = useRef(0);
  const openLinkDialog = useCallback((link: DeckImportLink, error: string | null) => {
    linkDialogSeq.current += 1;
    setLinkDialog({ id: linkDialogSeq.current, link, error });
  }, []);
  const playImportedDeck = useCallback(
    (launch: ImportedDeckLaunch) => launchImportedDeck(navigate, launch),
    [navigate],
  );

  // /jaws is a direct, player-owned Commander practice entry point.
  // Reuse the already tested Phase importer and engine launch (not our
  // standalone HTML rules shortcuts). The one-time guard prevents repeated
  // launches when React rerenders or the card database finishes warming.
  const jawsRouteConsumed = useRef(false);
  useEffect(() => {
    if (location.pathname !== "/jaws" || location.hash || jawsRouteConsumed.current) return;
    jawsRouteConsumed.current = true;
    const link: DeckImportLink = {
      text: JAWS_GAME_READY_DECK_LIST,
      launch: {
        difficulty: "Medium",
        format: "Commander",
        opponent: AI_DECK_RANDOM,
        confirmation: "Immediate",
      },
    };
    // Do not silently overwrite an ongoing or suspended real game.
    if (loadActiveGame()) {
      openLinkDialog({ ...link, launch: { ...link.launch!, confirmation: "Dialog" } }, null);
    } else {
      setImmediateLink(link);
    }
  }, [location.pathname, location.hash, openLinkDialog]);

  // An import deep link is read once per arrival, at mount or on a later navigation to this
  // page, and then cleared from the URL. `start=now` falls back to the dialog while a resumable
  // game exists, because launching would replace that game's resume pointer.
  useEffect(() => {
    if (!location.hash) return;
    const link = parseDeckImportLink(location.hash.slice(1));
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    if (!link) return;
    if (link.launch?.confirmation === "Immediate" && !loadActiveGame()) {
      setImmediateLink(link);
    } else {
      // The newer link's dialog supersedes an earlier `start=now` launch that is still preparing.
      setImmediateLink(null);
      openLinkDialog(link, null);
    }
  }, [location.hash, location.pathname, location.search, navigate, openLinkDialog]);

  // `start=now`: launch without saving. A list with no cards, or a failed preparation, falls
  // back to the prefilled dialog with its error. A settled run consumes its link, so no later
  // dependency change (a new `t` after a language switch) prepares or launches it again.
  useEffect(() => {
    const launch = immediateLink?.launch;
    if (!immediateLink || !launch) return;
    let cancelled = false;
    prepareImportedDeckLaunch(immediateLink.text, launch.format).then(
      (prepared) => {
        if (cancelled) return;
        setImmediateLink(null);
        if (prepared.type === "NoCards") {
          openLinkDialog(immediateLink, t("importDeck.errorNoCards"));
          return;
        }
        // Another tab can start a game while this one prepares, so ask again right before launching.
        if (loadActiveGame()) {
          openLinkDialog(immediateLink, null);
          return;
        }
        launchImportedDeck(navigate, {
          deck: captureParsedLaunchDeck(prepared.deck),
          format: prepared.format,
          difficulty: launch.difficulty,
          opponent: launch.opponent,
        });
      },
      () => {
        if (cancelled) return;
        setImmediateLink(null);
        openLinkDialog(immediateLink, t("importDeck.errorGeneric"));
      },
    );
    // A run superseded by a later link, or by unmounting, must not launch.
    return () => {
      cancelled = true;
    };
  }, [immediateLink, navigate, openLinkDialog, t]);

  // Warm the shared card DB so deck compat/coverage scans below are instant.
  // Idempotent; closes the deep-link hole when opening /my-decks directly.
  useEffect(() => {
    void useCardDataStore.getState().warm();
  }, []);

  return (
    <div className="menu-scene relative flex min-h-screen flex-col overflow-hidden">
      <MenuParticles />
      <ScreenChrome onBack={() => navigate("/")} />
      <div className="menu-scene__vignette" />
      <div className="menu-scene__sigil menu-scene__sigil--left" />
      <div className="menu-scene__sigil menu-scene__sigil--right" />
      <div className="menu-scene__haze" />

      <MenuShell
        eyebrow={t("myDecksPage.eyebrow")}
        title={t("myDecksPage.title")}
        description={t("myDecksPage.description")}
        layout="stacked"
      >
        <div className="mx-auto w-full max-w-3xl px-2">
          <button
            type="button"
            onClick={() => openLinkDialog({
              text: JAWS_GAME_READY_DECK_LIST,
              launch: {
                difficulty: "Medium",
                format: "Commander",
                opponent: AI_DECK_RANDOM,
                confirmation: "Dialog",
              },
            }, null)}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-950/35 px-4 py-3 text-sm font-semibold text-amber-100 transition-colors hover:border-amber-300/70 hover:bg-amber-900/45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            <span aria-hidden="true">🦈</span>
            Play Jaws practice deck
          </button>
          <p className="mt-2 text-center text-xs text-white/55">
            Play your 100-card Commander deck against AI. Three Secret Lair names are resolved to their real Oracle cards for gameplay.
          </p>
        </div>
        <MyDecks
          mode="manage"
          onCreateDeck={() => navigate("/deck-builder?create=1&returnTo=%2Fmy-decks")}
          onEditDeck={(name) =>
            navigate(`/deck-builder?deck=${encodeURIComponent(name)}&returnTo=%2Fmy-decks`)
          }
          importLink={linkDialog && {
            id: linkDialog.id,
            text: linkDialog.link.text,
            error: linkDialog.error,
            launchRequest: linkDialog.link.launch && { launch: linkDialog.link.launch, onPlay: playImportedDeck },
          }}
          onImportLinkClose={() => setLinkDialog(null)}
        />
      </MenuShell>
    </div>
  );
}
