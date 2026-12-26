import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated, { cancelAnimation, Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { carouselVisuals, listVisuals } from '@/lib/marketing';
import { useCachedFetch } from '@/offline/cached-fetch';
import { useSyncStatus } from '@/offline/hooks';

import { ThemedText } from './themed-text';

const SLIDE_MS = 4000;
const GAP = Spacing.two + 4;
/** Width over height of one slide: a wide, low banner. */
const ASPECT = 2.3;
/** A slide never grows taller than this, however wide the screen. */
const MAX_HEIGHT = 170;

/** How many slides fit side by side: one on a phone, two on a tablet, three on a large tablet (by the width it is given). */
const perViewFor = (width: number) => (width >= 900 ? 3 : width >= 560 ? 2 : 1);

/** The picture on show zooms in slowly; the others rest. */
function Zoom({ active, uri, background }: { active: boolean; uri: string; background: string }) {
  const scale = useSharedValue(1);
  useEffect(() => {
    scale.value = withTiming(active ? 1.12 : 1, { duration: active ? SLIDE_MS + 600 : 300, easing: Easing.out(Easing.quad) });
  }, [active, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={[styles.image, style]}>
      <Image source={{ uri }} contentFit="cover" style={[styles.image, { backgroundColor: background }]} />
    </Animated.View>
  );
}

/** The "CAMPAIGN" tag, breathing gently so the eye finds it. */
function CampaignTag({ still }: { still: boolean }) {
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (still) return;
    pulse.value = withRepeat(withTiming(1.1, { duration: 700 }), -1, true);
    return () => cancelAnimation(pulse);
  }, [still, pulse]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }] }));
  return (
    <Animated.View style={[styles.tag, style]}>
      <ThemedText type="smallBold" style={styles.tagText}>CAMPAIGN</ThemedText>
    </Animated.View>
  );
}

/** The dot of the slide on show: a bar that fills until the next one. */
function ActiveDot({ run }: { run: boolean }) {
  const filled = useSharedValue(0);
  useEffect(() => {
    filled.value = 0;
    filled.value = run ? withTiming(1, { duration: SLIDE_MS, easing: Easing.linear }) : 1;
  }, [run, filled]);
  const style = useAnimatedStyle(() => ({ width: `${filled.value * 100}%` }));
  return (
    <View style={styles.bar}>
      <Animated.View style={[styles.barFill, style]} />
    </View>
  );
}

/**
 * Home's visuals slider: the active pictures Admin uploaded, as a low banner that slides on its own and by swipe. A phone shows
 * one picture at a time; a tablet shows two or three side by side and moves one picture at a time. Tapping a picture opens
 * Visuals. Videos and PDFs are left out (they open outside the app); with no picture (or nothing cached yet) the slider is not
 * drawn at all.
 */
export function VisualsSlider() {
  const theme = useTheme();
  // Home stays open, so the pictures are asked for again after every sync (2026-12-08); a first load that failed used to leave no banner.
  const { lastPullAt } = useSyncStatus();
  const list = useCachedFetch('visuals', () => listVisuals(), lastPullAt);
  // Campaign and branding pictures first: only those while there are any, else the product pictures (2026-11-27).
  const slides = carouselVisuals(list.data ?? []);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const listRef = useRef<FlatList>(null);
  const touching = useRef(false);
  const [held, setHeld] = useState(false);
  const still = useReducedMotion();
  const count = slides.length;
  const { reload } = list;
  useFocusEffect(
    useCallback(() => {
      if (count === 0) reload();
    }, [count, reload]),
  );

  // Never more slides across than there are pictures, so two pictures on a wide screen are not left with an empty third.
  const perView = Math.max(1, Math.min(perViewFor(width), count));
  const itemWidth = width > 0 ? (width - GAP * (perView - 1)) / perView : 0;
  const itemHeight = Math.min(itemWidth / ASPECT, MAX_HEIGHT);
  const step = itemWidth + GAP;
  /** The last position the strip can rest at: the final picture sits at the right edge. */
  const maxIndex = Math.max(0, count - perView);

  useEffect(() => {
    if (maxIndex < 1 || width === 0) return;
    const id = setInterval(() => {
      if (touching.current) return;
      setIndex((i) => {
        const next = i >= maxIndex ? 0 : i + 1;
        listRef.current?.scrollToOffset({ offset: next * step, animated: true });
        return next;
      });
    }, SLIDE_MS);
    return () => clearInterval(id);
  }, [maxIndex, width, step]);

  // Not null: Home's sticky tab bar is found by child position, and a missing child would shift it. The negative
  // margin cancels the gap Home puts between its children.
  if (count === 0) return <View style={styles.none} />;

  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    touching.current = false;
    if (step > 0) setIndex(Math.max(0, Math.min(maxIndex, Math.round(e.nativeEvent.contentOffset.x / step))));
  };

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={styles.wrap}>
      {width > 0 ? (
        <FlatList
          // A new width (rotation) lays the strip out again from the start.
          key={`${perView}-${Math.round(width)}`}
          ref={listRef}
          data={slides}
          keyExtractor={(v) => v.id}
          horizontal
          snapToInterval={step}
          snapToAlignment="start"
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          ItemSeparatorComponent={() => <View style={{ width: GAP }} />}
          getItemLayout={(_, i) => ({ length: step, offset: step * i, index: i })}
          onScrollBeginDrag={() => {
            touching.current = true;
            setHeld(true);
          }}
          onMomentumScrollEnd={onEnd}
          onScrollEndDrag={() => {
            touching.current = false;
            setHeld(false);
          }}
          extraData={`${index}-${held}`}
          renderItem={({ item, index: at }) => (
            <Pressable
              accessibilityRole="imagebutton"
              accessibilityLabel={item.title}
              onPress={() => router.push('/visuals')}
              style={[styles.card, { width: itemWidth, height: itemHeight }]}>
              <Zoom active={!still && !held && at === index} uri={item.fileUrl} background={theme.backgroundElement} />
              {item.category === 'CAMPAIGN_CREATIVE' ? <CampaignTag still={still} /> : null}
              {/* Keyed on being on show, so the title slides up each time its picture arrives. */}
              <Animated.View key={at === index ? 'on' : 'off'} entering={!still && at === index ? FadeInDown.duration(500) : undefined} style={styles.caption}>
                <ThemedText type="smallBold" numberOfLines={1} style={styles.captionText}>
                  {item.title}
                </ThemedText>
              </Animated.View>
            </Pressable>
          )}
        />
      ) : null}
      {maxIndex > 0 ? (
        <View style={styles.dots} pointerEvents="none">
          {Array.from({ length: maxIndex + 1 }, (_, i) => (
            i === index ? <ActiveDot key={`${i}-on`} run={!still && !held} /> : <View key={i} style={styles.dot} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden' },
  card: { overflow: 'hidden' },
  tag: { position: 'absolute', top: Spacing.two, left: Spacing.two, backgroundColor: '#E5484D', paddingHorizontal: Spacing.two, paddingVertical: 2 },
  tagText: { color: '#fff', fontSize: 11, lineHeight: 16, letterSpacing: 1 },
  bar: { width: 22, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.5)', overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: '#fff' },
  none: { height: 0, marginTop: -Spacing.three },
  image: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  caption: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, backgroundColor: 'rgba(0,0,0,0.4)' },
  captionText: { color: '#fff' },
  dots: { position: 'absolute', top: Spacing.two, right: Spacing.two, flexDirection: 'row', gap: 4 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.5)' },
});
