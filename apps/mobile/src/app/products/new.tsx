import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ProductForm } from '../../components/ProductForm';
import { createProduct, fetchCurrentMember, type MemberProfile } from '../../data/products';
import { supabase } from '../../lib/supabase';

export default function NewProductScreen() {
  const [member, setMember] = useState<MemberProfile | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    async function checkAccess() {
      try {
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
        if (active) {
          setMember(profile);
        }
      } catch (reason) {
        if (active) {
          setError(errorMessage(reason));
        }
      } finally {
        if (active) {
          setCheckingAccess(false);
        }
      }
    }
    void checkAccess();
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(draft: Parameters<typeof createProduct>[0]) {
    setSubmitting(true);
    setError(null);
    try {
      const product = await createProduct(draft);
      router.replace({ pathname: '/products/[id]', params: { id: product.id } });
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  }

  if (checkingAccess) {
    return <LoadingState />;
  }
  if (member?.role !== 'admin') {
    return <AccessDenied message={error ?? 'Only a stock manager can add products.'} />;
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.topBar}>
        <Link href="/" asChild>
          <Pressable accessibilityRole="button">
            <Text style={styles.back}>‹ Inventory</Text>
          </Pressable>
        </Link>
      </View>
      <ProductForm
        error={error}
        onSubmit={(draft) => void handleSubmit(draft)}
        submitting={submitting}
      />
    </SafeAreaView>
  );
}

function LoadingState() {
  return (
    <SafeAreaView style={styles.centered}>
      <ActivityIndicator color={colors.primary} />
      <Text style={styles.message}>Checking inventory access…</Text>
    </SafeAreaView>
  );
}

function AccessDenied({ message }: { message: string }) {
  return (
    <SafeAreaView style={styles.centered}>
      <Text style={styles.title}>Inventory is read-only</Text>
      <Text accessibilityRole="alert" style={styles.message}>
        {message}
      </Text>
      <Pressable accessibilityRole="button" onPress={() => router.replace('/')}>
        <Text style={styles.back}>Return to inventory</Text>
      </Pressable>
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
