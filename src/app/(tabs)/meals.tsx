import MealItem from '@/components/MealItem';
import { useMeals } from '@/storage/meals';
import { globalStyles } from '@/styles/global';
import { ScrollView, Text, View } from 'react-native';

export default function MealsScreen() {
  const meals = useMeals();

  return (
    <ScrollView style={globalStyles.container}>
      <Text style={globalStyles.title}>All Meals</Text>
      <View style={{ marginTop: 30 }}>
        {meals.length === 0 ? (
          <Text style={globalStyles.empty}>No meals logged yet.</Text>
        ) : (
          meals.map((meal) => <MealItem key={meal.id} meal={meal} />)
        )}
      </View>
    </ScrollView>
  );
}