/**
 * Kratos2DMap - Lightweight pure-2D Slippy-Tile Map + Route Polyline + Roadstr Directional Cursor
 *
 * ZERO MapLibre, ZERO WebView, ZERO Google Maps / GMS, ZERO API KEYS:
 * - Pure Web Mercator 2D tile grid fetching standard OpenStreetMap tiles
 *   (`tile.openstreetmap.org`) recolored on-device into an obsidian dark theme
 *   using Roadstr's `invert + hue-rotate(180deg) + saturate(0.5) + brightness(0.82)`
 *   ColorMatrix pipeline (never relies on CARTO's API-key-gated dark endpoint).
 * - SVG recorded route polyline in glowing Nostr Violet.
 * - Roadstr-inspired directional arrow cursor (ported from NativeMapCursorOverlayView.kt)
 *   with GPS accuracy halo ring.
 * - Dynamic metric/imperial 2D scale bar, Offline Stealth Grid toggle & zoom +/- controls.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { encryptedVaultService } from '../../services/native/EncryptedVaultService';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  PanResponder,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  Polyline,
  Stop,
} from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../styles/theme';
import {
  computeFitViewport,
  latLonToWorldPx,
  metersPerPixel,
  worldPxToLatLon,
  type RoutePoint,
} from '../../utils/routeGeometry';

const TILE_SIZE = 256;
// Pure OpenStreetMap raster tiles (zero API key required), recolored locally on-device
// into a dark obsidian theme using Roadstr's ColorMatrix transform (CARTO's anonymous
// dark endpoint now serves "API KEY REQUIRED" watermarks).
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_HEADERS = {
  'User-Agent': 'KratosMap/AOSP',
  'Cache-Control': 'no-store, no-cache',
  Pragma: 'no-cache',
};
const MAX_RENDERED_TILES = 36;
const MAX_TILE_NETWORK_ZOOM = 16;
const MAP_STEALTH_PREF_KEY = '@kratos:map_stealth_offline';

// Roadstr dark-map ColorMatrix recoloring: invert lightness -> hue-rotate(180deg) ->
// saturate(0.5) -> brightness(0.82). Ordered for RN 0.76 Android FilterHelper.preConcat
// (right-to-left application: invert runs first, brightness runs last).
const DARK_OSM_TILE_FILTER = [
  { brightness: 0.82 },
  { saturate: 0.5 },
  { hueRotate: '180deg' },
  { invert: 1 },
] as const;

export interface CursorPosition {
  lat: number;
  lon: number;
  heading?: number | null;
  accuracy?: number | null;
}

interface Kratos2DMapProps {
  mode: 'live' | 'summary' | 'preview';
  points: RoutePoint[];
  cursor?: CursorPosition | null;
  height?: number;
  accentColor?: string;
  distanceLabel?: string;
  showZoomControls?: boolean;
  /**
   * When true, strictly disables all remote raster tile fetches (pure offline
   * vector topo grid) so zero GPS tile coordinates leave the device.
   */
  stealthOffline?: boolean;
  /** Enable 2D swipe-to-pan (default: true). */
  interactive?: boolean;
  /** Notifies parent ScrollViews to pause vertical scrolling while dragging the map. */
  onInteractionChange?: (dragging: boolean) => void;
  onRecenter?: () => void;
}

function formatScaleBar(rawMeters: number): { label: string; meters: number } {
  const steps = [10, 20, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000];
  let best = steps[0];
  for (const s of steps) {
    if (s <= rawMeters) best = s;
    else break;
  }
  return {
    meters: best,
    label: best >= 1000 ? `${best / 1000} km` : `${best} m`,
  };
}

export const Kratos2DMap: React.FC<Kratos2DMapProps> = ({
  mode,
  points,
  cursor,
  height = 220,
  accentColor = theme.colors.violetBright,
  distanceLabel,
  showZoomControls = mode === 'live' || mode === 'preview',
  stealthOffline,
  interactive = true,
  onInteractionChange,
  onRecenter,
}) => {
  const [size, setSize] = useState({ width: 340, height });
  const [liveZoom, setLiveZoom] = useState(15);
  const [userStealthPref, setUserStealthPref] = useState(false);
  const [manualCenter, setManualCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [dragDelta, setDragDelta] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  const isStealthActive = stealthOffline === true || (stealthOffline === undefined && userStealthPref);
  const isPanned = manualCenter !== null || dragDelta.dx !== 0 || dragDelta.dy !== 0;

  useEffect(() => {
    if (stealthOffline !== undefined) return;
    AsyncStorage.getItem(MAP_STEALTH_PREF_KEY)
      .then((val) => {
        if (val === 'true') setUserStealthPref(true);
      })
      .catch(() => {});
  }, [stealthOffline]);

  // Wipe unencrypted Fresco/OkHttp tile caches on unmount so z/x/y tiles never persist on flash
  useEffect(() => {
    return () => {
      encryptedVaultService.purgeTransientCaches().catch(() => {});
    };
  }, []);

  const toggleStealthMode = () => {
    const next = !userStealthPref;
    setUserStealthPref(next);
    AsyncStorage.setItem(MAP_STEALTH_PREF_KEY, next ? 'true' : 'false').catch(() => {});
    if (next) {
      encryptedVaultService.purgeTransientCaches().catch(() => {});
    }
  };

  const handleRecenter = () => {
    setManualCenter(null);
    setDragDelta({ dx: 0, dy: 0 });
    onRecenter?.();
  };

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height: h } = e.nativeEvent.layout;
    if (width > 0 && h > 0 && (Math.abs(width - size.width) > 2 || Math.abs(h - size.height) > 2)) {
      setSize({ width, height: h });
    }
  };

  // Resolve base viewport center + zoom (auto-follow cursor or fitted summary route)
  const autoViewport = useMemo(() => {
    if (mode === 'summary' && points.length >= 2) {
      return computeFitViewport(points, size.width, size.height, 34, 4, MAX_TILE_NETWORK_ZOOM);
    }
    if (cursor) {
      return {
        centerLat: cursor.lat,
        centerLon: cursor.lon,
        zoom: liveZoom,
      };
    }
    if (points.length > 0) {
      const last = points[points.length - 1];
      return {
        centerLat: last.lat,
        centerLon: last.lon,
        zoom: liveZoom,
      };
    }
    return null;
  }, [mode, points, cursor, size.width, size.height, liveZoom]);

  const viewport = useMemo(() => {
    if (!autoViewport) return null;
    if (manualCenter) {
      return {
        centerLat: manualCenter.lat,
        centerLon: manualCenter.lon,
        zoom: mode === 'summary' ? autoViewport.zoom : liveZoom,
      };
    }
    return autoViewport;
  }, [autoViewport, manualCenter, mode, liveZoom]);

  // Keep latest viewport & callbacks in refs so PanResponder never reads stale closures
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const onInteractionChangeRef = useRef(onInteractionChange);
  onInteractionChangeRef.current = onInteractionChange;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_evt, gs) =>
        interactiveRef.current &&
        viewportRef.current !== null &&
        (Math.abs(gs.dx) > 4 || Math.abs(gs.dy) > 4),
      onMoveShouldSetPanResponderCapture: (_evt, gs) =>
        interactiveRef.current &&
        viewportRef.current !== null &&
        (Math.abs(gs.dx) > 6 || Math.abs(gs.dy) > 6),
      onPanResponderGrant: () => {
        onInteractionChangeRef.current?.(true);
      },
      onPanResponderMove: (_evt, gs) => {
        setDragDelta({ dx: gs.dx, dy: gs.dy });
      },
      onPanResponderRelease: (_evt, gs) => {
        const vp = viewportRef.current;
        if (vp && (Math.abs(gs.dx) > 1 || Math.abs(gs.dy) > 1)) {
          const z = Math.max(2, Math.min(MAX_TILE_NETWORK_ZOOM, Math.round(vp.zoom)));
          const baseWorld = latLonToWorldPx(vp.centerLat, vp.centerLon, z, TILE_SIZE);
          const nextCenter = worldPxToLatLon(
            baseWorld.x - gs.dx,
            baseWorld.y - gs.dy,
            z,
            TILE_SIZE
          );
          setManualCenter(nextCenter);
        }
        setDragDelta({ dx: 0, dy: 0 });
        onInteractionChangeRef.current?.(false);
      },
      onPanResponderTerminate: () => {
        setDragDelta({ dx: 0, dy: 0 });
        onInteractionChangeRef.current?.(false);
      },
      onPanResponderTerminationRequest: () => false,
    })
  ).current;

  // Compute slippy tiles covering viewport (including live drag offset; skipped in Stealth mode)
  const tileLayer = useMemo(() => {
    if (!viewport) return { tiles: [], centerWorld: { x: 0, y: 0 } };
    const z = Math.max(2, Math.min(MAX_TILE_NETWORK_ZOOM, Math.round(viewport.zoom)));
    const baseWorld = latLonToWorldPx(viewport.centerLat, viewport.centerLon, z, TILE_SIZE);
    const centerWorld = {
      x: baseWorld.x - dragDelta.dx,
      y: baseWorld.y - dragDelta.dy,
    };
    if (isStealthActive) {
      return { tiles: [], centerWorld, z };
    }
    const maxTileIdx = Math.pow(2, z);

    const leftWorld = centerWorld.x - size.width / 2;
    const topWorld = centerWorld.y - size.height / 2;
    const rightWorld = centerWorld.x + size.width / 2;
    const bottomWorld = centerWorld.y + size.height / 2;

    const minTx = Math.floor(leftWorld / TILE_SIZE);
    const maxTx = Math.floor(rightWorld / TILE_SIZE);
    const minTy = Math.max(0, Math.floor(topWorld / TILE_SIZE));
    const maxTy = Math.min(maxTileIdx - 1, Math.floor(bottomWorld / TILE_SIZE));

    const tiles: Array<{ key: string; uri: string; left: number; top: number }> = [];
    for (let tx = minTx; tx <= maxTx && tiles.length < MAX_RENDERED_TILES; tx++) {
      const wrappedTx = ((tx % maxTileIdx) + maxTileIdx) % maxTileIdx;
      for (let ty = minTy; ty <= maxTy && tiles.length < MAX_RENDERED_TILES; ty++) {
        const left = tx * TILE_SIZE - leftWorld;
        const top = ty * TILE_SIZE - topWorld;
        const uri = OSM_TILE_URL
          .replace('{z}', String(z))
          .replace('{x}', String(wrappedTx))
          .replace('{y}', String(ty));
        tiles.push({ key: `osm_${z}_${tx}_${ty}`, uri, left, top });
      }
    }
    return { tiles, centerWorld, z };
  }, [viewport, dragDelta.dx, dragDelta.dy, size.width, size.height, isStealthActive]);

  // Project route points to screen SVG coords
  const projected = useMemo(() => {
    if (!viewport || tileLayer.z === undefined) {
      return { polylineStr: '', startPt: null, endPt: null, cursorPt: null, accuracyRadiusPx: 0 };
    }
    const z = tileLayer.z;
    const halfW = size.width / 2;
    const halfH = size.height / 2;
    const cx = tileLayer.centerWorld.x;
    const cy = tileLayer.centerWorld.y;

    const toScreen = (lat: number, lon: number) => {
      const w = latLonToWorldPx(lat, lon, z, TILE_SIZE);
      return { x: w.x - cx + halfW, y: w.y - cy + halfH };
    };

    // Subsample only for rendering speed if > 600 points
    const stride = points.length > 600 ? Math.ceil(points.length / 600) : 1;
    const coords: string[] = [];
    let startPt: { x: number; y: number } | null = null;
    let endPt: { x: number; y: number } | null = null;

    for (let i = 0; i < points.length; i += stride) {
      const s = toScreen(points[i].lat, points[i].lon);
      if (i === 0) startPt = s;
      coords.push(`${s.x.toFixed(1)},${s.y.toFixed(1)}`);
    }
    if (points.length > 0) {
      endPt = toScreen(points[points.length - 1].lat, points[points.length - 1].lon);
      if ((points.length - 1) % stride !== 0) {
        coords.push(`${endPt.x.toFixed(1)},${endPt.y.toFixed(1)}`);
      }
    }

    const cursorPt = cursor ? toScreen(cursor.lat, cursor.lon) : endPt;
    const mpp = metersPerPixel(viewport.centerLat, z);
    const accuracyRadiusPx =
      cursor?.accuracy && cursor.accuracy > 0
        ? Math.max(10, Math.min(48, cursor.accuracy / mpp))
        : 0;

    return {
      polylineStr: coords.join(' '),
      startPt,
      endPt,
      cursorPt,
      accuracyRadiusPx,
    };
  }, [viewport, tileLayer, points, cursor, size.width, size.height]);

  // Dynamic 2D scale bar (~72px target width)
  const scaleInfo = useMemo(() => {
    if (!viewport || tileLayer.z === undefined) return null;
    const mpp = metersPerPixel(viewport.centerLat, tileLayer.z);
    const bar = formatScaleBar(mpp * 80);
    return {
      label: bar.label,
      widthPx: Math.max(28, Math.min(96, bar.meters / mpp)),
    };
  }, [viewport, tileLayer.z]);

  const headingDeg =
    cursor?.heading !== null && cursor?.heading !== undefined && cursor.heading >= 0
      ? cursor.heading
      : 0;

  return (
    <View
      style={[styles.frame, { height }]}
      onLayout={handleLayout}
      {...panResponder.panHandlers}
    >
      {/* Offline-safe subtle topographic dark grid backdrop */}
      <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFill}>
        {[0.25, 0.5, 0.75].map((f) => (
          <React.Fragment key={f}>
            <Line
              x1={0}
              y1={size.height * f}
              x2={size.width}
              y2={size.height * f}
              stroke="rgba(139, 92, 246, 0.08)"
              strokeWidth={1}
            />
            <Line
              x1={size.width * f}
              y1={0}
              x2={size.width * f}
              y2={size.height}
              stroke="rgba(139, 92, 246, 0.08)"
              strokeWidth={1}
            />
          </React.Fragment>
        ))}
      </Svg>

      {/* Pure 2D Slippy OpenStreetMap Tiles recolored on-device to obsidian dark (zero API keys) */}
      {viewport && !isStealthActive && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { filter: DARK_OSM_TILE_FILTER as any }]}
          >
            {tileLayer.tiles.map((t) => (
              <Image
                key={t.key}
                source={{ uri: t.uri, headers: TILE_HEADERS, cache: 'reload' }}
                style={[
                  styles.tile,
                  {
                    left: t.left,
                    top: t.top,
                  },
                ]}
                resizeMode="cover"
              />
            ))}
          </View>
          {/* Subtle obsidian-violet tint overlay so the neon violet route pops cleanly */}
          <View style={styles.tintOverlay} />
        </View>
      )}

      {/* Vector Route Polyline + Start/Finish Markers + Roadstr Directional Cursor */}
      {viewport ? (
        <Svg
          width={size.width}
          height={size.height}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <SvgLinearGradient id="kratosArrowGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor="#E9D5FF" />
              <Stop offset="50%" stopColor={accentColor} />
              <Stop offset="100%" stopColor="#6D28D9" />
            </SvgLinearGradient>
          </Defs>

          {projected.polylineStr.length > 0 && (
            <>
              {/* Wide luminous colored trail aura */}
              <Polyline
                points={projected.polylineStr}
                fill="none"
                stroke={accentColor}
                strokeWidth={12}
                strokeOpacity={0.36}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Main vivid colored route trail */}
              <Polyline
                points={projected.polylineStr}
                fill="none"
                stroke={accentColor}
                strokeWidth={5.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Bright core highlight */}
              <Polyline
                points={projected.polylineStr}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth={2}
                strokeOpacity={0.9}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}

          {/* Start pin (Emerald) */}
          {projected.startPt && (
            <G>
              <Circle
                cx={projected.startPt.x}
                cy={projected.startPt.y}
                r={7}
                fill="#22C55E"
                stroke="#07060B"
                strokeWidth={2}
              />
            </G>
          )}

          {/* Finish pin in summary mode */}
          {mode === 'summary' && projected.endPt && points.length > 1 && (
            <G>
              <Circle
                cx={projected.endPt.x}
                cy={projected.endPt.y}
                r={10}
                fill="rgba(168, 85, 247, 0.3)"
              />
              <Circle
                cx={projected.endPt.x}
                cy={projected.endPt.y}
                r={6.5}
                fill="#F59E0B"
                stroke="#07060B"
                strokeWidth={2}
              />
            </G>
          )}

          {/* Live / Preview Directional Cursor (ported from Roadstr NativeMapCursorOverlayView.kt) */}
          {mode !== 'summary' && projected.cursorPt && (
            <G>
              {projected.accuracyRadiusPx > 0 && (
                <Circle
                  cx={projected.cursorPt.x}
                  cy={projected.cursorPt.y}
                  r={projected.accuracyRadiusPx}
                  fill="rgba(139, 92, 246, 0.14)"
                  stroke="rgba(168, 85, 247, 0.4)"
                  strokeWidth={1}
                />
              )}
              <G
                transform={`translate(${projected.cursorPt.x}, ${projected.cursorPt.y}) rotate(${headingDeg}) translate(-24, -22)`}
              >
                <Path
                  d="M 24 5.5 L 36 33 C 36.3 33.7 35.6 34.4 34.9 34.1 L 24 29.6 L 13.1 34.1 C 12.4 34.4 11.7 33.7 12 33 Z"
                  fill="url(#kratosArrowGrad)"
                  stroke="#07060B"
                  strokeWidth={1.8}
                  strokeLinejoin="round"
                />
                <Line
                  x1={24}
                  y1={10}
                  x2={24}
                  y2={25.5}
                  stroke="rgba(255,255,255,0.65)"
                  strokeWidth={1.4}
                  strokeLinecap="round"
                />
              </G>
            </G>
          )}
        </Svg>
      ) : (
        <View style={styles.emptyOverlay}>
          <Ionicons name="navigate-circle-outline" size={28} color={theme.colors.violetBright} />
          <Text style={styles.emptyText}>Acquiring AOSP GNSS lock...</Text>
        </View>
      )}

      {/* Top-left live Distance Meter pill */}
      {distanceLabel && (
        <View style={styles.distanceBadge}>
          <Ionicons name="git-branch-outline" size={12} color={theme.colors.violetBright} />
          <Text style={styles.distanceBadgeText}>{distanceLabel}</Text>
        </View>
      )}

      {/* Right-side Controls: Recenter Cursor, Stealth Offline Grid, Zoom +/- */}
      {viewport && (showZoomControls || isPanned) && (
        <View style={styles.zoomControls}>
          <TouchableOpacity
            style={[styles.zoomBtn, isPanned && styles.zoomBtnRecenterActive]}
            onPress={handleRecenter}
            activeOpacity={0.75}
            accessibilityLabel="Recenter map on GPS cursor"
          >
            <Ionicons
              name="locate"
              size={15}
              color={isPanned ? '#E9D5FF' : theme.colors.textBright}
            />
          </TouchableOpacity>
          {showZoomControls && (
            <>
              <TouchableOpacity
                style={[styles.zoomBtn, isStealthActive && styles.zoomBtnStealthActive]}
                onPress={toggleStealthMode}
                activeOpacity={0.75}
                accessibilityLabel="Toggle offline stealth map grid"
              >
                <Ionicons
                  name={isStealthActive ? 'shield-checkmark' : 'eye-off-outline'}
                  size={15}
                  color={isStealthActive ? '#4ADE80' : theme.colors.textBright}
                />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.zoomBtn}
                onPress={() => setLiveZoom((z) => Math.min(MAX_TILE_NETWORK_ZOOM, z + 1))}
                activeOpacity={0.75}
              >
                <Ionicons name="add" size={16} color={theme.colors.textBright} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.zoomBtn}
                onPress={() => setLiveZoom((z) => Math.max(11, z - 1))}
                activeOpacity={0.75}
              >
                <Ionicons name="remove" size={16} color={theme.colors.textBright} />
              </TouchableOpacity>
            </>
          )}
        </View>
      )}

      {/* Bottom scale bar + attribution / stealth indicator */}
      {scaleInfo && (
        <View style={styles.bottomBar} pointerEvents="none">
          <View style={styles.scaleWrap}>
            <View style={[styles.scaleLine, { width: scaleInfo.widthPx }]} />
            <Text style={styles.scaleLabel}>{scaleInfo.label}</Text>
          </View>
          <Text style={styles.attribution}>
            {isStealthActive ? 'OFFLINE STEALTH GRID • 0 TILE REQUESTS' : '© OpenStreetMap'}
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#0C0A14',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.28)',
    position: 'relative',
  },
  tile: {
    position: 'absolute',
    width: TILE_SIZE + 0.5,
    height: TILE_SIZE + 0.5,
  },
  tintOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11, 8, 22, 0.22)',
  },
  emptyOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.colors.textSecondary,
    letterSpacing: 0.3,
  },
  distanceBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(11, 10, 18, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.4)',
  },
  distanceBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: theme.colors.textBright,
    fontVariant: ['tabular-nums'],
  },
  zoomControls: {
    position: 'absolute',
    top: 10,
    right: 10,
    gap: 6,
  },
  zoomBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: 'rgba(11, 10, 18, 0.86)',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnStealthActive: {
    borderColor: 'rgba(74, 222, 128, 0.65)',
    backgroundColor: 'rgba(20, 48, 32, 0.9)',
  },
  zoomBtnRecenterActive: {
    borderColor: 'rgba(168, 85, 247, 0.9)',
    backgroundColor: 'rgba(109, 40, 217, 0.88)',
  },
  bottomBar: {
    position: 'absolute',
    left: 10,
    right: 10,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  scaleWrap: {
    alignItems: 'flex-start',
    gap: 2,
  },
  scaleLine: {
    height: 3,
    borderBottomWidth: 2,
    borderLeftWidth: 1.5,
    borderRightWidth: 1.5,
    borderColor: theme.colors.textSecondary,
  },
  scaleLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: theme.colors.textSecondary,
    backgroundColor: 'rgba(7, 6, 11, 0.65)',
    paddingHorizontal: 4,
    borderRadius: 4,
  },
  attribution: {
    fontSize: 9,
    fontWeight: '600',
    color: 'rgba(196, 190, 218, 0.6)',
    backgroundColor: 'rgba(7, 6, 11, 0.65)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
});

export default Kratos2DMap;
