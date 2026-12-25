import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapLibreMap, Marker } from 'maplibre-gl';
import { PIN_TIP, geodesic, labelLayers, loadMapLib, mapStyle, pinIcon } from '../lib/maps';
import type { PinTone } from '../lib/maps';
import { useT } from '../lib/i18n';
import { playPin, unlockAudio } from '../lib/sound';
import { freeSpace, isPhone, stackPanels } from '../lib/stackPanels';

export interface LL { lat: number; lng: number }

export interface NamedPin extends LL { id: string; label: string; color: string }

const VIEWS = {
  world: { center: [12, 24] as [number, number], zoom: 1, small: 0 },
  turkey: { center: [35.3, 39] as [number, number], zoom: 5, small: 4 },
};

interface Props {
  guess: LL | null;
  answer: LL | null;
  opponent?: LL | null;
  /** Everybody's guesses in a party round. */
  others?: NamedPin[];
  view?: keyof typeof VIEWS;
  /** 'tight' is for small map boxes without panels over them. */
  fit?: 'panel' | 'tight';
  hard: boolean;
  interactive: boolean;
  onPick: (p: LL) => void;
  /** Her yeni tur / yeni sonuç için kamerayı sıfırlamak ya da sığdırmak için değişir. */
  roundKey: string | number;
}

export function WorldMap({ guess, answer, opponent, others, view = 'world', fit = 'panel', hard, interactive, onPick, roundKey }: Props) {
  const { s, lang } = useT();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const lib = useRef<Awaited<ReturnType<typeof loadMapLib>> | null>(null);
  const pins = useRef<Partial<Record<PinTone, Marker>>>({});
  const pick = useRef(onPick);
  const live = useRef(interactive);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  pick.current = onPick;
  live.current = interactive;

  useLayoutEffect(() => {
    const stage = host.current?.closest('.stage');
    return stage ? stackPanels(stage) : undefined;
  }, []);

  useEffect(() => {
    let dead = false;
    loadMapLib()
      .then((l) => {
        if (dead || !host.current) return;
        const m = new l.Map({
          container: host.current,
          style: mapStyle(hard, lang),
          center: VIEWS[view].center,
          zoom: window.innerWidth < 720 ? VIEWS[view].small : VIEWS[view].zoom,
          maxZoom: 11,
          renderWorldCopies: false,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          keyboard: false,
          attributionControl: { compact: false },
        });
        m.touchZoomRotate.disableRotation();
        m.addControl(new l.NavigationControl({ showCompass: false }), 'top-right');
        m.on('click', (e) => {
          if (!live.current) return;
          unlockAudio();
          playPin();
          pick.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
        });
        lib.current = l;
        map.current = m;
        m.once('style.load', () => { if (!dead) setReady(true); });
      })
      .catch((e: Error) => { if (!dead) setError(e.message); });
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
      pins.current = {};
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready) return;
    labelLayers().forEach((id) => map.current?.setLayoutProperty(id, 'visibility', hard ? 'none' : 'visible'));
  }, [hard, ready]);

  // Pins and the dashed lines to the answer
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const put = (tone: PinTone, p: LL | null | undefined) => {
      if (!p) { pins.current[tone]?.remove(); delete pins.current[tone]; return; }
      // No drop animation: the needle tip lands exactly on the clicked pixel
      pins.current[tone] ??= new lib.current!.Marker({ element: pinIcon(tone), anchor: 'top-left', offset: [-PIN_TIP.x, -PIN_TIP.y] });
      pins.current[tone]!.setLngLat(p).addTo(m);
    };
    put('you', guess);
    put('foe', opponent);
    put('truth', answer);
    const link = (from: LL | null | undefined, color: string) => (from && answer
      ? [{ type: 'Feature' as const, properties: { color }, geometry: { type: 'MultiLineString' as const, coordinates: geodesic(from, answer) } }]
      : []);
    m.getSource<GeoJSONSource>('lines')?.setData({
      type: 'FeatureCollection',
      features: [...link(guess, '#2563eb'), ...link(opponent, '#7c3aed')],
    });
  }, [guess, answer, opponent, ready]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const crowd = (others ?? []).map((o) => {
      const el = document.createElement('div');
      el.className = 'map-crowd';
      el.style.background = o.color;
      el.title = o.label;
      el.textContent = Array.from(o.label)[0]?.toUpperCase() ?? '?';
      return new lib.current!.Marker({ element: el }).setLngLat(o).addTo(m);
    });
    return () => crowd.forEach((x) => x.remove());
  }, [others, ready]);

  // Camera
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const small = window.innerWidth < 720;
    if (!answer) {
      const start = { center: VIEWS[view].center, zoom: small ? VIEWS[view].small : VIEWS[view].zoom };
      const stage = small && view === 'world' && isPhone() ? host.current?.closest('.stage') : null;
      const clip = stage?.querySelector('.clip-card');
      if (!stage || !clip) {
        m.setTransformConstrain(null);
        m.jumpTo(start);
        return;
      }
      // The video hides the top third of a phone, so the world starts lower, between the panels.
      const fill = Math.log2(m.getContainer().clientHeight / 512) - 0.25;
      m.setTransformConstrain((c, zoom) => ({ center: new lib.current!.LngLat(Math.max(-180, Math.min(180, c.lng)), Math.max(-60, Math.min(84, c.lat))), zoom: Math.max(fill, zoom) }));
      m.jumpTo({ ...start, zoom: fill });
      const room = freeSpace(stage);
      m.panBy([0, -(room.top - room.bottom) / 2], { duration: 0 });
      return;
    }
    const b = new lib.current!.LngLatBounds();
    [answer, guess, opponent, ...(others ?? [])].forEach((p) => p && b.extend([p.lng, p.lat]));
    const { clientHeight: h, clientWidth: w } = m.getContainer();
    // The photo card covers the left side on wide screens
    const stage = host.current?.closest('.stage');
    const free = small && stage && isPhone() ? freeSpace(stage) : { top: 160, bottom: 260 };
    const pad = fit === 'tight'
      ? { top: 50, bottom: 30, left: 30, right: 30 }
      : small ? { top: free.top + 58, bottom: free.bottom + 18, left: 34, right: 34 } : { top: 150, bottom: 340, left: w >= 1000 ? 370 : 120, right: 120 };
    // On short screens the panels would leave no room at all, so shrink the margins together.
    const ky = Math.min(1, (h * (small ? 0.9 : 0.7)) / (pad.top + pad.bottom));
    const kx = Math.min(1, (w * 0.7) / (pad.left + pad.right));
    // Pins half a world apart only fit between a phone's panels if the map may shrink past its edges.
    if (small && fit !== 'tight') m.setTransformConstrain((center, zoom) => ({ center, zoom: Math.max(-2, zoom) }));
    m.fitBounds(b, {
      padding: { top: pad.top * ky, bottom: pad.bottom * ky, left: pad.left * kx, right: pad.right * kx },
      maxZoom: fit === 'tight' ? 4 : 6,
      duration: 700,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundKey, view, answer, ready]);

  if (error) {
    return (
      <div className="setup">
        <div className="panel"><b>{s.mapLoadError}</b><span className="muted">{error}</span></div>
      </div>
    );
  }
  return <div ref={host} className={`gmap${interactive ? ' crosshair' : ''}`} />;
}
