import HomeHeader from '@/components/HomeHeader';
import MacroGrid from '@/components/MacroGrid';
import RecentMeals from '@/components/RecentMeals';
import ReminderToggle from '@/components/ReminderToggle';
import { useMeals } from '@/storage/meals';
import { globalStyles } from '@/styles/global';
import { localDate } from '@/utils/dates';
import { useNow } from '@/utils/useNow';
import { ScrollView, Text } from 'react-native';

export default function HomeScreen() {
  const meals = useMeals();
  const now = useNow();
  const today = localDate(now);

  return (
    <ScrollView style={globalStyles.container}>
      <Text style={globalStyles.title}>What Did I Eat?</Text>
      <HomeHeader date={now} />
      <MacroGrid meals={meals.filter((meal) => meal.date === today)} />
      <RecentMeals meals={meals} />
      <ReminderToggle />
    </ScrollView>
  );
}