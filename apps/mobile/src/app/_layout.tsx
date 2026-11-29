import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppState, Platform } from 'react-native';
import { useEffect } from 'react';

import { initializeInventoryCache } from '../data/products';
import { InventorySyncProvider } from '../data/InventorySyncProvider';
import { supabase } from '../lib/supabase';

export default function RootLayout() {
  useEffect(() => {
    const client = supabase;
    if (Platform.OS === 'web' || !client) {
      return;
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        client.auth.startAutoRefresh();
      } else {
        client.auth.stopAutoRefresh();
      }
    });

    if (AppState.currentState === 'active') {
      client.auth.startAutoRefresh();
    }

    return () => {
      subscription.remove();
      client.auth.stopAutoRefresh();
    };
  }, []);

  return (
    <SafeAreaProvider>
      <SQLiteProvider
        databaseName="stockwatch.db"
        onInit={initializeInventoryCache}
      >
        <InventorySyncProvider>
          <Stack screenOptions={{ headerShown: false }} />
        </InventorySyncProvider>
      </SQLiteProvider>
    </SafeAreaProvider>
  );
}
