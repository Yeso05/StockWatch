import { Link, router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  getCachedInventory,
  getCachedStockHistory,
  type StockHistoryEntry,
} from '../data/products';
import { useInventorySync } from '../data/InventorySyncProvider';
import { SyncStatusBanner } from '../components/SyncStatusBanner';
import { supabase } from '../lib/supabase';

export default function HistoryScreen() {
  const database = useSQLiteContext();
  const [entries, setEntries] = useState<StockHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { state: syncState, refresh } = useInventorySync();

  const loadCachedHistory = useCallback(async () => {
    if (!supabase) {
      throw new Error('Supabase authentication is not configured.');
    }
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) {
      throw sessionError;
    }
    if (!data.session) {
      throw new Error('Sign in to view stock history.');
    }
    await getCachedInventory(database, data.session.user.id);
    setEntries(await getCachedStockHistory(database));
  }, [database]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      async function load() {
        setLoading(true);
        setError(null);
        try {
          await loadCachedHistory();
          await refresh();
          if (active) {
            await loadCachedHistory();
          }
        } catch (reason) {
          if (active) {
            setError(errorMessage(reason));
          }
        } finally {
          if (active) {
            setLoading(false);
          }
        }
      }
      void load();
      return () => {
        active = false;
      };
    }, [loadCachedHistory, refresh]),
  );

  const displayedEntries = syncState.result?.history ?? entries;

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          <Link href="/" asChild>
            <Pressable accessibilityRole="button">
              <Text style={styles.link}>‹ Inventory</Text>
            </Pressable>
          </Link>
        </View>
        <Text style={styles.title}>Stock history</Text>
        <Text style={styles.subtitle}>
          Recent stock changes shared with your organization.
        </Text>
        <SyncStatusBanner />
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
        {loading && displayedEntries.length === 0 ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.subtitle}>Loading history…</Text>
          </View>
        ) : displayedEntries.length ? (
          <>
            <Text style={styles.caption}>Showing the latest 100 updates</Text>
            {displayedEntries.map((entry) => (
              <Pressable
                accessibilityRole="button"
                key={entry.id}
                onPress={() =>
                  router.push({
                    pathname: '/products/[id]',
                    params: { id: entry.productId },
                  })
                }
                style={styles.row}
              >
                <View style={styles.copy}>
                  <Text style={styles.product}>{entry.productName}</Text>
                  <Text style={styles.change}>
                    {entry.type === 'adjustment'
                      ? 'Stock adjusted'
                      : entry.type === 'in'
                        ? 'Stock added'
                        : 'Stock removed'}
                    {' · '}
                    {entry.actorName}
                  </Text>
                  {entry.note ? (
                    <Text numberOfLines={2} style={styles.note}>
                      {entry.note}
                    </Text>
                  ) : null}
                  <Text style={styles.date}>{formatTime(entry.effectiveAt)}</Text>
                </View>
                <Text
                  style={[
                    styles.delta,
                    entry.type === 'out' && styles.deltaOut,
                  ]}
                >
                  {entry.type === 'in' ? '+' : ''}
                  {entry.quantityDelta}
                </Text>
              </Pressable>
            ))}
          </>
        ) : (
          <Text style={styles.empty}>
            {error
              ? 'No cached stock history is available.'
              : 'No stock changes have been recorded yet.'}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

const colors = {
  primary: '#176b53',
  ink: '#18332c',
  muted: '#64756f',
  border: '#e4eae6',
  background: '#f5f8f6',
};
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 44 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  link: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  title: { color: colors.ink, fontSize: 28, fontWeight: '700' },
  subtitle: { marginTop: 6, color: colors.muted, fontSize: 14, lineHeight: 20 },
  caption: { marginTop: 22, color: colors.muted, fontSize: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  copy: { flex: 1, paddingRight: 12 },
  product: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  change: { marginTop: 4, color: colors.muted, fontSize: 13 },
  note: { marginTop: 5, color: colors.ink, fontSize: 13 },
  date: { marginTop: 5, color: colors.muted, fontSize: 12 },
  delta: { color: colors.primary, fontSize: 17, fontWeight: '700' },
  deltaOut: { color: '#ad332e' },
  error: { marginTop: 18, color: '#ad332e', lineHeight: 20 },
  empty: { marginTop: 24, color: colors.muted, lineHeight: 20 },
  loading: { alignItems: 'center', gap: 12, marginTop: 36 },
});
