import { sync } from '@/cloud/sync';
import { addMeal, guessMealType, MEAL_TYPES, type MealType } from '@/storage/meals';
import { colors, globalStyles } from '@/styles/global';
import { useNow } from '@/utils/useNow';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

/** Blank is undefined (unknown). Anything that isn't a sensible number is null. */
function parseAmount(text: string, max: number): number | null | undefined {
  if (!text.trim()) return undefined;
  const value = Number(text);
  return value >= 0 && value <= max ? value : null;
}

export default function AddMealScreen() {
  const now = useNow();
  // Until the user picks a type, it follows the time of day.
  const [picked, setPicked] = useState<MealType>();
  const type = picked ?? guessMealType(now);
  const [name, setName] = useState('');
  const [calories, setCalories] = useState('');
  const [protein, setProtein] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fat, setFat] = useState('');

  const handleAddMeal = async () => {
    if (!name.trim() || !calories.trim()) {
      Alert.alert('Error', 'Please enter a meal name and calories.');
      return;
    }

    // The same limits as the backend.
    const kcal = parseAmount(calories, 20_000);
    const p = parseAmount(protein, 5_000);
    const c = parseAmount(carbs, 5_000);
    const f = parseAmount(fat, 5_000);
    if (kcal === null || p === null || c === null || f === null) {
      Alert.alert('Error', 'Please check the numbers.');
      return;
    }

    await addMeal({
      name: name.trim(),
      type,
      calories: kcal,
      protein: p,
      carbs: c,
      fat: f,
    });
    void sync();

    setPicked(undefined);
    setName('');
    setCalories('');
    setProtein('');
    setCarbs('');
    setFat('');

    Alert.alert('Success', 'Meal added successfully!');

    router.push('/');
  };

  return (
    <View style={globalStyles.container}>
      <Text style={globalStyles.title}>Add Meal</Text>

      <TextInput
        style={styles.input}
        placeholder='Meal name'
        maxLength={200}
        placeholderTextColor={colors.textSecondary}
        value={name}
        onChangeText={setName}
      />

      <View style={styles.row}>
        {MEAL_TYPES.map((option) => (
          <TouchableOpacity
            key={option}
            style={[styles.type, option === type && styles.typeSelected]}
            accessibilityRole='radio'
            accessibilityState={{ checked: option === type }}
            onPress={() => setPicked(option)}
          >
            <Text
              style={[
                styles.typeText,
                option === type && styles.typeTextSelected,
              ]}
            >
              {option}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <TextInput
        style={styles.input}
        placeholder='Calories'
        placeholderTextColor={colors.textSecondary}
        keyboardType='numeric'
        value={calories}
        onChangeText={setCalories}
      />

      <View style={styles.row}>
        <TextInput
          style={[styles.input, styles.rowInput]}
          placeholder='Protein (g)'
          placeholderTextColor={colors.textSecondary}
          keyboardType='numeric'
          value={protein}
          onChangeText={setProtein}
        />
        <TextInput
          style={[styles.input, styles.rowInput]}
          placeholder='Carbs (g)'
          placeholderTextColor={colors.textSecondary}
          keyboardType='numeric'
          value={carbs}
          onChangeText={setCarbs}
        />
        <TextInput
          style={[styles.input, styles.rowInput]}
          placeholder='Fat (g)'
          placeholderTextColor={colors.textSecondary}
          keyboardType='numeric'
          value={fat}
          onChangeText={setFat}
        />
      </View>

      <TouchableOpacity style={styles.button} onPress={handleAddMeal}>
        <Text style={styles.buttonText}>Add Meal</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    backgroundColor: colors.surface,
    color: colors.text,
    padding: 16,
    borderRadius: 10,
    fontSize: 16,
    marginTop: 16,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  rowInput: {
    flex: 1,
  },
  type: {
    flex: 1,
    backgroundColor: colors.surface,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 16,
  },
  typeSelected: {
    backgroundColor: colors.primary,
  },
  typeText: {
    color: colors.textSecondary,
    fontSize: 13,
    textTransform: 'capitalize',
  },
  typeTextSelected: {
    color: colors.background,
    fontWeight: 'bold',
  },
  button: {
    backgroundColor: colors.primary,
    padding: 16,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 24,
  },
  buttonText: {
    color: colors.background,
    fontSize: 16,
    fontWeight: 'bold',
  },
});