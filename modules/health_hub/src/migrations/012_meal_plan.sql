-- The week's meal plan, rotated every Monday. Kept on the profile so all devices show the same
-- week and the shopping list changes with it; the training plan stays untouched.
ALTER TABLE profiles ADD COLUMN nutrition_meal_plan TEXT;
