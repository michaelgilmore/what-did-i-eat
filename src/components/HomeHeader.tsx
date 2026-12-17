import { colors, globalStyles } from '@/styles/global';
import { StyleSheet, Text, View } from 'react-native';

type HomeHeaderProps = {
  date: Date;
};

export default function HomeHeader({ date }: HomeHeaderProps) {
  const currentDate = date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  return (
    <View style={globalStyles.header}>
      <Text style={styles.date}>{currentDate}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  date: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: 4,
    marginBottom: 30,
  },
});