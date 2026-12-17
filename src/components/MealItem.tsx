import { sync } from '@/cloud/sync';
import { deleteMeal, type Meal } from '@/storage/meals';
import { colors } from '@/styles/global';
import { Alert, StyleSheet, Text, TouchableOpacity } from 'react-native';

type MealItemProps = {
  meal: Meal;
};

/** For example "~140 cal • 12g P". Leaves out numbers that aren't known. */
function describeNutrition({ calories, protein, carbs, fat, estimated }: Meal) {
  const parts = [
    calories !== undefined && `${calories} cal`,
    protein !== undefined && `${protein}g P`,
    carbs !== undefined && `${carbs}g C`,
    fat !== undefined && `${fat}g F`,
  ].filter(Boolean);
  if (parts.length === 0) return 'No nutrition numbers';
  return (estimated ? '~' : '') + parts.join(' • ');
}

export default function MealItem({ meal }: MealItemProps) {
  const name = [meal.quantity, meal.unit, meal.name].filter(Boolean).join(' ');

  const handleLongPress = () => {
    Alert.alert('Delete Meal', `Are you sure you want to delete "${name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteMeal(meal.id);
          void sync();
        },
      },
    ]);
  };

  return (
    <TouchableOpacity style={styles.container} onLongPress={handleLongPress}>
      <Text style={styles.name}>{name}</Text>
      <Text style={styles.macros}>
        {meal.date} • {meal.type}
      </Text>
      <Text style={styles.macros}>{describeNutrition(meal)}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 16,
    marginBottom: 10,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  macros: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 4,
  },
});