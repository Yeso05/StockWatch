import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useInventorySync } from '../data/InventorySyncProvider';
import { getSyncStatusLabel } from '../data/sync-controller';

export function SyncStatusBanner() {
  const { state, refresh } = useInventorySync();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.container,
        state.status === 'failed' && styles.failed,
        state.status === 'offline' && styles.offline,
      ]}
    >
      <View style={styles.copy}>
        <Text style={styles.title}>
          {getSyncStatusLabel(
            state.status,
            state.connectivity,
            state.lastSyncedAt !== null,
          )}
        </Text>
        <Text style={styles.timestamp}>
          {state.lastSyncedAt
            ? `Last successful sync ${formatTime(state.lastSyncedAt)}`
            : 'No successful sync on this device yet'}
        </Text>
        {state.error && state.status === 'failed' ? (
          <Text style={styles.error}>{state.error}</Text>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Synchronize inventory"
        disabled={
          state.status === 'syncing' || state.connectivity === 'offline'
        }
        onPress={() => void refresh()}
        style={[
          styles.refreshButton,
          (state.status === 'syncing' || state.connectivity === 'offline') &&
            styles.disabled,
        ]}
      >
        <Text style={styles.refreshText}>
          {state.status === 'syncing' ? '…' : 'Sync'}
        </Text>
      </Pressable>
    </View>
  );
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
  white: '#ffffff',
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.white,
  },
  offline: { borderColor: '#e3d4ae', backgroundColor: '#fffaf0' },
  failed: { borderColor: '#edc9c6', backgroundColor: '#fff5f4' },
  copy: { flex: 1 },
  title: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  timestamp: { marginTop: 3, color: colors.muted, fontSize: 11 },
  error: { marginTop: 4, color: '#ad332e', fontSize: 11, lineHeight: 15 },
  refreshButton: {
    minWidth: 48,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
    backgroundColor: '#e8f1ed',
  },
  refreshText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  disabled: { opacity: 0.45 },
});
