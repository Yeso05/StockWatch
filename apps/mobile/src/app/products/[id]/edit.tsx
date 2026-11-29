import { Link, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProductForm } from '../../../components/ProductForm';
import {
  fetchCurrentMember,
  fetchProduct,
  updateProduct,
  type MemberProfile,
  type Product,
  type ProductDraft,
} from '../../../data/products';
import { supabase } from '../../../lib/supabase';

export default function EditProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const productId = Array.isArray(id) ? id[0] : id;
  const [member, setMember] = useState<MemberProfile | null>(null);
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (!productId) {
          throw new Error('A product ID is required.');
        }
        if (!supabase) {
          throw new Error('Supabase authentication is not configured.');
        }
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) {
          throw sessionError;
        }
        if (!data.session) {
          throw new Error('Sign in to manage inventory.');
        }
        const profile = await fetchCurrentMember();
        if (profile.role !== 'admin') {
          setMember(profile);
          return;
        }
        const result = await fetchProduct(productId);
        if (active) {
          setMember(profile);
          setProduct(result);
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
  }, [productId]);

  async function handleSubmit(draft: ProductDraft) {
    if (!productId || !product) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await updateProduct(productId, { ...draft, version: product.version });
      router.replace({ pathname: '/products/[id]', params: { id: productId } });
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.message}>Loading product…</Text>
      </SafeAreaView>
    );
  }
  if (member?.role !== 'admin' || !product) {
    return (
      <SafeAreaView style={styles.centered}>
        <Text style={styles.title}>Unable to edit product</Text>
        <Text accessibilityRole="alert" style={styles.message}>
          {error ?? 'Only a stock manager can edit products.'}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            productId
              ? router.replace({ pathname: '/products/[id]', params: { id: productId } })
              : router.replace('/')
          }
        >
          <Text style={styles.back}>Return to product</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.topBar}>
        <Link href={{ pathname: '/products/[id]', params: { id: productId } }} asChild>
          <Pressable accessibilityRole="button">
            <Text style={styles.back}>‹ Product details</Text>
          </Pressable>
        </Link>
      </View>
      <ProductForm
        error={error}
        onSubmit={(draft) => void handleSubmit(draft)}
        product={product}
        submitting={submitting}
      />
    </SafeAreaView>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

const colors = { primary: '#176b53', ink: '#18332c', muted: '#64756f', background: '#f5f8f6' };
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  topBar: { paddingHorizontal: 22, paddingTop: 10 },
  back: { color: colors.primary, fontSize: 15, fontWeight: '700' },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
    backgroundColor: colors.background,
  },
  message: { color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  title: { color: colors.ink, fontSize: 22, fontWeight: '700', textAlign: 'center' },
});
