import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../core/api_config.dart';
import '../models/app_notification.dart';
import '../models/feedback_entry.dart';
import '../models/parking_slot.dart';
import '../models/security_models.dart';
import '../models/sos_alert.dart';
import '../models/visitor_entry.dart';
import '../models/visitor_report.dart';

class ApiException implements Exception {
  const ApiException(this.message, {this.statusCode, this.isRetryable = false});

  final String message;
  final int? statusCode;
  final bool isRetryable;

  @override
  String toString() => message;
}

class BackendHealthResult {
  const BackendHealthResult({
    required this.ok,
    required this.message,
    this.statusCode,
    this.databaseConnected = false,
    this.latencyMs,
  });

  final bool ok;
  final String message;
  final int? statusCode;
  final bool databaseConnected;
  final int? latencyMs;
}

class DashboardSummary {
  const DashboardSummary({
    required this.totalVisitors,
    required this.currentlyInside,
    required this.checkedOut,
    required this.pendingApprovals,
    this.updatedAt,
  });

  final int totalVisitors;
  final int currentlyInside;
  final int checkedOut;
  final int pendingApprovals;
  final String? updatedAt;

  factory DashboardSummary.fromJson(Map<String, dynamic> json) {
    return DashboardSummary(
      totalVisitors: (json['totalVisitors'] as num?)?.toInt() ?? 0,
      currentlyInside: (json['currentlyInside'] as num?)?.toInt() ?? 0,
      checkedOut: (json['checkedOut'] as num?)?.toInt() ?? 0,
      pendingApprovals: (json['pendingApprovals'] as num?)?.toInt() ?? 0,
      updatedAt: json['updatedAt'] as String?,
    );
  }
}

class VisoraApiClient {
  VisoraApiClient({
    http.Client? httpClient,
    this.retryBaseDelay = const Duration(milliseconds: 300),
  }) : _client = httpClient ?? http.Client();

  final http.Client _client;
  final Duration retryBaseDelay;

  Future<BackendHealthResult> testConnection() async {
    final sw = Stopwatch()..start();
    try {
      final response = await _sendWithRetry(
        method: 'GET',
        uri: ApiConfig.endpoint('/health'),
        maxRetries: 1,
      );
      sw.stop();
      final body = _tryDecodeMap(response.body);
      final db = body?['database'] as Map<String, dynamic>?;
      final dbConnected = db?['connected'] == true;

      if (response.statusCode == 200 && dbConnected) {
        return BackendHealthResult(
          ok: true,
          statusCode: 200,
          databaseConnected: true,
          latencyMs: sw.elapsedMilliseconds,
          message: 'Backend & MongoDB connected (${sw.elapsedMilliseconds} ms)',
        );
      }

      final errMsg = body?['error'] as String? ?? 'Backend returned status ${response.statusCode}';
      return BackendHealthResult(
        ok: false,
        statusCode: response.statusCode,
        databaseConnected: dbConnected,
        latencyMs: sw.elapsedMilliseconds,
        message: errMsg,
      );
    } on ApiException catch (e) {
      sw.stop();
      return BackendHealthResult(
        ok: false,
        statusCode: e.statusCode,
        message: e.message,
      );
    }
  }

  Future<DashboardSummary> fetchDashboardSummary() async {
    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/dashboard/summary'),
      maxRetries: ApiConfig.maxGetRetries,
    );
    final data = _decodeSuccessMap(response);
    final summary = data['summary'] as Map<String, dynamic>? ?? const {};
    return DashboardSummary.fromJson(summary);
  }

  Future<List<VisitorEntry>> fetchVisitors({
    String? status,
    String? query,
    DateTime? fromDate,
    DateTime? toDate,
  }) async {
    final params = <String, String>{};
    if (status != null && status.isNotEmpty) params['status'] = status;
    if (query != null && query.trim().isNotEmpty) params['q'] = query.trim();
    if (fromDate != null) params['fromDate'] = fromDate.toIso8601String().substring(0, 10);
    if (toDate != null) params['toDate'] = toDate.toIso8601String().substring(0, 10);

    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/visitors', params),
      maxRetries: ApiConfig.maxGetRetries,
    );

    final data = _decodeSuccessMap(response);
    final list = data['visitors'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(VisitorEntry.fromJson)
        .toList();
  }

  Future<VisitorEntry> createVisitor({
    required String visitorName,
    required String phone,
    required String flatNumber,
    required String residentName,
    required VisitorPurpose purpose,
    required bool checkInNow,
    required DateTime entryDate,
    String vehicleNumber = '',
    String notes = '',
  }) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/visitors'),
      body: {
        'visitorName': visitorName.trim(),
        'phone': phone.trim(),
        'flatNumber': flatNumber.trim(),
        'residentName': residentName.trim(),
        'purpose': purpose.name,
        'checkInNow': checkInNow,
        'entryDate': entryDate.toIso8601String(),
        'vehicleNumber': vehicleNumber.trim(),
        'notes': notes.trim(),
      },
      maxRetries: 0, // Do not retry non-idempotent POST
    );

    final data = _decodeSuccessMap(response);
    final visitor = data['visitor'];
    if (data['confirmed'] != true || visitor is! Map<String, dynamic> || visitor['id'] == null) {
      throw const ApiException('Database did not confirm visitor record creation.');
    }
    return VisitorEntry.fromJson(visitor);
  }

  Future<VisitorEntry> approveVisitor(String id, {String remarks = ''}) async {
    final response = await _sendWithRetry(
      method: 'PATCH',
      uri: ApiConfig.endpoint('/api/visitors/$id/approve'),
      body: {'remarks': remarks.trim()},
      maxRetries: 1,
    );
    final data = _decodeSuccessMap(response);
    final visitor = data['visitor'];
    if (data['confirmed'] != true || visitor is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm visitor approval.');
    }
    return VisitorEntry.fromJson(visitor);
  }

  Future<VisitorEntry> rejectVisitor(String id, {String remarks = ''}) async {
    final response = await _sendWithRetry(
      method: 'PATCH',
      uri: ApiConfig.endpoint('/api/visitors/$id/reject'),
      body: {'remarks': remarks.trim()},
      maxRetries: 1,
    );
    final data = _decodeSuccessMap(response);
    final visitor = data['visitor'];
    if (data['confirmed'] != true || visitor is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm visitor rejection.');
    }
    return VisitorEntry.fromJson(visitor);
  }

  Future<VisitorEntry> verifyQrPass(String qrToken) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/visitors/verify-qr'),
      body: {'qrToken': qrToken.trim()},
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    final visitor = data['visitor'];
    if (data['confirmed'] != true || visitor is! Map<String, dynamic>) {
      throw const ApiException('Unable to verify QR pass.');
    }
    return VisitorEntry.fromJson(visitor);
  }

  Future<List<AppNotification>> fetchNotifications() async {
    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/notifications'),
      maxRetries: ApiConfig.maxGetRetries,
    );
    final data = _decodeSuccessMap(response);
    final list = data['notifications'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(AppNotification.fromJson)
        .toList();
  }

  Future<AppNotification> markNotificationRead(String id) async {
    final response = await _sendWithRetry(
      method: 'PATCH',
      uri: ApiConfig.endpoint('/api/notifications/$id/read'),
      maxRetries: 1,
    );
    final data = _decodeSuccessMap(response);
    final notif = data['notification'];
    if (data['confirmed'] != true || notif is! Map<String, dynamic>) {
      throw const ApiException('Unable to mark notification as read.');
    }
    return AppNotification.fromJson(notif);
  }

  Future<List<SecurityAuditLog>> fetchSecurityLogs() async {
    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/security/logs'),
      maxRetries: ApiConfig.maxGetRetries,
    );
    final data = _decodeSuccessMap(response);
    final list = data['logs'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(SecurityAuditLog.fromJson)
        .toList();
  }

  Future<VisitorEntry> verifyVisitorGate({String? passCode, String? visitorId}) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/security/verify'),
      body: {
        if (passCode != null && passCode.trim().isNotEmpty) 'passCode': passCode.trim(),
        if (visitorId != null && visitorId.trim().isNotEmpty) 'visitorId': visitorId.trim(),
      },
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    final visitor = data['visitor'];
    if (data['confirmed'] != true || visitor is! Map<String, dynamic>) {
      throw const ApiException('Unable to confirm visitor verification.');
    }
    return VisitorEntry.fromJson(visitor);
  }

  Future<List<SuspiciousActivityReport>> fetchSuspiciousReports() async {
    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/security/suspicious'),
      maxRetries: ApiConfig.maxGetRetries,
    );
    final data = _decodeSuccessMap(response);
    final list = data['reports'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(SuspiciousActivityReport.fromJson)
        .toList();
  }

  Future<SuspiciousActivityReport> reportSuspiciousActivity({
    required String title,
    required String description,
    required IncidentSeverity severity,
    String flatNumber = '',
    String visitorId = '',
  }) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/security/suspicious'),
      body: {
        'title': title.trim(),
        'description': description.trim(),
        'severity': severity.apiValue,
        'flatNumber': flatNumber.trim(),
        'visitorId': visitorId.trim(),
      },
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    final report = data['report'];
    if (data['confirmed'] != true || report is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm suspicious activity report.');
    }
    return SuspiciousActivityReport.fromJson(report);
  }

  Future<List<FeedbackEntry>> fetchFeedback() async {
    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/feedback'),
      maxRetries: ApiConfig.maxGetRetries,
    );
    final data = _decodeSuccessMap(response);
    final list = data['feedback'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(FeedbackEntry.fromJson)
        .toList();
  }

  Future<FeedbackEntry> submitFeedback({
    required FeedbackCategory category,
    required String title,
    required String description,
    String flatNumber = '',
  }) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/feedback'),
      body: {
        'category': category.apiValue,
        'title': title.trim(),
        'description': description.trim(),
        'flatNumber': flatNumber.trim(),
      },
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    final fb = data['feedback'];
    if (data['confirmed'] != true || fb is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm feedback submission.');
    }
    return FeedbackEntry.fromJson(fb);
  }

  Future<FeedbackEntry> respondToFeedback({
    required String id,
    required FeedbackStatus status,
    required String adminResponse,
  }) async {
    final response = await _sendWithRetry(
      method: 'PATCH',
      uri: ApiConfig.endpoint('/api/feedback/$id/respond'),
      body: {
        'status': status.apiValue,
        'adminResponse': adminResponse.trim(),
      },
      maxRetries: 1,
    );
    final data = _decodeSuccessMap(response);
    final fb = data['feedback'];
    if (data['confirmed'] != true || fb is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm feedback update.');
    }
    return FeedbackEntry.fromJson(fb);
  }

  Future<List<SosAlert>> fetchSosAlerts() async {
    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/sos'),
      maxRetries: ApiConfig.maxGetRetries,
    );
    final data = _decodeSuccessMap(response);
    final list = data['alerts'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(SosAlert.fromJson)
        .toList();
  }

  Future<SosAlert> triggerSosAlert({
    required SosType type,
    required bool confirmedByUser,
    String message = '',
    String flatNumber = '',
  }) async {
    if (!confirmedByUser) {
      throw const ApiException('Explicit confirmation is required to send an SOS alert.');
    }
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/sos'),
      body: {
        'type': type.apiValue,
        'message': message.trim(),
        'flatNumber': flatNumber.trim(),
        'confirmedByUser': confirmedByUser,
      },
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    final alert = data['alert'];
    if (data['confirmed'] != true || alert is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm SOS alert submission.');
    }
    return SosAlert.fromJson(alert);
  }

  Future<SosAlert> updateSosStatus({
    required String id,
    required SosStatus status,
    String responderNotes = '',
  }) async {
    final response = await _sendWithRetry(
      method: 'PATCH',
      uri: ApiConfig.endpoint('/api/sos/$id/status'),
      body: {
        'status': status.apiValue,
        'responderNotes': responderNotes.trim(),
      },
      maxRetries: 1,
    );
    final data = _decodeSuccessMap(response);
    final alert = data['alert'];
    if (data['confirmed'] != true || alert is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm SOS status update.');
    }
    return SosAlert.fromJson(alert);
  }

  Future<List<ParkingSlot>> fetchParkingSlots() async {
    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/parking'),
      maxRetries: ApiConfig.maxGetRetries,
    );
    final data = _decodeSuccessMap(response);
    final list = data['slots'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(ParkingSlot.fromJson)
        .toList();
  }

  Future<ParkingSlot> updateParkingSlot({
    required String slotId,
    required ParkingStatus status,
    String vehicleNumber = '',
    String assignedFlat = '',
    String notes = '',
  }) async {
    final response = await _sendWithRetry(
      method: 'PATCH',
      uri: ApiConfig.endpoint('/api/parking/$slotId'),
      body: {
        'status': status.apiValue,
        'vehicleNumber': vehicleNumber.trim(),
        'assignedFlat': assignedFlat.trim(),
        'notes': notes.trim(),
      },
      maxRetries: 1,
    );
    final data = _decodeSuccessMap(response);
    final slot = data['slot'];
    if (data['confirmed'] != true || slot is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm parking slot update.');
    }
    return ParkingSlot.fromJson(slot);
  }

  Future<String> exportVisitorReportCsv({
    required ReportPeriod period,
    String query = '',
  }) async {
    final params = <String, String>{
      'period': period.apiValue,
      'format': 'csv',
      if (query.trim().isNotEmpty) 'q': query.trim(),
    };
    final response = await _sendWithRetry(
      method: 'GET',
      uri: ApiConfig.endpoint('/api/reports/visitors', params),
      maxRetries: ApiConfig.maxGetRetries,
    );
    return response.body;
  }

  Future<VisitorEntry> checkInVisitor(String id) async {
    final response = await _sendWithRetry(
      method: 'PATCH',
      uri: ApiConfig.endpoint('/api/visitors/$id/check-in'),
      maxRetries: 1,
    );
    final data = _decodeSuccessMap(response);
    final visitor = data['visitor'];
    if (data['confirmed'] != true || visitor is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm visitor check-in.');
    }
    return VisitorEntry.fromJson(visitor);
  }

  Future<VisitorEntry> checkOutVisitor(String id) async {
    final response = await _sendWithRetry(
      method: 'PATCH',
      uri: ApiConfig.endpoint('/api/visitors/$id/check-out'),
      maxRetries: 1,
    );
    final data = _decodeSuccessMap(response);
    final visitor = data['visitor'];
    if (data['confirmed'] != true || visitor is! Map<String, dynamic>) {
      throw const ApiException('Database did not confirm visitor check-out.');
    }
    return VisitorEntry.fromJson(visitor);
  }

  Future<void> deleteVisitor(String id) async {
    final response = await _sendWithRetry(
      method: 'DELETE',
      uri: ApiConfig.endpoint('/api/visitors/$id'),
      maxRetries: 1,
    );
    _decodeSuccessMap(response);
  }

  Future<Map<String, dynamic>> registerAccount({
    required String name,
    required String email,
    required String phone,
    required String password,
    String role = 'resident',
  }) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/auth/register'),
      body: {
        'name': name.trim(),
        'email': email.trim(),
        'phone': phone.trim(),
        'password': password,
        'role': role,
      },
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    final user = data['user'];
    if (data['confirmed'] != true || user is! Map<String, dynamic> || user['id'] == null) {
      throw const ApiException(
        'Database did not confirm account creation. Please try again.',
      );
    }
    return data;
  }

  Future<Map<String, dynamic>> login({
    required String email,
    required String password,
  }) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/auth/login'),
      body: {
        'email': email.trim(),
        'password': password,
      },
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    final token = data['token'];
    final user = data['user'];
    if (data['confirmed'] != true ||
        token is! String ||
        token.isEmpty ||
        user is! Map<String, dynamic>) {
      throw const ApiException('Authentication failed. Missing valid session token.');
    }
    return data;
  }

  Future<http.Response> _sendWithRetry({
    required String method,
    required Uri uri,
    Map<String, dynamic>? body,
    required int maxRetries,
  }) async {
    int attempt = 0;
    while (true) {
      try {
        final response = await _executeOnce(method: method, uri: uri, body: body)
            .timeout(ApiConfig.requestTimeout);

        if (response.statusCode >= 200 && response.statusCode < 300) {
          return response;
        }

        final retryable = response.statusCode == 503 || response.statusCode >= 500;
        if (retryable && attempt < maxRetries) {
          attempt += 1;
          await Future<void>.delayed(retryBaseDelay * (1 << (attempt - 1)));
          continue;
        }

        throw ApiException(
          _readableHttpError(response),
          statusCode: response.statusCode,
          isRetryable: retryable,
        );
      } on TimeoutException {
        if (attempt < maxRetries) {
          attempt += 1;
          await Future<void>.delayed(retryBaseDelay * (1 << (attempt - 1)));
          continue;
        }
        throw const ApiException(
          'Connection timed out. Working offline until the server responds.',
          isRetryable: true,
        );
      } on ApiException {
        rethrow;
      } on http.ClientException {
        if (attempt < maxRetries) {
          attempt += 1;
          await Future<void>.delayed(retryBaseDelay * (1 << (attempt - 1)));
          continue;
        }
        throw const ApiException(
          'Host unreachable. Working offline until connectivity returns.',
          isRetryable: true,
        );
      } catch (_) {
        throw const ApiException(
          'Unexpected network error while contacting the backend.',
          isRetryable: true,
        );
      }
    }
  }

  Future<http.Response> _executeOnce({
    required String method,
    required Uri uri,
    Map<String, dynamic>? body,
  }) {
    final headers = <String, String>{'Content-Type': 'application/json'};
    return switch (method) {
      'GET' => _client.get(uri, headers: headers),
      'POST' => _client.post(uri, headers: headers, body: jsonEncode(body ?? {})),
      'PATCH' => _client.patch(uri, headers: headers, body: jsonEncode(body ?? {})),
      'DELETE' => _client.delete(uri, headers: headers),
      _ => throw ApiException('Unsupported HTTP method: $method'),
    };
  }

  Map<String, dynamic> _decodeSuccessMap(http.Response response) {
    final decoded = _tryDecodeMap(response.body);
    if (decoded == null) {
      throw const ApiException('Received an invalid response format from the server.');
    }
    return decoded;
  }

  Map<String, dynamic>? _tryDecodeMap(String raw) {
    if (raw.trim().isEmpty) return null;
    try {
      final decoded = jsonDecode(raw);
      return decoded is Map<String, dynamic> ? decoded : null;
    } catch (_) {
      return null;
    }
  }

  String _readableHttpError(http.Response response) {
    final body = _tryDecodeMap(response.body);
    final serverMessage = body?['error'] as String?;
    if (serverMessage != null && serverMessage.trim().isNotEmpty) {
      return serverMessage;
    }
    return switch (response.statusCode) {
      400 => 'Invalid request data. Please check your inputs.',
      401 => 'Invalid email or password. Please check your credentials.',
      403 => 'Access denied. Your role does not have permission for this action.',
      404 => 'Requested visitor record or endpoint was not found.',
      503 => 'Backend database is currently disconnected (503).',
      _ => 'Server error (${response.statusCode}). Please try again.',
    };
  }

  Future<Map<String, dynamic>> requestPasswordReset(String email) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/auth/forgot-password'),
      body: {'email': email.trim()},
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    if (data['confirmed'] != true) {
      throw const ApiException('Unable to confirm password reset request.');
    }
    return data;
  }

  Future<Map<String, dynamic>> resetPassword({
    required String email,
    required String token,
    required String newPassword,
  }) async {
    final response = await _sendWithRetry(
      method: 'POST',
      uri: ApiConfig.endpoint('/api/auth/reset-password'),
      body: {
        'email': email.trim(),
        'token': token.trim(),
        'newPassword': newPassword,
      },
      maxRetries: 0,
    );
    final data = _decodeSuccessMap(response);
    if (data['confirmed'] != true) {
      throw const ApiException('Database did not confirm password reset.');
    }
    return data;
  }

  void dispose() {
    _client.close();
  }
}
