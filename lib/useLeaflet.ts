import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';

// Leaflet CSS is imported so Vite bundles it. Importing the .css path directly
// ensures the styles ship with the production build.
import 'leaflet/dist/leaflet.css';

export interface LeafletMapOptions {
  center?: L.LatLngExpression;
  zoom?: number;
  minZoom?: number;
  maxZoom?: number;
  maxBounds?: L.LatLngBoundsExpression;
  zoomControl?: boolean;
}

/**
 * Creates and manages a Leaflet map instance. Attach the returned `setContainer`
 * callback as the map div's `ref` — the map initializes the moment the div
 * mounts (even if that happens after the first render, e.g. behind a loading
 * state) and is destroyed when the div unmounts. Container resizes (tab
 * switches, panel toggles) trigger `invalidateSize` automatically.
 */
export function useLeafletMap(options: LeafletMapOptions = {}): {
  setContainer: (el: HTMLDivElement | null) => void;
  map: L.Map | null;
} {
  const [map, setMap] = useState<L.Map | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const setContainer = useCallback((el: HTMLDivElement | null) => {
    if (!el) {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      setMap(null);
      return;
    }
    if (mapRef.current) return;

    const opts = optionsRef.current;
    const instance = L.map(el, {
      center: opts.center || [28.0, 2.6],
      zoom: opts.zoom ?? 5,
      minZoom: opts.minZoom ?? 4,
      maxZoom: opts.maxZoom ?? 18,
      maxBounds: opts.maxBounds,
      zoomControl: opts.zoomControl ?? true,
      attributionControl: true,
    });

    // Fix default icon paths — Leaflet's bundled marker icons reference image
    // paths that break under bundlers. We use divIcons in mapConfig, so this
    // is only a safety net.
    delete (L.Icon.Default.prototype as any)._getIconUrl;

    mapRef.current = instance;
    setMap(instance);
  }, []);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
    };
  }, [map]);

  return { setContainer, map };
}

/**
 * Attempts to get the user's current GPS position. Returns a promise that
 * resolves with the coords or rejects with an error message.
 */
export function getCurrentPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation not supported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => reject(new Error(err.message || 'Geolocation error')),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });
}

/**
 * Lightweight debounce helper for search input.
 */
export function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/**
 * Search locations via Nominatim (OSM). Respects usage policy: no autocomplete
 * spam — only called on explicit submit or with debounce >= 800ms. Results are
 * cached per-query in a module-level Map to avoid repeated calls.
 */
const nominatimCache = new Map<string, NominatimResult[]>();

export interface NominatimResult {
  lat: number;
  lon: number;
  displayName: string;
}

export async function searchNominatim(query: string): Promise<NominatimResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const cacheKey = trimmed.toLowerCase();
  if (nominatimCache.has(cacheKey)) return nominatimCache.get(cacheKey)!;

  const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(trimmed)}&countrycodes=dz&limit=5&addressdetails=1`;
  try {
    const res = await fetch(url, {
      headers: { 'Accept-Language': 'ar,en' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
    const results: NominatimResult[] = data.map((d) => ({
      lat: parseFloat(d.lat),
      lon: parseFloat(d.lon),
      displayName: d.display_name,
    }));
    nominatimCache.set(cacheKey, results);
    return results;
  } catch {
    return [];
  }
}

/**
 * Simple in-memory marker clustering: groups nearby markers at low zoom into
 * a single cluster marker. This is a lightweight alternative to
 * leaflet.markercluster (avoids an extra dependency). Zooming in splits them.
 */
export function clusterMarkers(
  markers: Array<{ lat: number; lng: number; id: string }>,
  map: L.Map,
  gridSize: number = 60
): Array<{ type: 'single'; marker: typeof markers[0] } | { type: 'cluster'; lat: number; lng: number; count: number; items: typeof markers[] }> {
  const zoom = map.getZoom();
  if (zoom >= 13 || markers.length <= 1) {
    return markers.map((m) => ({ type: 'single' as const, marker: m }));
  }

  const bounds = map.getBounds();
  const north = bounds.getNorth();
  const south = bounds.getSouth();
  const east = bounds.getEast();
  const west = bounds.getWest();
  const latStep = (north - south) / gridSize;
  const lngStep = (east - west) / gridSize;

  const grid = new Map<string, typeof markers>();
  for (const m of markers) {
    if (!bounds.contains(L.latLng(m.lat, m.lng))) continue;
    const row = Math.floor((north - m.lat) / latStep);
    const col = Math.floor((m.lng - west) / lngStep);
    const key = `${row}:${col}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key)!.push(m);
  }

  const result: Array<{ type: 'single'; marker: typeof markers[0] } | { type: 'cluster'; lat: number; lng: number; count: number; items: typeof markers[] }> = [];
  for (const group of grid.values()) {
    if (group.length === 1) {
      result.push({ type: 'single', marker: group[0] });
    } else {
      const avgLat = group.reduce((s, m) => s + m.lat, 0) / group.length;
      const avgLng = group.reduce((s, m) => s + m.lng, 0) / group.length;
      result.push({ type: 'cluster', lat: avgLat, lng: avgLng, count: group.length, items: [group] });
    }
  }
  return result;
}

export { L };
