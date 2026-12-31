import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:rainwater_calculator/app.dart';
import 'package:rainwater_calculator/providers/visitor_provider.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  testWidgets('Visora app shell renders navigation and seeded visitors', (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    await tester.pumpWidget(VisoraApp(provider: provider));
    await tester.pumpAndSettle();

    expect(find.text('Visora'), findsOneWidget);
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Register'), findsOneWidget);
    expect(find.text('Log'), findsOneWidget);
    expect(find.text('Directory'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Aarav Sharma'), 200);
    expect(find.text('Aarav Sharma'), findsOneWidget);
  });

  testWidgets('Can register a new visitor and see them in the log', (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    await tester.pumpWidget(VisoraApp(provider: provider));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Register'));
    await tester.pumpAndSettle();

    await tester.enterText(find.widgetWithText(TextFormField, 'Visitor Name'), 'Meera Krishnan');
    await tester.enterText(find.widgetWithText(TextFormField, 'Phone Number'), '9876501234');
    await tester.enterText(find.widgetWithText(TextFormField, 'Flat / Villa No.'), 'B-401');

    await tester.ensureVisible(find.text('Generate Gate Pass'));
    await tester.tap(find.text('Generate Gate Pass'));
    await tester.pumpAndSettle();

    expect(find.text('Visitor Log'), findsOneWidget);
    expect(find.text('Meera Krishnan'), findsOneWidget);
  });
}
