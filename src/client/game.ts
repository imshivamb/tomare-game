import * as Phaser from 'phaser';
import { AUTO, Game } from 'phaser';
import { scorecard } from '../shared/progress';
import { applyCssTokens } from '../shared/theme';
import { YAMANOTE } from '../shared/stations';
import { BOOT, stampUrl } from './art';
import { Sound } from './audio';
import { RunState } from './run';
import { Boot } from './scenes/Boot';
import { Drive } from './scenes/Drive';
import { generateRoute } from '../shared/route-gen';
import { context, navigateTo, navigateToPost } from '@devvit/web/client';
import { journey } from './journey';
import { fetchDaily, fetchLeaderboard, joinSubreddit, shareToComments } from './daily';
import { joinShift } from './shift';
import {
  LIGHT_CYCLE,
  hintSeen,
  lightOverride,
  markHintSeen,
  setLightOverride,
  takeIntroRequest,
  takeLeaderboardRequest,
} from './hints';
import { loadProgress, saveProgress } from './storage';
import { Hud } from './ui';

/**
 * Pixel scaling: the game renders in art pixels and the canvas is scaled up with nearest-neighbour.
 * The scene always fills the whole screen; the HUD floats over it.
 * Landscape: a whole-number scale, view about 260 art px wide or more.
 * Portrait phones: a ~246 art px wide view (the 160 px lead car ≈ 65% of the width). That needs a
 * slightly non-integer scale on most phones, which is fine with nearest-neighbour; a whole number
 * is used when one lands within 8%.
 */
/** Set once the player joined the subreddit from the run card (the button stays away after). */
const JOINED_KEY = 'tomare.joined.v1';
const LANDSCAPE_MIN_W = 260;
const LANDSCAPE_MIN_H = 125;
const PORTRAIT_VIEW_W = 246;

export type Layout = { k: number; artW: number; artH: number; portrait: boolean };

export function computeLayout(w: number, h: number): Layout {
  const portrait = h > w;
  let k: number;
  if (portrait) {
    const exact = w / PORTRAIT_VIEW_W;
    const whole = Math.round(exact);
    k = whole >= 1 && Math.abs(whole - exact) / exact < 0.08 ? whole : exact;
  } else {
    k = Math.max(1, Math.floor(Math.min(w / LANDSCAPE_MIN_W, h / LANDSCAPE_MIN_H)));
  }
  return { k, artW: Math.ceil(w / k), artH: Math.ceil(h / k), portrait };
}

async function start(): Promise<void> {
  const app = document.getElementById('app');
  const container = document.getElementById('game-container');
  if (!app || !container) return;
  applyCssTokens(document.documentElement);
  // A loading screen over everything until today's run is ready (the station board or the
  // first-time intro takes it away), so the HUD never shows a placeholder route.
  const boot = document.createElement('div');
  boot.className = 'boot-cover';
  boot.innerHTML = '<div class="boot-logo">Tomare! <span class="boot-ja">止まれ</span></div><div class="boot-line">LOADING TODAY’S TRAIN…</div>';
  document.body.append(boot);
  window.setTimeout(() => boot.remove(), 15000); // never stuck behind it

  const sound = new Sound();
  const run = new RunState(loadProgress(), saveProgress);
  const daily = fetchDaily();
  const drive = new Drive(sound, run);
  const hud = new Hud(app, {
    onNotch: (n) => drive.setLever(n),
    onNext: () => drive.nextStop(),
    onRetryStop: () => drive.retryStop(),
    onShowRun: () => drive.showRunResult(),
    onRunAgain: () => drive.runAgain(),
    onShare: () => {
      journey.interaction('share');
      const copyCard = () => {
        const text = scorecard(`Yamanote #${run.route?.number ?? ''}`, run.results, run.total().total);
        void copy(text).then((ok) => hud.toast(ok ? 'SCORECARD COPIED' : 'COPY FAILED'));
      };
      // A finished daily run posts its scorecard to today's comments (once a day); otherwise copy.
      if (!run.canShare) return copyCard();
      hud.toast('POSTING…');
      void shareToComments().then((r) => {
        if (r?.status === 'posted' || r?.status === 'already') {
          if (run.daily) run.daily.shared = true;
          hud.toast(r.status === 'posted' ? 'SHARED TO SCORECARDS' : 'ALREADY SHARED TODAY');
        } else copyCard();
      });
    },
    onRivalCycle: () => drive.cycleRival(),
    onPracticeStop: (i) => drive.practiceStop(i),
    onRaceGhost: (i) => {
      journey.interaction('race_ghost');
      drive.raceGhost(i);
    },
    onOpenComment: (url) => {
      if (/^https:\/\/(www\.)?reddit\.com\//.test(url)) navigateTo(url);
    },
    onTodayPost: () => {
      const id = run.daily?.departed?.todayPostId;
      if (id && id.startsWith('t3_')) navigateToPost(id as `t3_${string}`);
      else hud.toast('TODAY’S POST IS ON ITS WAY');
    },
    onStampBook: () => {
      journey.interaction('stamp_book');
      hud.showStampBook(
        'YAMANOTE',
        YAMANOTE.map((d) => ({
          nameJa: d.kanji,
          name: d.name,
          url: stampUrl(d.id) ?? '',
          stamp: run.stamps.stamps[d.id],
        })),
      );
    },
    onHelp: () => drive.openHelp(),
    joinName: () => {
      if (localStorage.getItem(JOINED_KEY)) return null;
      try {
        return context.subredditName ?? null;
      } catch {
        return null;
      }
    },
    onJoin: async () => {
      journey.interaction('join');
      const r = await joinSubreddit();
      if (r?.joined) {
        localStorage.setItem(JOINED_KEY, '1');
        hud.toast('JOINED: SEE YOU ON TOMORROW’S TRAIN');
        return true;
      }
      hud.toast('COULD NOT JOIN: TRY AGAIN');
      return false;
    },
    onLeaderboard: () => {
      journey.interaction('leaderboard');
      openLeaderboard();
    },
    onLightCycle: () => {
      const i = LIGHT_CYCLE.indexOf(lightOverride());
      const next = LIGHT_CYCLE[(i + 1) % LIGHT_CYCLE.length] ?? 'auto';
      setLightOverride(next);
      return next.toUpperCase();
    },
    onMuteToggle: () => {
      sound.setMuted(!sound.isMuted);
      return sound.isMuted;
    },
    onFirstInput: () => sound.unlock(),
    sfx: {
      countTick: () => sound.countTick(),
      stampThud: () => sound.stampThud(),
      gradeS: () => sound.gradeS(),
    },
  });
  drive.attachHud(hud);

  // The pixel font must be ready before anything measures text; today's daily run before the
  // first stop decides "DAILY RUN" or "PRACTICE".
  try {
    await document.fonts.load('16px "DotGothic16"');
  } catch {
    // Falls back to the next font in the stack.
  }
  run.daily = await daily;
  // Today's route: from the server, or generated locally (same seed) when offline.
  run.setRoute(run.daily?.route ?? generateRoute(new Date().toISOString().slice(0, 10)));
  if (run.daily) run.mergeBests(run.daily.bests);
  const resumedAt = run.resume();
  journey.appReady(); // loaded and playable (Devvit Journeys startup time)
  hud.showDeparted(!!run.daily?.departed);
  // Drivers on shift now: today's post only (an old post is practice on a past day).
  if (run.daily && !run.daily.departed) joinShift((n) => hud.setOnShift(n));
  BOOT.stations = (run.route?.stops ?? []).map((s) => s.id);
  const openLeaderboard = () => {
    hud.showLeaderboard(null);
    void fetchLeaderboard().then((lb) => hud.showLeaderboard(lb ?? 'offline'));
  };
  // How to play: the first time (on any device), or when the splash's "?" asked for it.
  const fromSplash = takeIntroRequest();
  if (run.daily?.introSeen) markHintSeen('intro');
  drive.introPending = fromSplash || !hintSeen('intro');
  if (takeLeaderboardRequest()) openLeaderboard();
  if (resumedAt !== null) hud.toast(`RESUMING AT STOP ${resumedAt + 1}`);
  if (run.daily?.dev || new URLSearchParams(window.location.search).has('dev')) {
    hud.showDevTools(true, lightOverride().toUpperCase());
  }

  let layout = computeLayout(window.innerWidth, window.innerHeight);
  const game = new Game({
    type: AUTO,
    parent: 'game-container',
    pixelArt: true,
    roundPixels: true,
    scale: { mode: Phaser.Scale.NONE, width: layout.artW, height: layout.artH, zoom: layout.k },
    scene: [Boot, drive],
  });

  const apply = () => {
    layout = computeLayout(window.innerWidth, window.innerHeight);
    document.body.classList.toggle('portrait', layout.portrait);
    container.style.height = `${window.innerHeight}px`;
    game.scale.setZoom(layout.k);
    game.scale.resize(layout.artW, layout.artH);
    drive.setLayout(layout);
  };
  apply();
  window.addEventListener('resize', apply);

  // Keyboard backup: W/↑ releases one notch, S/↓ adds one, Space = EB,
  // Enter = next stop / run result / play again, R = retry this stop.
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        drive.nudgeLever(-1);
        break;
      case 'KeyS':
      case 'ArrowDown':
        drive.nudgeLever(1);
        break;
      case 'Space':
        if (hud.introOpen) hud.pressIntro();
        else if (hud.stampBookOpen) hud.closeStampBook();
        else drive.emergency();
        break;
      case 'Enter':
        if (hud.leaderboardOpen) hud.closeLeaderboard();
        else if (hud.introOpen) hud.pressIntro();
        else if (hud.stampBookOpen) hud.closeStampBook();
        else drive.advance();
        break;
      case 'Escape':
        hud.closeStampBook();
        hud.closeLeaderboard();
        break;
      case 'KeyR':
        drive.retryStop();
        break;
      default:
        return;
    }
    e.preventDefault();
  });
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older webviews: a hidden textarea and execCommand.
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => void start());
