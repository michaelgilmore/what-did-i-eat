import * as Notifications from 'expo-notifications';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

const REMINDERS = [
  { hour: 8, body: 'Good morning! Remember to log your breakfast.' },
  { hour: 12, body: "Don't forget to log your lunch!" },
  { hour: 18, body: 'Time to log your dinner!' },
];

export const requestPermissions = async (): Promise<boolean> => {
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
};

export const scheduleMealReminders = async () => {
  await Notifications.cancelAllScheduledNotificationsAsync();

  for (const { hour, body } of REMINDERS) {
    await Notifications.scheduleNotificationAsync({
      content: { title: 'What Did I Eat', body },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute: 0,
      },
    });
  }
};

export const cancelMealReminders = async () => {
  await Notifications.cancelAllScheduledNotificationsAsync();
};