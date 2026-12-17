import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * The current time, refreshed when the screen or the app comes to the front.
 * Tabs stay mounted, so a plain `new Date()` could still show yesterday.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useFocusEffect(useCallback(() => setNow(new Date()), []));
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(new Date());
    });
    return () => subscription.remove();
  }, []);

  return now;
}
