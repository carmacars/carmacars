-- REQ-678 (Dec 5): four more figures a car page can show with a cited source: the generation (Wikidata, loaded by the
-- seo-data workflow), 0 to 60 mph, oil grade and oil capacity (loaded from a cited CSV, source oem or open_dataset).
-- The check is 2001's list plus these four; no value is ever estimated.
alter table vehicle_specs drop constraint if exists vehicle_specs_field_check;
alter table vehicle_specs add constraint vehicle_specs_field_check check (field in (
  'tire_size', 'rim_size', 'fuel_city_l100', 'fuel_highway_l100', 'fuel_combined_l100', 'fuel_type', 'tank_l', 'kwh100_combined', 'range_km', 'features', 'paint_colour',
  'hp', 'torque_nm', 'zero_100_s', 'top_speed_kmh', 'drivetrain', 'transmission', 'curb_kg', 'towing_kg', 'seats', 'cargo_l', 'length_mm', 'width_mm', 'height_mm',
  'wheelbase_mm', 'safety_overall', 'safety_frontal', 'safety_side', 'safety_rollover', 'recalls', 'engine',
  'msrp_usd', 'msrp_cad', 'production_start', 'production_end', 'assembly_plant', 'markets', 'production_total', 'na_sales', 'common_problem', 'recall_item',
  'tc_recalls', 'sunroof', 'headlights', 'carplay', 'android_auto', 'passengers', 'suitcases', 'battery_kwh', 'charge_dc_kw', 'charge_ac_kw', 'charge_connector',
  'body_style', 'doors', 'ground_clearance_mm', 'turning_circle_m', 'warranty',
  -- 5973
  'generation', 'zero_60_mph', 'oil_grade', 'oil_capacity_l'));
