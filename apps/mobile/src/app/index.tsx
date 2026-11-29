import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import { Link, router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ReactNode } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  clearInventoryCache,
  getCachedInventory,
  type Availability,
  type Product,
} from '../data/products';
import { useInventorySync } from '../data/InventorySyncProvider';
import { SyncStatusBanner } from '../components/SyncStatusBanner';
import { supabase, supabaseConfigured } from '../lib/supabase';

const apiUrl = process.env.EXPO_PUBLIC_API_URL;
const filters: { label: string; value: Availability | 'all' }[] = [
  { label: 'All', value: 'all' },
  { label: 'In stock', value: 'in_stock' },
  { label: 'Low', value: 'low_stock' },
  { label: 'Out', value: 'out_of_stock' },
];

export default function HomeScreen() {
  const database = useSQLiteContext();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [cacheOwnerId, setCacheOwnerId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedFilter, setSelectedFilter] =
    useState<Availability | 'all'>('all');
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { state: syncState, refresh: requestSync } = useInventorySync();
  const sessionUserId = session?.user.id;

  const missingConfiguration = (() => {
    if (!supabaseConfigured) {
      return 'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in apps/mobile/.env.';
    }
    if (!apiUrl) {
      return 'Set EXPO_PUBLIC_API_URL in apps/mobile/.env.';
    }
    return null;
  })();

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        setSession(nextSession);
      }
    });

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) {
          return;
        }
        if (error) {
          setAuthError(error.message);
        }
        setSession(data.session);
        setAuthReady(true);
      })
      .catch((error: unknown) => {
        if (active) {
          setAuthError(errorMessage(error));
          setAuthReady(true);
        }
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const refreshInventory = useCallback(
    async () => {
      if (!sessionUserId) {
        return;
      }

      setInventoryError(null);
      try {
        await requestSync();
        const cached = await getCachedInventory(database, sessionUserId);
        setItems(cached.items);
        setCacheOwnerId(sessionUserId);
      } catch (error) {
        setInventoryError(errorMessage(error));
      }
    },
    [database, requestSync, sessionUserId],
  );

  useEffect(() => {
    if (!authReady) {
      return;
    }
    if (!sessionUserId) {
      void clearInventoryCache(database).catch((error: unknown) => {
        setInventoryError(errorMessage(error));
      });
      return;
    }

    const userId = sessionUserId;
    let active = true;
    async function loadInventory() {
      try {
        const cached = await getCachedInventory(database, userId);
        if (active) {
          setItems(cached.items);
          setCacheOwnerId(userId);
        }
      } catch (error) {
        if (active) {
          setInventoryError(errorMessage(error));
        }
      }
    }
    void loadInventory();

    return () => {
      active = false;
    };
  }, [authReady, database, sessionUserId]);

  useFocusEffect(
    useCallback(() => {
      if (!authReady || !sessionUserId) {
        return;
      }
      void refreshInventory();
      return undefined;
    }, [authReady, refreshInventory, sessionUserId]),
  );

  async function handleSignIn() {
    if (!supabase) {
      return;
    }

    setSigningIn(true);
    setAuthError(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setAuthError(error.message);
      }
    } catch (error) {
      setAuthError(errorMessage(error));
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    if (!supabase) {
      return;
    }

    setSigningOut(true);
    setAuthError(null);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) {
        throw error;
      }
      await clearInventoryCache(database);
      setItems([]);
      setCacheOwnerId(null);
    } catch (error) {
      setAuthError(errorMessage(error));
    } finally {
      setSigningOut(false);
    }
  }

  if (!authReady) {
    return (
      <CenteredState>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.muted}>Restoring your secure session…</Text>
      </CenteredState>
    );
  }

  if (!session) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.loginPage}
        >
          <View style={styles.brandMark}>
            <Text style={styles.brandMarkText}>S</Text>
          </View>
          <Text style={styles.title}>StockWatch</Text>
          <Text style={styles.subtitle}>Inventory clarity for your team.</Text>
          <View style={styles.form}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              accessibilityLabel="Email"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="you@company.com"
              placeholderTextColor={colors.subtle}
              style={styles.input}
              value={email}
            />
            <Text style={styles.label}>Password</Text>
            <TextInput
              accessibilityLabel="Password"
              autoCapitalize="none"
              autoComplete="current-password"
              onChangeText={setPassword}
              onSubmitEditing={() => void handleSignIn()}
              placeholder="Enter your password"
              placeholderTextColor={colors.subtle}
              secureTextEntry
              style={styles.input}
              value={password}
            />
            {missingConfiguration ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {missingConfiguration}
              </Text>
            ) : null}
            {authError ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {authError}
              </Text>
            ) : null}
            <PrimaryButton
              disabled={
                !supabase ||
                Boolean(missingConfiguration) ||
                signingIn ||
                !email.trim() ||
                !password
              }
              label={signingIn ? 'Signing in…' : 'Sign in'}
              onPress={() => void handleSignIn()}
            />
            <Text style={styles.helper}>
              Accounts are created and assigned to an organization by an admin.
            </Text>
          </View>
          <StatusBar style="dark" />
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  const syncedResult =
    syncState.result?.member.id === session.user.id
      ? syncState.result
      : null;
  const currentUserItems =
    syncedResult?.items ??
    (cacheOwnerId === session.user.id ? items : []);
  const currentMember = syncedResult?.member;
  const visibleItems = currentUserItems.filter((product) => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    const matchesSearch =
      !normalizedSearch ||
      product.name.toLocaleLowerCase().includes(normalizedSearch) ||
      product.sku?.toLocaleLowerCase().includes(normalizedSearch);
    return (
      matchesSearch &&
      (selectedFilter === 'all' || product.availability === selectedFilter)
    );
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>STOCKWATCH</Text>
            <Text style={styles.title}>Inventory</Text>
            <Text style={styles.muted}>
              {currentMember?.role === 'admin'
                ? 'Stock manager'
                : 'Read-only member'}
            </Text>
          </View>
          <View style={styles.headerActions}>
            {currentMember?.role === 'admin' ? (
              <Link href="/products/new" asChild>
                <Pressable accessibilityRole="button" style={styles.addButton}>
                  <Text style={styles.addButtonText}>Add product</Text>
                </Pressable>
              </Link>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={signingOut}
              onPress={() => void handleSignOut()}
              style={styles.signOutButton}
            >
              <Text style={styles.signOutText}>
                {signingOut ? '…' : 'Sign out'}
              </Text>
            </Pressable>
          </View>
        </View>

        <SyncStatusBanner />

        {missingConfiguration || inventoryError ? (
          <Text accessibilityRole="alert" style={styles.notice}>
            {missingConfiguration ?? inventoryError}
          </Text>
        ) : null}
        <TextInput
          accessibilityLabel="Search inventory"
          onChangeText={setSearch}
          placeholder="Search products or SKU"
          placeholderTextColor={colors.subtle}
          style={styles.searchInput}
          value={search}
        />
        <View style={styles.filters}>
          {filters.map((filter) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: selectedFilter === filter.value }}
              key={filter.value}
              onPress={() => setSelectedFilter(filter.value)}
              style={[
                styles.filter,
                selectedFilter === filter.value && styles.filterSelected,
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  selectedFilter === filter.value && styles.filterTextSelected,
                ]}
              >
                {filter.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.resultCount}>
          {visibleItems.length} {visibleItems.length === 1 ? 'product' : 'products'}
          {currentUserItems.length > visibleItems.length
            ? ` · ${currentUserItems.length} cached`
            : ''}
        </Text>
        <Link href="/history" asChild>
          <Pressable accessibilityRole="button" style={styles.historyLink}>
            <Text style={styles.historyLinkText}>View stock history</Text>
          </Pressable>
        </Link>
        <FlatList
          contentContainerStyle={
            visibleItems.length === 0 ? styles.emptyList : styles.list
          }
          data={visibleItems}
          keyExtractor={(item) => item.id}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {currentUserItems.length === 0
                ? 'No inventory is available yet. Ask an admin to add products.'
                : 'No products match this search or filter.'}
            </Text>
          }
          renderItem={({ item }) => (
            <ProductCard
              product={item}
              onPress={() =>
                router.push({
                  pathname: '/products/[id]',
                  params: { id: item.id },
                })
              }
            />
          )}
          showsVerticalScrollIndicator={false}
        />
        <StatusBar style="dark" />
      </View>
    </SafeAreaView>
  );
}

function ProductCard({
  product,
  onPress,
}: {
  product: Product;
  onPress: () => void;
}) {
  const availability = availabilityStyles[product.availability];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={styles.card}
    >
      <View style={styles.cardMain}>
        <View style={styles.cardTitleRow}>
          <Text numberOfLines={1} style={styles.productName}>
            {product.name}
          </Text>
          <View style={[styles.badge, availability.badge]}>
            <Text style={[styles.badgeText, availability.text]}>
              {availability.label}
            </Text>
          </View>
        </View>
        {product.sku ? <Text style={styles.productSku}>SKU {product.sku}</Text> : null}
        {product.location ? (
          <Text style={styles.productLocation}>{product.location}</Text>
        ) : null}
      </View>
      <View style={styles.quantity}>
        <Text style={styles.quantityValue}>{product.quantity}</Text>
        <Text style={styles.quantityUnit}>{product.unit}</Text>
      </View>
    </Pressable>
  );
}

function CenteredState({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.centered}>{children}</View>
    </SafeAreaView>
  );
}

function PrimaryButton({
  disabled,
  label,
  onPress,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.primaryButton, disabled && styles.buttonDisabled]}
    >
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

const colors = {
  primary: '#176b53',
  ink: '#18332c',
  muted: '#64756f',
  subtle: '#96a39d',
  border: '#e4eae6',
  background: '#f5f8f6',
  white: '#ffffff',
};

const availabilityStyles: Record<
  Availability,
  { label: string; badge: object; text: object }
> = {
  in_stock: {
    label: 'In stock',
    badge: { backgroundColor: '#e3f4ed' },
    text: { color: '#176b53' },
  },
  low_stock: {
    label: 'Low stock',
    badge: { backgroundColor: '#fff2d8' },
    text: { color: '#9a6500' },
  },
  out_of_stock: {
    label: 'Out of stock',
    badge: { backgroundColor: '#fde8e6' },
    text: { color: '#b63e35' },
  },
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loginPage: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingBottom: 24,
  },
  brandMark: {
    width: 52,
    height: 52,
    marginBottom: 20,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  brandMarkText: {
    color: colors.white,
    fontSize: 26,
    fontWeight: '800',
  },
  title: {
    color: colors.ink,
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: 6,
    color: colors.muted,
    fontSize: 16,
  },
  form: {
    marginTop: 36,
    gap: 12,
  },
  label: {
    marginTop: 4,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  input: {
    minHeight: 52,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.white,
    color: colors.ink,
    fontSize: 16,
  },
  primaryButton: {
    minHeight: 52,
    marginTop: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  primaryButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  error: {
    color: '#ad332e',
    lineHeight: 20,
  },
  helper: {
    marginTop: 6,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  page: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  eyebrow: {
    marginBottom: 4,
    color: colors.primary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  signOutButton: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.white,
  },
  signOutText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  headerActions: {
    alignItems: 'flex-end',
    gap: 8,
  },
  addButton: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  addButtonText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  historyLink: {
    alignSelf: 'flex-start',
    paddingBottom: 8,
  },
  historyLinkText: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  notice: {
    marginBottom: 12,
    padding: 12,
    overflow: 'hidden',
    borderRadius: 10,
    backgroundColor: '#fff1ed',
    color: '#9e382f',
    fontSize: 13,
    lineHeight: 19,
  },
  searchInput: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.white,
    color: colors.ink,
    fontSize: 15,
  },
  filters: {
    marginTop: 14,
    flexDirection: 'row',
    gap: 8,
  },
  filter: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.white,
  },
  filterSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  filterText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  filterTextSelected: {
    color: colors.white,
  },
  resultCount: {
    marginTop: 18,
    marginBottom: 8,
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  list: {
    paddingBottom: 20,
    gap: 10,
  },
  emptyList: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingBottom: 40,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  card: {
    minHeight: 92,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.white,
  },
  cardMain: {
    flex: 1,
    paddingRight: 10,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  productName: {
    flexShrink: 1,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  productSku: {
    marginTop: 6,
    color: colors.muted,
    fontSize: 12,
  },
  productLocation: {
    marginTop: 3,
    color: colors.subtle,
    fontSize: 12,
  },
  quantity: {
    minWidth: 52,
    alignItems: 'flex-end',
  },
  quantityValue: {
    color: colors.ink,
    fontSize: 22,
    fontWeight: '700',
  },
  quantityUnit: {
    marginTop: 1,
    color: colors.muted,
    fontSize: 11,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 28,
  },
  muted: {
    color: colors.muted,
    fontSize: 14,
  },
});
