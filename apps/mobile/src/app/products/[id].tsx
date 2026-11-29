import { Link, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  changeStock,
  deleteProduct,
  getCachedInventory,
  getCachedStockHistory,
  type Product,
  type StockHistoryEntry,
  type StockMovementType,
} from '../../data/products';
import { useInventorySync } from '../../data/InventorySyncProvider';
import { canWriteInventory } from '../../data/permissions';
import { SyncStatusBanner } from '../../components/SyncStatusBanner';
import { supabase } from '../../lib/supabase';

export default function ProductDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const productId = Array.isArray(id) ? id[0] : id;
  const database = useSQLiteContext();
  const { state: syncState, refresh: requestSync } = useInventorySync();
  const [cachedProduct, setCachedProduct] = useState<Product | null>(null);
  const [sessionUserId, setSessionUserId] = useState<string | null>(null);
  const [cachedHistory, setCachedHistory] = useState<StockHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingStock, setSavingStock] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [amount, setAmount] = useState('1');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const syncedResult =
    syncState.result?.member.id === sessionUserId ? syncState.result : null;
  const product = syncedResult
    ? syncedResult.items.find((item) => item.id === productId) ?? null
    : cachedProduct;
  const history = syncedResult
    ? syncedResult.history.filter((entry) => entry.productId === productId)
    : cachedHistory;
  const member = syncedResult?.member ?? null;

  const refreshProduct = useCallback(
    async () => {
      if (!productId) {
        throw new Error('A product ID is required.');
      }
      if (!supabase) {
        throw new Error('Supabase authentication is not configured.');
      }
      await requestSync();
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        throw sessionError;
      }
      if (!data.session) {
        throw new Error('Sign in to view inventory.');
      }
      const cached = await getCachedInventory(database, data.session.user.id);
      setCachedProduct(
        cached.items.find((item) => item.id === productId) ?? null,
      );
      setCachedHistory(await getCachedStockHistory(database, productId));
    },
    [database, productId, requestSync],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      async function load() {
        setLoading(true);
        setError(null);
        try {
          if (!productId || !supabase) {
            throw new Error(
              !productId
                ? 'A product ID is required.'
                : 'Supabase authentication is not configured.',
            );
          }
          const { data, error: sessionError } = await supabase.auth.getSession();
          if (sessionError) {
            throw sessionError;
          }
          if (!data.session) {
            throw new Error('Sign in to view inventory.');
          }
          setSessionUserId(data.session.user.id);
          const cached = await getCachedInventory(database, data.session.user.id);
          if (!active) {
            return;
          }
          setCachedProduct(
            cached.items.find((item) => item.id === productId) ?? null,
          );
          setCachedHistory(await getCachedStockHistory(database, productId));
          await refreshProduct();
          if (active) {
            const refreshed = await getCachedInventory(
              database,
              data.session.user.id,
            );
            setCachedProduct(
              refreshed.items.find((item) => item.id === productId) ?? null,
            );
            setCachedHistory(await getCachedStockHistory(database, productId));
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
    }, [database, productId, refreshProduct]),
  );

  async function handleRefresh() {
    setError(null);
    try {
      await refreshProduct();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function handleStockChange(type: StockMovementType) {
    if (!product) {
      return;
    }
    if (!canWriteInventory(member?.role ?? null, syncState.connectivity)) {
      setError('Stock changes require an active internet connection.');
      return;
    }
    const quantity = Number(amount);
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      setError('Enter a whole-number quantity greater than zero.');
      return;
    }
    if (type === 'out' && quantity > product.quantity) {
      setError('The quantity cannot exceed the current stock.');
      return;
    }

    setSavingStock(true);
    setError(null);
    setConfirmation(null);
    try {
      const result = await changeStock(
        product.id,
        type,
        quantity,
        note.trim() || undefined,
      );
      setConfirmation(
        `Server confirmed stock: ${result.quantityBefore} → ${result.quantityAfter} ${product.unit}.`,
      );
      setAmount('1');
      setNote('');
      try {
        await refreshProduct();
      } catch (reason) {
        setError(
          `Stock was confirmed, but the latest inventory could not be refreshed: ${errorMessage(reason)}`,
        );
      }
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSavingStock(false);
    }
  }

  async function handleDelete() {
    if (!product) {
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await deleteProduct(product.id, product.version);
      router.replace('/');
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setDeleting(false);
    }
  }

  function confirmDelete() {
    Alert.alert(
      'Delete product?',
      'The product will be archived. Its stock history will be preserved.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void handleDelete() },
      ],
    );
  }

  if (loading && !product) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.muted}>Loading product…</Text>
      </SafeAreaView>
    );
  }

  if (!product) {
    return (
      <SafeAreaView style={styles.centered}>
        <Text style={styles.title}>Product unavailable</Text>
        <Text accessibilityRole="alert" style={styles.muted}>
          {error ?? 'This product is not available in the local cache.'}
        </Text>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/')}>
          <Text style={styles.link}>Return to inventory</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const isAdmin = member?.role === 'admin';
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.topBar}>
          <Link href="/" asChild>
            <Pressable accessibilityRole="button">
              <Text style={styles.link}>‹ Inventory</Text>
            </Pressable>
          </Link>
          <Pressable
            accessibilityRole="button"
            disabled={syncState.status === 'syncing'}
            onPress={() => void handleRefresh()}
          >
            <Text style={styles.link}>
              {syncState.status === 'syncing' ? 'Syncing…' : 'Refresh'}
            </Text>
          </Pressable>
        </View>
        <SyncStatusBanner />

        <Text style={styles.eyebrow}>PRODUCT DETAILS</Text>
        <Text style={styles.title}>{product.name}</Text>
        {product.sku ? <Text style={styles.muted}>SKU {product.sku}</Text> : null}
        <View style={styles.stockPanel}>
          <Text style={styles.stockNumber}>{product.quantity}</Text>
          <Text style={styles.stockUnit}>{product.unit} available</Text>
          <Text style={styles.availability}>
            {product.availability.replaceAll('_', ' ')}
          </Text>
        </View>

        <Detail label="Location" value={product.location ?? 'Not specified'} />
        <Detail label="Description" value={product.description ?? 'No description'} />
        <Detail
          label="Low-stock threshold"
          value={`${product.lowStockThreshold} ${product.unit}`}
        />
        <Detail label="Last updated" value={formatTime(product.updatedAt)} />

        {isAdmin ? (
          <View style={styles.managerPanel}>
            <Text style={styles.sectionTitle}>Stock management</Text>
            <Text style={styles.label}>Quantity</Text>
            <TextInput
              accessibilityLabel="Stock movement quantity"
              keyboardType="number-pad"
              onChangeText={setAmount}
              style={styles.input}
              value={amount}
            />
            <Text style={styles.label}>Note (optional)</Text>
            <TextInput
              accessibilityLabel="Stock movement note"
              onChangeText={setNote}
              placeholder="Reason for this update"
              style={styles.input}
              value={note}
            />
            <View style={styles.buttonRow}>
              <ActionButton
                disabled={
                  savingStock ||
                  deleting ||
                  !canWriteInventory(member?.role ?? null, syncState.connectivity)
                }
                label={savingStock ? 'Saving…' : 'Stock in'}
                onPress={() => void handleStockChange('in')}
              />
              <ActionButton
                disabled={
                  savingStock ||
                  deleting ||
                  !canWriteInventory(member?.role ?? null, syncState.connectivity)
                }
                label={savingStock ? 'Saving…' : 'Stock out'}
                onPress={() => void handleStockChange('out')}
                secondary
              />
            </View>
            <Link
              href={{ pathname: '/products/[id]/edit', params: { id: product.id } }}
              asChild
            >
              <Pressable
                accessibilityRole="button"
                disabled={
                  !canWriteInventory(member?.role ?? null, syncState.connectivity)
                }
                style={[
                  styles.outlineButton,
                  !canWriteInventory(
                    member?.role ?? null,
                    syncState.connectivity,
                  ) && styles.disabled,
                ]}
              >
                <Text style={styles.outlineText}>Edit product</Text>
              </Pressable>
            </Link>
            <Pressable
              accessibilityRole="button"
              disabled={
                deleting ||
                savingStock ||
                !canWriteInventory(member?.role ?? null, syncState.connectivity)
              }
              onPress={confirmDelete}
              style={styles.deleteButton}
            >
              <Text style={styles.deleteText}>
                {deleting ? 'Archiving…' : 'Delete product'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {confirmation ? (
          <Text accessibilityRole="status" style={styles.confirmation}>
            {confirmation}
          </Text>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}

        <Text style={styles.sectionTitle}>Stock history</Text>
        {history.length ? (
          history.map((entry) => <HistoryRow entry={entry} key={entry.id} />)
        ) : (
          <Text style={styles.muted}>No stock updates recorded yet.</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detail}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function HistoryRow({ entry }: { entry: StockHistoryEntry }) {
  const incoming = entry.type === 'in';
  return (
    <View style={styles.historyRow}>
      <View style={styles.historyCopy}>
        <Text style={styles.historyTitle}>
          {entry.type === 'adjustment'
            ? 'Stock adjusted'
            : incoming
              ? 'Stock added'
              : 'Stock removed'}
        </Text>
        <Text style={styles.muted}>
          {entry.actorName} · {formatTime(entry.effectiveAt)}
        </Text>
        {entry.note ? <Text style={styles.historyNote}>{entry.note}</Text> : null}
      </View>
      <Text style={[styles.delta, !incoming && styles.deltaOut]}>
        {incoming ? '+' : ''}
        {entry.quantityDelta}
      </Text>
    </View>
  );
}

function ActionButton({
  disabled,
  label,
  onPress,
  secondary = false,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionButton,
        secondary && styles.secondaryButton,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.actionText, secondary && styles.secondaryText]}>
        {label}
      </Text>
    </Pressable>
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
  white: '#ffffff',
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: 20, paddingBottom: 44 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  link: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  eyebrow: { color: colors.muted, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  title: { marginTop: 6, color: colors.ink, fontSize: 28, fontWeight: '700' },
  muted: { marginTop: 5, color: colors.muted, fontSize: 13, lineHeight: 19 },
  stockPanel: {
    alignItems: 'center',
    marginVertical: 22,
    padding: 22,
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  stockNumber: { color: colors.ink, fontSize: 44, fontWeight: '700' },
  stockUnit: { color: colors.muted, fontSize: 15 },
  availability: {
    marginTop: 10,
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  detail: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  detailLabel: { color: colors.muted, fontSize: 12 },
  detailValue: { marginTop: 4, color: colors.ink, fontSize: 15 },
  managerPanel: {
    marginTop: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.white,
  },
  sectionTitle: {
    marginTop: 26,
    marginBottom: 12,
    color: colors.ink,
    fontSize: 19,
    fontWeight: '700',
  },
  label: { marginTop: 12, marginBottom: 6, color: colors.ink, fontSize: 13 },
  input: {
    minHeight: 46,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  actionButton: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  actionText: { color: colors.white, fontWeight: '700' },
  secondaryButton: { backgroundColor: '#e8f1ed' },
  secondaryText: { color: colors.primary },
  outlineButton: {
    minHeight: 46,
    marginTop: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
  },
  outlineText: { color: colors.ink, fontWeight: '700' },
  deleteButton: { alignItems: 'center', padding: 12 },
  deleteText: { color: '#ad332e', fontWeight: '700' },
  confirmation: { marginTop: 14, color: colors.primary, lineHeight: 20 },
  error: { marginTop: 12, color: '#ad332e', lineHeight: 20 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyCopy: { flex: 1, paddingRight: 12 },
  historyTitle: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  historyNote: { marginTop: 4, color: colors.muted, fontSize: 13 },
  delta: { color: colors.primary, fontSize: 16, fontWeight: '700' },
  deltaOut: { color: '#ad332e' },
  disabled: { opacity: 0.5 },
});
