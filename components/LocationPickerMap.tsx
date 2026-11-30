import { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Navigation, MapPin } from 'lucide-react-native';
import { useI18n } from '@/lib/i18n';
import { Colors } from '@/constants/colors';
import { radius } from '@/constants/theme';
import {
  useLeafletMap,
  getCurrentPosition,
  searchNominatim,
  useDebounce,
  L,
} from '@/lib/useLeaflet';
import {
  DEFAULT_CENTER,
  DEFAULT_ZOOM,
  ALGERIA_BOUNDS,
  createTileLayer,
  createVeloraDivIcon,
} from '@/lib/mapConfig';

interface LocationPickerMapProps {
  latitude: string;
  longitude: string;
  onLocationChange: (lat: string, lng: string) => void;
  wilayaName?: string;
  communeName?: string;
  height?: number;
}

export function LocationPickerMap({
  latitude,
  longitude,
  onLocationChange,
  wilayaName,
  communeName,
  height = 280,
}: LocationPickerMapProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const map = useLeafletMap(containerRef, {
    center: latitude && longitude ? [parseFloat(latitude), parseFloat(longitude)] : DEFAULT_CENTER,
    zoom: latitude && longitude ? 13 : DEFAULT_ZOOM,
    minZoom: 4,
    maxBounds: ALGERIA_BOUNDS,
    zoomControl: Platform.OS === 'web',
  });
  const markerRef = useRef<L.Marker | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const [locating, setLocating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 800);
  const [searchResults, setSearchResults] = useState<Array<{ lat: number; lon: number; displayName: string }>>([]);
  const [showSearch, setShowSearch] = useState(false);

  // Tile layer
  useEffect(() => {
    if (!map) return;
    const layer = createTileLayer('standard');
    layer.addTo(map);
    tileRef.current = layer;
  }, [map]);

  // Place/move marker
  useEffect(() => {
    if (!map) return;
    const lat = latitude ? parseFloat(latitude) : NaN;
    const lng = longitude ? parseFloat(longitude) : NaN;
    if (isNaN(lat) || isNaN(lng)) return;

    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
    } else {
      const m = L.marker([lat, lng], { icon: createVeloraDivIcon('V'), draggable: true });
      m.on('dragend', (e: any) => {
        const ll = (e.target as L.Marker).getLatLng();
        onLocationChange(ll.lat.toFixed(6), ll.lng.toFixed(6));
      });
      m.addTo(map);
      markerRef.current = m;
    }
  }, [map, latitude, longitude, onLocationChange]);

  // Click to place marker
  useEffect(() => {
    if (!map) return;
    const handler = (e: L.LeafletMouseEvent) => {
      onLocationChange(e.latlng.lat.toFixed(6), e.latlng.lng.toFixed(6));
    };
    map.on('click', handler);
    return () => { map.off('click', handler); };
  }, [map, onLocationChange]);

  // Nominatim search
  useEffect(() => {
    if (debouncedSearch.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    let active = true;
    (async () => {
      const results = await searchNominatim(debouncedSearch);
      if (active) {
        setSearchResults(results);
        setShowSearch(true);
      }
    })();
    return () => { active = false; };
  }, [debouncedSearch]);

  const handleLocateMe = async () => {
    setLocating(true);
    try {
      const { lat, lng } = await getCurrentPosition();
      onLocationChange(lat.toFixed(6), lng.toFixed(6));
      if (map) map.flyTo([lat, lng], 14, { duration: 0.5 });
    } catch {
      // silent
    } finally {
      setLocating(false);
    }
  };

  const handleSearchSelect = (r: { lat: number; lon: number; displayName: string }) => {
    onLocationChange(r.lat.toFixed(6), r.lon.toFixed(6));
    if (map) map.flyTo([r.lat, r.lon], 14, { duration: 0.5 });
    setShowSearch(false);
    setSearchQuery(r.displayName.split(',')[0]);
  };

  // Try to geocode wilaya+commune on mount if no coords
  useEffect(() => {
    if (latitude && longitude) return;
    if (!wilayaName && !communeName) return;
    let active = true;
    (async () => {
      const q = [communeName, wilayaName, 'الجزائر'].filter(Boolean).join(', ');
      const results = await searchNominatim(q);
      if (active && results.length > 0 && !latitude && !longitude) {
        onLocationChange(results[0].lat.toFixed(6), results[0].lon.toFixed(6));
        if (map) map.flyTo([results[0].lat, results[0].lon], 12, { duration: 0.5 });
      }
    })();
    return () => { active = false; };
  }, []);

  return (
    <View style={[styles.container, { height }]}>
      {/* Search */}
      <View style={styles.searchRow}>
        <View style={styles.searchInputWrap}>
          <MapPin size={16} color={Colors.neutral.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('map.searchPlaceholder')}
            placeholderTextColor={Colors.neutral.light}
          />
        </View>
        <TouchableOpacity style={styles.locateBtn} onPress={handleLocateMe} disabled={locating}>
          <Navigation size={18} color={Colors.neutral.white} />
          <Text style={styles.locateText}>{t('map.myLocation')}</Text>
        </TouchableOpacity>
      </View>

      {showSearch && searchResults.length > 0 && (
        <View style={styles.searchDropdown}>
          {searchResults.slice(0, 4).map((r, i) => (
            <TouchableOpacity key={i} style={styles.searchItem} onPress={() => handleSearchSelect(r)}>
              <MapPin size={14} color={Colors.primary.main} />
              <Text style={styles.searchItemText} numberOfLines={2}>{r.displayName}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <View style={styles.mapWrap}>
        <div ref={containerRef} style={{ width: '100%', flex: 1, background: '#e5e5e5', borderBottomLeftRadius: 12, borderBottomRightRadius: 12 }} />
        {!latitude && !longitude && (
          <View style={styles.hintOverlay}>
            <View style={styles.hintBadge}>
              <MapPin size={16} color={Colors.primary.main} />
              <Text style={styles.hintText}>{t('map.tapToPlace')}</Text>
            </View>
          </View>
        )}
      </View>
    </View>
  );
}

// TextInput is imported from react-native but we need web-compatible styles
import { TextInput } from 'react-native';

const styles = StyleSheet.create({
  container: { borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: Colors.neutral.borderLight },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, backgroundColor: Colors.neutral.white },
  searchInputWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Colors.neutral.surface, borderRadius: radius.sm, paddingHorizontal: 10, height: 38 },
  searchInput: { flex: 1, fontSize: 13, color: Colors.neutral.text, fontFamily: 'System', outlineStyle: 'none' as any },
  locateBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Colors.primary.main, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.sm },
  locateText: { color: Colors.neutral.white, fontSize: 12, fontWeight: '700', fontFamily: 'System' },
  searchDropdown: { position: 'absolute', top: 52, right: 8, left: 8, backgroundColor: Colors.neutral.white, borderRadius: radius.sm, elevation: 4, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, zIndex: 100 },
  searchItem: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderBottomWidth: 1, borderBottomColor: Colors.neutral.borderLight },
  searchItemText: { flex: 1, fontSize: 12, color: Colors.neutral.text, fontFamily: 'System' },
  mapWrap: { flex: 1, position: 'relative' as any },
  hintOverlay: { position: 'absolute', top: 8, right: 8, zIndex: 500 },
  hintBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.95)', paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.full, elevation: 2, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 3 },
  hintText: { fontSize: 12, fontWeight: '600', color: Colors.primary.main, fontFamily: 'System' },
});
