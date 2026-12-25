import { setLang } from './i18n';
import { setAdMuted } from './sound';

export type PortalName = 'crazygames' | 'poki' | 'yandex' | 'none';

interface CrazyGamesSDK {
  init: () => Promise<void>;
  game?: {
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    happytime?: () => void;
    loadingStart?: () => void;
    loadingStop?: () => void;
  };
  ad?: {
    requestAd?: (
      type: 'midgame' | 'rewarded',
      callbacks: {
        adStarted?: () => void;
        adFinished?: () => void;
        adError?: (err: unknown) => void;
      },
    ) => void;
  };
}

interface PokiSDKShape {
  init: () => Promise<void>;
  gameLoadingFinished?: () => void;
  gameplayStart?: () => void;
  gameplayStop?: () => void;
  commercialBreak?: (cb?: () => void) => Promise<void>;
  rewardedBreak?: (cb?: () => void) => Promise<boolean>;
}

interface YandexSDK {
  features?: {
    LoadingAPI?: { ready?: () => void };
    GameplayAPI?: { start?: () => void; stop?: () => void };
  };
  environment?: { i18n?: { lang?: string } };
  adv?: {
    showFullscreenAdv?: (opts: { callbacks?: { onOpen?: () => void; onClose?: (wasShown: boolean) => void; onError?: () => void } }) => void;
    showRewardedVideo?: (opts: { callbacks?: { onOpen?: () => void; onRewarded?: () => void; onClose?: () => void; onError?: () => void } }) => void;
  };
}

declare global {
  interface Window {
    CrazyGames?: { SDK?: CrazyGamesSDK };
    PokiSDK?: PokiSDKShape;
    YaGames?: { init: () => Promise<YandexSDK> };
  }
}

let activePortal: PortalName = 'none';
let initPromise: Promise<PortalName> | null = null;
let ysdk: YandexSDK | null = null;
let gameplayActive = false;

const ENV_PORTAL = (import.meta.env.VITE_PORTAL as string | undefined)?.toLowerCase() ?? 'auto';

function detectPortal(): PortalName {
  if (ENV_PORTAL === 'crazygames' || ENV_PORTAL === 'poki' || ENV_PORTAL === 'yandex' || ENV_PORTAL === 'none') {
    return ENV_PORTAL;
  }
  if (typeof window === 'undefined') return 'none';
  if (window.CrazyGames?.SDK) return 'crazygames';
  if (window.PokiSDK) return 'poki';
  if (window.YaGames) return 'yandex';
  const host = window.location.hostname.toLowerCase();
  if (host.includes('crazygames')) return 'crazygames';
  if (host.includes('poki')) return 'poki';
  if (host.includes('yandex') || host.includes('ya.ru')) return 'yandex';
  return 'none';
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      resolve();
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`SDK script failed: ${src}`));
    document.head.appendChild(s);
  });
}

/** CrazyGames v3 / Poki v2 / Yandex Games v2 SDK'sını otomatik algılar ve başlatır. */
export function initPortal(): Promise<PortalName> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const detected = detectPortal();
    if (detected === 'none') {
      activePortal = 'none';
      return 'none';
    }
    try {
      if (detected === 'crazygames') {
        if (!window.CrazyGames?.SDK) {
          await loadScript('https://sdk.crazygames.com/crazygames-sdk-v3.js');
        }
        await window.CrazyGames?.SDK?.init?.();
        window.CrazyGames?.SDK?.game?.loadingStop?.();
        activePortal = 'crazygames';
      } else if (detected === 'poki') {
        if (!window.PokiSDK) {
          await loadScript('https://game-cdn.poki.com/scripts/v2/poki-sdk.js');
        }
        await window.PokiSDK?.init?.();
        window.PokiSDK?.gameLoadingFinished?.();
        activePortal = 'poki';
      } else if (detected === 'yandex') {
        if (!window.YaGames) {
          await loadScript('/sdk.js').catch(() => loadScript('https://yandex.ru/games/sdk/v2'));
        }
        ysdk = (await window.YaGames?.init?.()) ?? null;
        ysdk?.features?.LoadingAPI?.ready?.();
        const lang = ysdk?.environment?.i18n?.lang?.toLowerCase() ?? '';
        if (lang.startsWith('tr')) setLang('tr');
        else if (lang) setLang('en');
        activePortal = ysdk ? 'yandex' : 'none';
      }
    } catch {
      // Standalone veya reklam engelleyici varsa oyun kesintisiz devam eder
      activePortal = 'none';
    }
    return activePortal;
  })();
  return initPromise;
}

export function getPortalName(): PortalName {
  return activePortal;
}

export function hasRewardedAds(): boolean {
  return activePortal === 'crazygames' || activePortal === 'poki' || activePortal === 'yandex';
}

export function portalGameplayStart(): void {
  if (gameplayActive) return;
  gameplayActive = true;
  try {
    if (activePortal === 'crazygames') window.CrazyGames?.SDK?.game?.gameplayStart?.();
    else if (activePortal === 'poki') window.PokiSDK?.gameplayStart?.();
    else if (activePortal === 'yandex') ysdk?.features?.GameplayAPI?.start?.();
  } catch { /* ignore */ }
}

export function portalGameplayStop(): void {
  if (!gameplayActive) return;
  gameplayActive = false;
  try {
    if (activePortal === 'crazygames') window.CrazyGames?.SDK?.game?.gameplayStop?.();
    else if (activePortal === 'poki') window.PokiSDK?.gameplayStop?.();
    else if (activePortal === 'yandex') ysdk?.features?.GameplayAPI?.stop?.();
  } catch { /* ignore */ }
}

export function portalHappytime(): void {
  try {
    if (activePortal === 'crazygames') window.CrazyGames?.SDK?.game?.happytime?.();
  } catch { /* ignore */ }
}

export async function showMidgameAd(): Promise<boolean> {
  if (activePortal === 'none') return false;
  portalGameplayStop();
  setAdMuted(true);
  try {
    if (activePortal === 'crazygames' && window.CrazyGames?.SDK?.ad?.requestAd) {
      return await new Promise<boolean>((resolve) => {
        window.CrazyGames!.SDK!.ad!.requestAd!('midgame', {
          adFinished: () => resolve(true),
          adError: () => resolve(false),
        });
      });
    }
    if (activePortal === 'poki' && window.PokiSDK?.commercialBreak) {
      await window.PokiSDK.commercialBreak();
      return true;
    }
    if (activePortal === 'yandex' && ysdk?.adv?.showFullscreenAdv) {
      return await new Promise<boolean>((resolve) => {
        ysdk!.adv!.showFullscreenAdv!({
          callbacks: {
            onClose: (shown) => resolve(Boolean(shown)),
            onError: () => resolve(false),
          },
        });
      });
    }
  } catch {
    return false;
  } finally {
    setAdMuted(false);
  }
  return false;
}

/** Ödüllü reklam oynatır; yalnızca reklam sonuna kadar izlenirse true döner. */
export async function showRewardedAd(): Promise<boolean> {
  if (activePortal === 'none') return false;
  portalGameplayStop();
  setAdMuted(true);
  try {
    if (activePortal === 'crazygames' && window.CrazyGames?.SDK?.ad?.requestAd) {
      return await new Promise<boolean>((resolve) => {
        window.CrazyGames!.SDK!.ad!.requestAd!('rewarded', {
          adFinished: () => resolve(true),
          adError: () => resolve(false),
        });
      });
    }
    if (activePortal === 'poki' && window.PokiSDK?.rewardedBreak) {
      return Boolean(await window.PokiSDK.rewardedBreak());
    }
    if (activePortal === 'yandex' && ysdk?.adv?.showRewardedVideo) {
      return await new Promise<boolean>((resolve) => {
        let rewarded = false;
        ysdk!.adv!.showRewardedVideo!({
          callbacks: {
            onRewarded: () => { rewarded = true; },
            onClose: () => resolve(rewarded),
            onError: () => resolve(false),
          },
        });
      });
    }
  } catch {
    return false;
  } finally {
    setAdMuted(false);
  }
  return false;
}
