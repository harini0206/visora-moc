# Implementation Plan — RainWater Calculator (`visora-moc`)

## 1. Existing Architecture Summary
- **Frontend:** Flutter (Dart SDK `^3.14.3`), Material 3 (`material_ui: ^1.14.0`) with light/dark themes in `Source-Code/lib/theme/app_theme.dart` and 4-tab `NavigationBar` shell in `Source-Code/lib/app.dart`.
- **Backend:** None (offline-first client-side application).
- **Database / Local Persistence:** `shared_preferences: ^2.5.3` is declared in `Source-Code/pubspec.yaml` (currently unused; `lib/models/`, `lib/services/`, `lib/providers/` contain only `.gitkeep`).
- **Current Build/Test Status:** `flutter analyze` (0 issues) and `flutter test` (1/1 passing: `App shell renders navigation`).

## 2. Preservation Rules (Non-Negotiable)
- Keep existing `Source-Code/lib/` folder layout (`core/`, `models/`, `providers/`, `routes/`, `screens/`, `services/`, `theme/`, `utils/`, `widgets/`).
- Preserve `RainWaterApp` navigation shell (`Home`, `Calculate`, `History`, `Guide`), `AppTheme` light/dark palettes, and `DashboardScreen` `"Start calculation"` callback.
- Do not add external backend dependencies; keep everything offline-first using `shared_preferences`.

## 3. Safe Phased Implementation Plan

### Phase 1 — Core Domain Models & Calculation Engine
- **Files to add:**
  - `lib/models/calculation_entry.dart` — Immutable model for roof area, annual/monthly rainfall, runoff coefficient (roof material), tank size recommendation, estimated annual yield (liters), and timestamp, with JSON serialization (`toJson` / `fromJson`).
  - `lib/core/rainwater_formula.dart` — Pure Dart calculation helpers (`Area × Rainfall × RunoffCoefficient`), tank sizing suggestion, and household usage coverage estimate.
- **Verification:** Unit tests for formula accuracy, edge cases (zero/negative inputs), and JSON round-trip serialization.

### Phase 2 — Local Persistence & State Provider
- **Files to add:**
  - `lib/services/history_storage_service.dart` — Wrapper around `SharedPreferences` to load, save, delete, and clear `CalculationEntry` list safely (with graceful fallback on corrupt JSON).
  - `lib/providers/rainwater_provider.dart` — `ChangeNotifier` managing saved history, latest summary stats for `DashboardScreen`, and theme mode preference.
- **Verification:** Unit tests with `SharedPreferences.setMockInitialValues({})`.

### Phase 3 — Interactive Calculator Screen
- **Files to update:**
  - `lib/screens/calculator_screen.dart` — Form with roof area (sq ft / m²), rainfall input (mm), roof type selector (concrete, metal sheet, tile, asphalt), real-time yield & recommended tank capacity card, and `"Save to History"` action.
- **Verification:** Widget tests for input validation, calculation output, and saving an entry.

### Phase 4 — History & Dashboard Integration
- **Files to update:**
  - `lib/screens/history_screen.dart` — List of saved calculations sorted newest-first, swipe/button to delete individual entries, clear-all confirmation, and empty-state view.
  - `lib/screens/dashboard_screen.dart` — Keep existing hero card and `"Start calculation"` button; add summary cards below it showing total saved calculations and latest estimated annual harvest.
- **Verification:** Widget tests for saving from Calculator -> viewing in History -> deleting entry.

### Phase 5 — Harvesting Guide Screen & Theme Toggle
- **Files to update:**
  - `lib/screens/guide_screen.dart` — Structured offline guide covering catchment sizing, first-flush diverters, filtration, storage maintenance, and runoff coefficients.
  - `lib/app.dart` — Wire `RainwaterProvider` cleanly (no breaking changes to `RainWaterApp` constructor) and optional theme mode toggle.
- **Verification:** `flutter analyze` (0 issues) and `flutter test` (all unit + widget tests passing).

### Phase 6 — Documentation & Release Verification
- Update `README.md` with accurate app details and screenshots.
- Run `flutter analyze`, `flutter test`, and `flutter build apk --release` to verify release readiness.
