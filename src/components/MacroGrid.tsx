import { Meal } from '@/storage/meals';
import { StyleSheet, View } from 'react-native';
import MacroCard from './MacroCard';

type MacroGridProps = {
  meals: Meal[];
};

export default function MacroGrid({ meals }: MacroGridProps) {
  const total = (key: 'calories' | 'protein' | 'carbs' | 'fat') =>
    // One decimal, because adding up decimals gives results like 12.299999.
    Math.round(meals.reduce((sum, m) => sum + (m[key] ?? 0), 0) * 10) / 10;

  return (
    <View style={styles.grid}>
      <MacroCard
        label='Calories'
        value={`${total('calories')}`}
        goal='2,000'
        color='#ff6b6b'
      />
      <MacroCard
        label='Protein'
        value={`${total('protein')}g`}
        goal='150g'
        color='#4ecdc4'
      />
      <MacroCard
        label='Carbs'
        value={`${total('carbs')}g`}
        goal='250g'
        color='#ffd93d'
      />
      <MacroCard
        label='Fat'
        value={`${total('fat')}g`}
        goal='65g'
        color='#6bcb77'
      />
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
});