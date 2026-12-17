import { signIn, signOut, sync, useSyncStatus } from '@/cloud/sync';
import { useProblemMeals, useWaitingCount } from '@/storage/meals';
import { colors, globalStyles } from '@/styles/global';
import { useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
} from 'react-native';

export default function AccountScreen() {
  const status = useSyncStatus();
  const waiting = useWaitingCount();
  const problems = useProblemMeals();
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert(
        'Something went wrong',
        error instanceof Error ? error.message : 'Please try again.',
      );
    }
    setBusy(false);
  };

  const confirmSignOut = () => {
    const unsaved = waiting + problems.length;
    Alert.alert(
      'Sign out?',
      unsaved > 0
        ? `${unsaved} change(s) on this phone haven't reached the cloud and will be lost.`
        : 'Your meals stay in the cloud and are removed from this phone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => run(signOut) },
      ],
    );
  };

  const signedIn =
    status.state !== 'signedOut' && status.state !== 'unavailable';
  const headline = {
    unavailable: "Cloud sync isn't available in this version of the app.",
    signedOut: 'Not signed in. Meals are saved on this phone only.',
    syncing: 'Syncing…',
    synced: 'Your meals are synced.',
    failed: status.message,
  }[status.state];

  return (
    <ScrollView style={globalStyles.container}>
      <Text style={globalStyles.title}>Account</Text>
      <Text style={styles.headline}>{headline}</Text>

      {status.state === 'signedOut' && status.message && (
        <Text style={styles.detail}>{status.message}</Text>
      )}
      {signedIn && status.lastSyncedAt && (
        <Text style={styles.detail}>
          Last synced at{' '}
          {status.lastSyncedAt.toLocaleTimeString('en-US', {
            hour: 'numeric',
            minute: '2-digit',
          })}
        </Text>
      )}
      {waiting > 0 && status.state !== 'unavailable' && (
        <Text style={styles.detail}>
          {waiting} change(s) waiting to be uploaded
        </Text>
      )}
      {problems.length > 0 && (
        <Text style={styles.problem}>
          The cloud didn’t accept: {problems.join(', ')}. Check the name and
          numbers, then delete and add again.
        </Text>
      )}

      {status.state === 'signedOut' && (
        <Button label='Sign in' disabled={busy} onPress={() => run(signIn)} />
      )}
      {signedIn && (
        <>
          <Button
            label='Sync now'
            disabled={busy || status.state === 'syncing'}
            onPress={() => run(sync)}
          />
          <Button label='Sign out' disabled={busy} onPress={confirmSignOut} />
        </>
      )}
    </ScrollView>
  );
}

type ButtonProps = { label: string; disabled: boolean; onPress: () => void };

function Button({ label, disabled, onPress }: ButtonProps) {
  return (
    <TouchableOpacity
      style={[styles.button, disabled && styles.disabled]}
      disabled={disabled}
      onPress={onPress}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  headline: {
    color: colors.text,
    fontSize: 16,
    marginTop: 24,
  },
  detail: {
    color: colors.textSecondary,
    fontSize: 14,
    marginTop: 8,
  },
  problem: {
    color: colors.alert,
    fontSize: 14,
    marginTop: 8,
  },
  button: {
    backgroundColor: colors.primary,
    padding: 16,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 24,
  },
  disabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: 'bold',
  },
});
