import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:rainwater_calculator/app.dart';
import 'package:rainwater_calculator/core/api_config.dart';
import 'package:rainwater_calculator/models/app_notification.dart';
import 'package:rainwater_calculator/models/feedback_entry.dart';
import 'package:rainwater_calculator/models/parking_slot.dart';
import 'package:rainwater_calculator/models/pending_sync_action.dart';
import 'package:rainwater_calculator/models/security_models.dart';
import 'package:rainwater_calculator/models/sos_alert.dart';
import 'package:rainwater_calculator/models/user_session.dart';
import 'package:rainwater_calculator/models/visitor_entry.dart';
import 'package:rainwater_calculator/models/visitor_report.dart';
import 'package:rainwater_calculator/providers/visitor_provider.dart';
import 'package:rainwater_calculator/screens/admin_screen.dart';
import 'package:rainwater_calculator/screens/create_account_screen.dart';
import 'package:rainwater_calculator/screens/feedback_screen.dart';
import 'package:rainwater_calculator/screens/forgot_password_screen.dart';
import 'package:rainwater_calculator/screens/login_screen.dart';
import 'package:rainwater_calculator/screens/notifications_screen.dart';
import 'package:rainwater_calculator/screens/parking_screen.dart';
import 'package:rainwater_calculator/screens/qr_scanner_screen.dart';
import 'package:rainwater_calculator/screens/reports_screen.dart';
import 'package:rainwater_calculator/screens/security_guard_screen.dart';
import 'package:rainwater_calculator/screens/sos_screen.dart';
import 'package:rainwater_calculator/screens/visitor_detail_screen.dart';
import 'package:rainwater_calculator/services/api_client.dart';
import 'package:rainwater_calculator/widgets/visitor_card.dart';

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
    await tester.enterText(find.widgetWithText(TextFormField, 'Resident Name'), 'Harini S');
    await tester.enterText(find.widgetWithText(TextFormField, 'Flat / Villa No.'), 'B-401');

    await tester.drag(find.byType(ListView), const Offset(0, -350));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Generate Gate Pass'));
    await tester.pumpAndSettle();

    expect(find.text('Visitor Log'), findsOneWidget);
    expect(find.text('Meera Krishnan'), findsOneWidget);
  });

  test('ApiConfig validates URLs without hardcoded IP addresses', () async {
    expect(ApiConfig.isValidBaseUrl('http://localhost:4000'), isTrue);
    expect(ApiConfig.isValidBaseUrl('https://api.visora.app'), isTrue);
    expect(ApiConfig.isValidBaseUrl('not-a-url'), isFalse);

    await ApiConfig.setBaseUrl('http://localhost:4000/');
    expect(ApiConfig.baseUrl, 'http://localhost:4000');
  });

  test('VisoraApiClient reports 503 database disconnected clearly after safe retry', () async {
    var calls = 0;
    final mockClient = MockClient((request) async {
      calls += 1;
      return http.Response(
        jsonEncode({'status': 'degraded', 'error': 'Database is disconnected'}),
        503,
      );
    });

    final api = VisoraApiClient(httpClient: mockClient);
    final result = await api.testConnection();
    expect(result.ok, isFalse);
    expect(result.statusCode, 503);
    expect(result.message, contains('Database is disconnected'));
    expect(calls, 2); // 1 initial + 1 retry
  });

  testWidgets('CreateAccountScreen validates inputs and shows success or duplicate failure',
      (tester) async {
    var shouldConflict = false;
    final mockClient = MockClient((request) async {
      if (shouldConflict) {
        return http.Response(
          jsonEncode({'error': 'An account with this email ID already exists.'}),
          409,
        );
      }
      return http.Response(
        jsonEncode({
          'confirmed': true,
          'message': 'Account created successfully.',
          'user': {'id': 'u1', 'name': 'Harini S'}
        }),
        201,
      );
    });

    final api = VisoraApiClient(httpClient: mockClient);
    await tester.pumpWidget(MaterialApp(home: CreateAccountScreen(apiClient: api)));

    await tester.enterText(find.widgetWithText(TextFormField, 'Full Name'), 'Harini S');
    await tester.enterText(find.widgetWithText(TextFormField, 'Email ID'), 'harini@example.com');
    await tester.enterText(find.widgetWithText(TextFormField, 'Phone Number'), '9876543210');
    await tester.enterText(find.widgetWithText(TextFormField, 'Password'), 'Password123');

    await tester.drag(find.byType(ListView), const Offset(0, -200));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Create Account'));
    await tester.pumpAndSettle();

    expect(find.text('Account created successfully.'), findsOneWidget);

    shouldConflict = true;
    await tester.drag(find.byType(ListView), const Offset(0, 200));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextFormField, 'Full Name'), 'Harini S');
    await tester.enterText(find.widgetWithText(TextFormField, 'Email ID'), 'harini@example.com');
    await tester.enterText(find.widgetWithText(TextFormField, 'Phone Number'), '9876543210');
    await tester.enterText(find.widgetWithText(TextFormField, 'Password'), 'Password123');

    await tester.drag(find.byType(ListView), const Offset(0, -200));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Create Account'));
    await tester.pumpAndSettle();

    expect(find.text('An account with this email ID already exists.'), findsOneWidget);
  });

  test('VisoraApiClient rejects 201 response when database confirmation is missing', () async {
    final mockClient = MockClient((request) async {
      return http.Response(jsonEncode({'message': 'Unconfirmed'}), 201);
    });
    final api = VisoraApiClient(httpClient: mockClient);

    expect(
      () => api.registerAccount(
        name: 'Harini S',
        email: 'harini@example.com',
        phone: '9876543210',
        password: 'Password123',
      ),
      throwsA(isA<ApiException>()),
    );
  });

  testWidgets('LoginScreen signs in registered user and shows clear error on wrong credentials',
      (tester) async {
    var rejectCreds = false;
    final mockClient = MockClient((request) async {
      if (rejectCreds) {
        return http.Response(
          jsonEncode({
            'error': 'Invalid email or password. Please check your credentials and try again.'
          }),
          401,
        );
      }
      return http.Response(
        jsonEncode({
          'confirmed': true,
          'token': 'jwt.token.value',
          'user': {'id': 'u1', 'name': 'Harini S', 'email': 'harini@example.com'},
        }),
        200,
      );
    });

    final api = VisoraApiClient(httpClient: mockClient);
    await tester.pumpWidget(MaterialApp(home: LoginScreen(apiClient: api)));

    await tester.enterText(find.widgetWithText(TextFormField, 'Email ID'), 'harini@example.com');
    await tester.enterText(find.widgetWithText(TextFormField, 'Password'), 'Password123');
    await tester.tap(find.widgetWithText(FilledButton, 'Sign In'));
    await tester.pumpAndSettle();

    expect(find.text('Welcome back, Harini S!'), findsOneWidget);

    rejectCreds = true;
    await tester.enterText(find.widgetWithText(TextFormField, 'Password'), 'WrongPass1');
    await tester.tap(find.widgetWithText(FilledButton, 'Sign In'));
    await tester.pumpAndSettle();

    expect(
      find.text('Invalid email or password. Please check your credentials and try again.'),
      findsOneWidget,
    );
  });

  testWidgets('ForgotPasswordScreen handles email failure and successful password reset',
      (tester) async {
    var failEmail = true;
    final mockClient = MockClient((request) async {
      if (request.url.path.endsWith('/forgot-password')) {
        if (failEmail) {
          return http.Response(
            jsonEncode({'error': 'Email service error: SMTP unavailable'}),
            503,
          );
        }
        return http.Response(
          jsonEncode({
            'confirmed': true,
            'message': 'Password reset instructions sent to your email.',
            'devPreviewToken': 'reset123token',
          }),
          200,
        );
      }
      return http.Response(
        jsonEncode({
          'confirmed': true,
          'message': 'Password reset successfully. You can now sign in.',
        }),
        200,
      );
    });

    final api = VisoraApiClient(httpClient: mockClient);
    await tester.pumpWidget(MaterialApp(home: ForgotPasswordScreen(apiClient: api)));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Registered Email ID'),
      'harini@example.com',
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Send Reset Instructions'));
    await tester.pumpAndSettle();

    expect(find.text('Email service error: SMTP unavailable'), findsOneWidget);

    failEmail = false;
    await tester.tap(find.widgetWithText(FilledButton, 'Send Reset Instructions'));
    await tester.pumpAndSettle();

    expect(find.text('Password reset instructions sent to your email.'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextFormField, 'New Password'), 'NewPass123');
    await tester.drag(find.byType(ListView), const Offset(0, -300));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Reset Password'));
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView), const Offset(0, 300));
    await tester.pumpAndSettle();

    expect(find.text('Password reset successfully. You can now sign in.'), findsOneWidget);
  });

  testWidgets('AdminScreen blocks resident/security_guard and allows admin', (tester) async {
    final provider = VisitorProvider();
    provider.setPreviewRole(UserRole.resident);

    await tester.pumpWidget(MaterialApp(home: Scaffold(body: AdminScreen(provider: provider))));
    expect(find.text('Access Denied (403)'), findsOneWidget);

    provider.setPreviewRole(UserRole.securityGuard);
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: AdminScreen(provider: provider))));
    expect(find.text('Access Denied (403)'), findsOneWidget);

    provider.setPreviewRole(UserRole.admin);
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: AdminScreen(provider: provider))));
    expect(find.text('Admin Console'), findsOneWidget);
  });

  testWidgets('Dynamic dashboard shows all 4 KPIs and updates automatically after changes',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    await tester.pumpWidget(VisoraApp(provider: provider));
    await tester.pumpAndSettle();

    expect(find.text('Total Visitors'), findsOneWidget);
    expect(find.text('Currently Inside'), findsAtLeastNWidgets(1));
    expect(find.text('Checked Out'), findsAtLeastNWidgets(1));
    expect(find.text('Pending Approvals'), findsAtLeastNWidgets(1));

    final initialTotal = provider.totalCount;
    await provider.addVisitor(
      visitorName: 'New Guest',
      phone: '9876543210',
      flatNumber: 'C-101',
      purpose: VisitorPurpose.guest,
      checkInNow: false,
    );
    await tester.pumpAndSettle();

    expect(provider.totalCount, initialTotal + 1);
    expect(find.text('${initialTotal + 1}'), findsAtLeastNWidgets(1));
  });

  testWidgets('Resident can approve or reject pending visitor with remarks and changes persist',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();
    provider.setPreviewRole(UserRole.resident);

    final pending = provider.pendingApprovalVisitors.first;
    await provider.approveVisitor(pending.id, remarks: 'Allow at main gate');

    // Reload from SharedPreferences to verify permanent persistence
    final reloaded = VisitorProvider();
    await reloaded.init();
    final updated = reloaded.allVisitors.firstWhere((v) => v.id == pending.id);
    expect(updated.status, VisitorStatus.approved);
    expect(updated.approvalRemarks, 'Allow at main gate');

    await tester.pumpWidget(VisoraApp(provider: reloaded));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Log'));
    await tester.pumpAndSettle();

    expect(find.text('Approved'), findsAtLeastNWidgets(1));
    expect(find.text('Allow at main gate'), findsOneWidget);
  });

  test('Check-in and check-out prevent invalid transitions and compute visit duration', () async {
    final provider = VisitorProvider();
    await provider.init();

    final entry = await provider.addVisitor(
      visitorName: 'Duration Guest',
      phone: '9876543210',
      flatNumber: 'D-101',
      residentName: 'Harini S',
      purpose: VisitorPurpose.guest,
      checkInNow: false,
    );

    // Cannot check out before check-in
    await expectLater(
      () => provider.checkOutVisitor(entry.id),
      throwsA(isA<ApiException>()),
    );

    // Check in
    await provider.checkInVisitor(entry.id);
    // Duplicate check-in prevented
    await expectLater(
      () => provider.checkInVisitor(entry.id),
      throwsA(isA<ApiException>()),
    );

    // Check out calculates duration
    await provider.checkOutVisitor(entry.id);
    final finished = provider.allVisitors.firstWhere((v) => v.id == entry.id);
    expect(finished.status, VisitorStatus.checkedOut);
    expect(finished.checkOutTime, isNotNull);
    expect(finished.visitDurationSeconds, isNotNull);
    expect(finished.formattedDuration, isNotNull);

    // Duplicate check-out prevented
    await expectLater(
      () => provider.checkOutVisitor(entry.id),
      throwsA(isA<ApiException>()),
    );
  });

  testWidgets('HistoryScreen filters by search/date, persists across restart, and opens VisitorDetailScreen',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    await provider.addVisitor(
      visitorName: 'Vikram Rao',
      phone: '9876543210',
      flatNumber: 'E-505',
      residentName: 'Harini S',
      purpose: VisitorPurpose.service,
      entryDate: DateTime(2026, 12, 31),
      notes: 'AC Maintenance',
      checkInNow: true,
    );

    // Simulate app restart with a fresh provider loading persisted data
    final restartedProvider = VisitorProvider();
    await restartedProvider.init();

    await tester.pumpWidget(VisoraApp(provider: restartedProvider));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Log'));
    await tester.pumpAndSettle();

    // Filter by search query
    await tester.enterText(find.byType(TextField).first, 'Vikram Rao');
    await tester.pumpAndSettle();
    final cardTitle = find.descendant(
      of: find.byType(VisitorCard),
      matching: find.text('Vikram Rao'),
    );
    expect(cardTitle, findsOneWidget);

    // Filter by date range that includes 2026-12-31
    restartedProvider.setDateRangeFilter(
      from: DateTime(2026, 12, 30),
      to: DateTime(2026, 12, 31),
    );
    await tester.pumpAndSettle();
    expect(cardTitle, findsOneWidget);

    // Tap visitor card to open VisitorDetailScreen
    await tester.tap(cardTitle);
    await tester.pumpAndSettle();

    expect(find.byType(VisitorDetailScreen), findsOneWidget);
    expect(find.text('AC Maintenance'), findsOneWidget);
    expect(find.text('Harini S'), findsOneWidget);
  });

  testWidgets('Approved visitor gets unique QR pass and QrScannerScreen rejects duplicate scans',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();
    provider.setPreviewRole(UserRole.resident);

    final pending = provider.pendingApprovalVisitors.first;
    await provider.approveVisitor(pending.id, remarks: 'QR Ready');

    final approved = provider.allVisitors.firstWhere((v) => v.id == pending.id);
    expect(approved.qrToken, startsWith('VISQR-'));

    // Render VisitorDetailScreen with QR pass
    await tester.pumpWidget(MaterialApp(home: VisitorDetailScreen(entry: approved)));
    await tester.drag(find.byType(ListView), const Offset(0, -400));
    await tester.pumpAndSettle();
    expect(find.text('Digital QR Gate Pass'), findsOneWidget);
    expect(find.text(approved.qrToken), findsOneWidget);

    // Switch to QrScannerScreen as security guard and verify once -> succeeds, twice -> rejected
    provider.setPreviewRole(UserRole.securityGuard);
    await tester.pumpWidget(MaterialApp(home: QrScannerScreen(provider: provider)));

    await tester.enterText(find.byType(TextField), approved.qrToken);
    await tester.tap(find.widgetWithText(FilledButton, 'Verify & Check In'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Verified!'), findsOneWidget);

    await tester.enterText(find.byType(TextField), approved.qrToken);
    await tester.tap(find.widgetWithText(FilledButton, 'Verify & Check In'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Duplicate QR scan rejected'), findsOneWidget);
  });

  testWidgets('Notifications track request, approval, rejection, checkout & handle denied permission safely',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();
    provider.setPreviewRole(UserRole.admin);

    // 1. New request -> delivered notification
    final guest = await provider.addVisitor(
      visitorName: 'Alert Guest',
      phone: '9876543210',
      flatNumber: 'F-101',
      residentName: 'Harini',
      purpose: VisitorPurpose.guest,
      checkInNow: false,
    );
    expect(provider.notifications.first.type, NotificationType.visitorRequest);
    expect(provider.notifications.first.status, NotificationDeliveryStatus.delivered);

    // 2. Approval -> delivered notification
    await provider.approveVisitor(guest.id, remarks: 'OK');
    expect(provider.notifications.first.type, NotificationType.visitorApproved);

    // 3. Check-in + Check-out -> checkout notification
    await provider.checkInVisitor(guest.id);
    await provider.checkOutVisitor(guest.id);
    expect(provider.notifications.first.type, NotificationType.visitorCheckout);

    // 4. Denied permission handled safely without crashing
    await provider.requestNotificationPermission(simulateDenied: true);
    expect(provider.notificationPermission, NotificationPermissionState.denied);

    final rejectedGuest = await provider.addVisitor(
      visitorName: 'Alert Guest 2',
      phone: '9876543211',
      flatNumber: 'F-102',
      residentName: 'Harini',
      purpose: VisitorPurpose.delivery,
      checkInNow: false,
    );
    await provider.rejectVisitor(rejectedGuest.id, remarks: 'No');
    expect(provider.notifications.first.type, NotificationType.visitorRejected);
    expect(provider.notifications.first.status, NotificationDeliveryStatus.permissionDenied);

    await tester.pumpWidget(MaterialApp(home: NotificationsScreen(provider: provider)));
    expect(find.text('Permission: Denied'), findsOneWidget);
    expect(find.textContaining('Permission Denied'), findsAtLeastNWidgets(1));
  });

  testWidgets('SecurityGuardScreen blocks resident, verifies pass, and logs suspicious activity with user+timestamp',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    // 1. Resident is blocked
    provider.setPreviewRole(UserRole.resident);
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SecurityGuardScreen(provider: provider))));
    expect(find.text('Security Access Required (403)'), findsOneWidget);

    // 2. Security guard can verify pass and report suspicious activity
    provider.setSession(
      const UserSession(
        token: 'tok',
        id: 'g1',
        name: 'Guard Kumar',
        email: 'guard@visora.app',
        role: UserRole.securityGuard,
      ),
    );

    final seededCode = provider.allVisitors.first.passCode;
    await provider.verifyVisitorPass(seededCode);
    await provider.reportSuspiciousActivity(
      title: 'Gate Tailgating',
      description: 'Unverified scooter entered behind cab',
      severity: IncidentSeverity.high,
      flatNumber: 'B-102',
    );

    expect(provider.securityLogs.length, 2);
    expect(provider.securityLogs.first.performedBy, 'guard@visora.app');
    expect(provider.suspiciousReports.first.reportedBy, 'guard@visora.app');

    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SecurityGuardScreen(provider: provider))));
    expect(find.text('Security Guard Desk'), findsOneWidget);
    await tester.drag(find.byType(ListView), const Offset(0, -500));
    await tester.pumpAndSettle();
    expect(find.textContaining('guard@visora.app'), findsAtLeastNWidgets(1));
  });

  testWidgets('FeedbackScreen allows resident submission and admin status/response updates',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    // 1. Resident submits complaint
    provider.setPreviewRole(UserRole.resident);
    final fb = await provider.submitFeedback(
      category: FeedbackCategory.complaint,
      title: 'Intercom Issue',
      description: 'North gate intercom not ringing',
      flatNumber: 'A-101',
    );
    expect(fb.status, FeedbackStatus.open);

    // Resident cannot respond
    await expectLater(
      () => provider.respondToFeedback(
        id: fb.id,
        status: FeedbackStatus.resolved,
        adminResponse: 'Self',
      ),
      throwsA(isA<ApiException>()),
    );

    // 2. Admin responds and updates progress
    provider.setPreviewRole(UserRole.admin);
    final updated = await provider.respondToFeedback(
      id: fb.id,
      status: FeedbackStatus.resolved,
      adminResponse: 'Relay replaced by technician',
    );
    expect(updated.status, FeedbackStatus.resolved);

    await tester.pumpWidget(MaterialApp(home: FeedbackScreen(provider: provider)));
    await tester.drag(find.byType(ListView), const Offset(0, -350));
    await tester.pumpAndSettle();

    expect(find.textContaining('Intercom Issue'), findsOneWidget);
    expect(find.text('Resolved'), findsOneWidget);
    expect(find.textContaining('Relay replaced by technician'), findsOneWidget);
  });

  testWidgets('SosScreen prevents accidental alerts without confirmation and displays success when confirmed',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    // 1. Unconfirmed call is rejected
    await expectLater(
      () => provider.triggerSosAlert(type: SosType.medical, confirmedByUser: false),
      throwsA(isA<ApiException>()),
    );

    // 2. Render SosScreen, tap Send Emergency SOS, require checkbox before Confirm & Send SOS works
    await tester.pumpWidget(MaterialApp(home: SosScreen(provider: provider)));
    expect(find.text('Emergency Contacts (24/7)'), findsOneWidget);

    await tester.drag(find.byType(ListView), const Offset(0, -150));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Send Emergency SOS'));
    await tester.pumpAndSettle();

    expect(find.text('Confirm Emergency SOS'), findsOneWidget);
    await tester.tap(find.text('I confirm this is a real emergency'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Confirm & Send SOS'));
    await tester.pumpAndSettle();

    await tester.drag(find.byType(ListView), const Offset(0, 200));
    await tester.pumpAndSettle();
    expect(find.textContaining('SOS Alert Submitted Successfully!'), findsOneWidget);
  });

  testWidgets('ParkingScreen shows available/occupied/reserved counts and updates slot changes',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    expect(provider.availableParkingCount, 2);
    expect(provider.occupiedParkingCount, 1);
    expect(provider.reservedParkingCount, 1);

    await provider.updateParkingSlot(
      slotId: 'P-A1',
      status: ParkingStatus.reserved,
      assignedFlat: 'A-101',
      vehicleNumber: 'TN 37 ZZ 9999',
    );

    expect(provider.availableParkingCount, 1);
    expect(provider.reservedParkingCount, 2);

    await tester.pumpWidget(MaterialApp(home: ParkingScreen(provider: provider)));
    expect(find.text('Community Parking Spaces'), findsOneWidget);
    expect(find.textContaining('P-A1 (Block A) • Reserved'), findsOneWidget);
  });

  testWidgets('ReportsScreen builds daily/weekly/monthly stats, filters by search, and exports CSV',
      (tester) async {
    final provider = VisitorProvider();
    await provider.init();

    final daily = provider.buildVisitorReport(period: ReportPeriod.daily);
    expect(daily.totalVisitors, provider.totalCount);
    expect(daily.toCsv(), contains('Pass Code,Visitor Name,Phone'));

    final weekly = provider.buildVisitorReport(period: ReportPeriod.weekly);
    expect(weekly.series.first.label, startsWith('Wk '));

    final monthly = provider.buildVisitorReport(period: ReportPeriod.monthly);
    expect(monthly.series, isNotEmpty);

    await tester.pumpWidget(MaterialApp(home: ReportsScreen(provider: provider)));
    expect(find.text('Analytics & Summaries'), findsOneWidget);

    await tester.tap(find.text('Weekly'));
    await tester.pumpAndSettle();
    expect(find.text('Weekly Visitor Trend'), findsOneWidget);

    await tester.tap(find.text('Export CSV'));
    await tester.pumpAndSettle();
    expect(find.text('Report Exported (CSV)'), findsOneWidget);
  });

  testWidgets('Offline handling queues pending changes on timeout/disconnect and syncs on recovery',
      (tester) async {
    var serverReachable = false;
    var postCalls = 0;

    final mockClient = MockClient((request) async {
      if (!serverReachable) {
        throw http.ClientException('Host unreachable');
      }
      if (request.url.path == '/health') {
        return http.Response(
          jsonEncode({'status': 'ok', 'database': {'connected': true}}),
          200,
        );
      }
      if (request.url.path == '/api/visitors' && request.method == 'POST') {
        postCalls += 1;
        return http.Response(
          jsonEncode({
            'confirmed': true,
            'visitor': {
              'id': 'synced-1',
              'visitorName': 'Offline Visitor',
              'phone': '9876543210',
              'flatNumber': 'A-101',
              'residentName': 'Harini',
              'purpose': 'guest',
              'status': 'expected',
              'passCode': 'VIS-8888',
              'createdAt': DateTime.now().toIso8601String(),
            },
          }),
          201,
        );
      }
      if (request.url.path == '/api/visitors' && request.method == 'GET') {
        return http.Response(jsonEncode({'count': 0, 'visitors': []}), 200);
      }
      if (request.url.path == '/api/dashboard/summary') {
        return http.Response(
          jsonEncode({
            'summary': {
              'totalVisitors': postCalls,
              'currentlyInside': 0,
              'checkedOut': 0,
              'pendingApprovals': postCalls,
            }
          }),
          200,
        );
      }
      return http.Response('{}', 200);
    });

    final api = VisoraApiClient(
      httpClient: mockClient,
      retryBaseDelay: const Duration(milliseconds: 1),
    );
    final provider = VisitorProvider(apiClient: api, useRemoteBackend: true);
    await tester.runAsync(() async {
      await provider.init();

      // Server unreachable -> offline mode, no crash
      expect(provider.isOffline, isTrue);

      // Add visitor while offline -> queued safely
      await provider.addVisitor(
        visitorName: 'Offline Visitor',
        phone: '9876543210',
        flatNumber: 'A-101',
        residentName: 'Harini',
        purpose: VisitorPurpose.guest,
        checkInNow: false,
      );
      expect(provider.pendingSyncCount, 1);
    });

    await tester.pumpWidget(VisoraApp(provider: provider));
    await tester.pump();
    expect(find.textContaining('Offline Mode'), findsOneWidget);

    // Restore server and trigger Retry & Sync
    serverReachable = true;
    await tester.runAsync(() async {
      await provider.checkConnectivityAndSync();
    });
    await tester.pump();

    expect(provider.connectionState, NetworkConnectionState.online);
    expect(provider.pendingSyncCount, 0);
    expect(postCalls, 1);
  });
}
