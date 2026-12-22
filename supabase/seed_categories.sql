-- ============================================================================
-- RR Maligai Store - Default Supermarket Categories Seed (Supabase Postgres)
-- Safe to run multiple times (ON CONFLICT DO NOTHING).
-- Does NOT insert any fake sales or invoice data.
-- ============================================================================

insert into public.categories (name, description) values
  ('Grocery', 'Daily essentials, spices, sugar, salt and cooking items'),
  ('Rice and Grains', 'Rice bags, loose rice, wheat, dal and pulses'),
  ('Vegetables', 'Fresh daily vegetables sold loose or packed'),
  ('Fruits', 'Fresh fruits sold by weight or piece'),
  ('Nuts and Dry Fruits', 'Almonds, cashews, raisins, dates and dry fruits'),
  ('Oil and Ghee', 'Cooking oils, gingelly oil, coconut oil and ghee'),
  ('Dairy', 'Milk, curd, butter, paneer and dairy products'),
  ('Snacks', 'Biscuits, chips, mixtures and namkeen'),
  ('Beverages', 'Tea, coffee, soft drinks, juices and health drinks'),
  ('Household', 'Detergents, soaps, cleaners and kitchen supplies'),
  ('Personal Care', 'Shampoos, toothpaste, bath soaps and grooming'),
  ('Other', 'Miscellaneous store items')
on conflict (name) do nothing;
