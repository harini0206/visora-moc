import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';

import '../core/api_config.dart';
import '../models/app_notification.dart';
import '../models/feedback_entry.dart';
import '../models/parking_slot.dart';
import '../models/pending_sync_action.dart';
import '../models/security_models.dart';
import '../models/sos_alert.dart';
import '../models/user_session.dart';
import '../models/visitor_entry.dart';
import '../models/visitor_report.dart';
import '../services/api_client.dart';
import '../services/notification_service.dart';
import '../services/sync_queue_service.dart';
import '../services/visitor_storage_service.dart';

class VisitorProvider extends ChangeNotifier {
  VisitorProvider({
    VisitorStorageService? storage,
    VisoraApiClient? apiClient,
    NotificationService? notificationService,
    SyncQueueService? syncQueueService,
    this.useRemoteBackend = false,
  })  : _storage = storage ?? VisitorStorageService(),
        _apiClient = apiClient ?? VisoraApiClient(),
        _notificationService = notificationService ?? NotificationService(),
        _syncQueueService = syncQueueService ?? SyncQueueService();

  final VisitorStorageService _storage;
  final VisoraApiClient _apiClient;
  final NotificationService _notificationService;
  final SyncQueueService _syncQueueService;
  final bool useRemoteBackend;

  final List<VisitorEntry> _visitors = [];
  final List<AppNotification> _notifications = [];
  final List<SecurityAuditLog> _securityLogs = [];
  final List<SuspiciousActivityReport> _suspiciousReports = [];
  final List<FeedbackEntry> _feedbackEntries = [];
  final List<SosAlert> _sosAlerts = [];
  final List<ParkingSlot> _parkingSlots = ParkingSlot.defaultSeeds();
  final List<PendingSyncAction> _pendingSyncQueue = [];
  NetworkConnectionState _connectionState = NetworkConnectionState.online;
  Timer? _monitorTimer;
  String? _lastSyncMessage;
  String? _lastNotificationStatus;
  bool _isLoading = true;
  bool _isTestingConnection = false;
  String? _lastError;
  BackendHealthResult? _lastHealthResult;
  DashboardSummary? _remoteSummary;
  String _searchQuery = '';
  VisitorStatus? _statusFilter;
  DateTime? _fromDateFilter;
  DateTime? _toDateFilter;
  UserSession? _session;
  UserRole _previewRole = UserRole.admin;

  UserSession? get currentSession => _session;
  UserRole get activeRole => _session?.role ?? _previewRole;

  void setSession(UserSession? session) {
    _session = session;
    notifyListeners();
  }

  void setPreviewRole(UserRole role) {
    _previewRole = role;
    notifyListeners();
  }

  bool get isLoading => _isLoading;
  bool get isTestingConnection => _isTestingConnection;
  String? get lastError => _lastError;
  BackendHealthResult? get lastHealthResult => _lastHealthResult;
  String get searchQuery => _searchQuery;
  VisitorStatus? get statusFilter => _statusFilter;
  DateTime? get fromDateFilter => _fromDateFilter;
  DateTime? get toDateFilter => _toDateFilter;

  List<VisitorEntry> get allVisitors => List.unmodifiable(_visitors);
  List<AppNotification> get notifications => List.unmodifiable(_notifications);
  List<SecurityAuditLog> get securityLogs => List.unmodifiable(_securityLogs);
  List<SuspiciousActivityReport> get suspiciousReports => List.unmodifiable(_suspiciousReports);
  List<FeedbackEntry> get feedbackEntries => List.unmodifiable(_feedbackEntries);
  List<SosAlert> get sosAlerts => List.unmodifiable(_sosAlerts);
  List<ParkingSlot> get parkingSlots => List.unmodifiable(_parkingSlots);
  List<PendingSyncAction> get pendingSyncActions => List.unmodifiable(_pendingSyncQueue);
  int get pendingSyncCount => _pendingSyncQueue.length;
  NetworkConnectionState get connectionState => _connectionState;
  bool get isOffline => _connectionState == NetworkConnectionState.offline;
  String? get lastSyncMessage => _lastSyncMessage;

  void startNetworkMonitoring({Duration interval = const Duration(seconds: 20)}) {
    _monitorTimer?.cancel();
    _monitorTimer = Timer.periodic(interval, (_) {
      if (useRemoteBackend && (isOffline || _pendingSyncQueue.isNotEmpty)) {
        checkConnectivityAndSync();
      }
    });
  }

  Future<void> _enqueueSyncAction(SyncActionType type, Map<String, dynamic> payload) async {
    final action = PendingSyncAction(
      id: 'sync-${DateTime.now().microsecondsSinceEpoch}-${_pendingSyncQueue.length}',
      type: type,
      payload: payload,
      createdAt: DateTime.now(),
    );
    _pendingSyncQueue.add(action);
    await _syncQueueService.saveQueue(_pendingSyncQueue);
    notifyListeners();
  }

  Future<bool> checkConnectivityAndSync() async {
    _connectionState = NetworkConnectionState.reconnecting;
    notifyListeners();

    final health = await _apiClient.testConnection();
    _lastHealthResult = health;

    if (!health.ok) {
      _connectionState = NetworkConnectionState.offline;
      _lastError = health.message;
      _lastSyncMessage = 'Offline: ${health.message}';
      notifyListeners();
      return false;
    }

    _lastError = null;
    if (_pendingSyncQueue.isEmpty) {
      _connectionState = NetworkConnectionState.online;
      _lastSyncMessage = 'Connected (${health.latencyMs ?? 0} ms)';
      await refreshDashboard();
      notifyListeners();
      return true;
    }

    _connectionState = NetworkConnectionState.syncing;
    notifyListeners();

    int syncedCount = 0;
    while (_pendingSyncQueue.isNotEmpty) {
      final action = _pendingSyncQueue.first;
      try {
        await _replaySyncAction(action);
        _pendingSyncQueue.removeAt(0);
        syncedCount += 1;
        await _syncQueueService.saveQueue(_pendingSyncQueue);
      } on ApiException catch (e) {
        if (e.isRetryable || e.statusCode == 503) {
          _pendingSyncQueue[0] = action.copyWith(
            attempts: action.attempts + 1,
            lastError: e.message,
          );
          await _syncQueueService.saveQueue(_pendingSyncQueue);
          _connectionState = NetworkConnectionState.offline;
          _lastError = e.message;
          _lastSyncMessage = 'Sync paused ($syncedCount synced): ${e.message}';
          notifyListeners();
          return false;
        }
        // Non-retryable validation/conflict error: drop and record message so queue doesn't wedge
        _pendingSyncQueue.removeAt(0);
        await _syncQueueService.saveQueue(_pendingSyncQueue);
        _lastSyncMessage = 'Skipped conflicted item: ${e.message}';
      }
    }

    _connectionState = NetworkConnectionState.online;
    _lastSyncMessage = 'Synchronized $syncedCount pending change(s).';
    await refreshDashboard();
    notifyListeners();
    return true;
  }

  Future<void> _replaySyncAction(PendingSyncAction action) async {
    final p = action.payload;
    switch (action.type) {
      case SyncActionType.createVisitor:
        await _apiClient.createVisitor(
          visitorName: p['visitorName'] as String? ?? '',
          phone: p['phone'] as String? ?? '',
          flatNumber: p['flatNumber'] as String? ?? '',
          residentName: p['residentName'] as String? ?? '',
          purpose: VisitorPurpose.fromString(p['purpose'] as String? ?? 'guest'),
          checkInNow: p['checkInNow'] == true,
          entryDate: DateTime.tryParse(p['entryDate'] as String? ?? '') ?? DateTime.now(),
          vehicleNumber: p['vehicleNumber'] as String? ?? '',
          notes: p['notes'] as String? ?? '',
        );
      case SyncActionType.approveVisitor:
        await _apiClient.approveVisitor(
          p['id'] as String? ?? '',
          remarks: p['remarks'] as String? ?? '',
        );
      case SyncActionType.rejectVisitor:
        await _apiClient.rejectVisitor(
          p['id'] as String? ?? '',
          remarks: p['remarks'] as String? ?? '',
        );
      case SyncActionType.checkInVisitor:
        await _apiClient.checkInVisitor(p['id'] as String? ?? '');
      case SyncActionType.checkOutVisitor:
        await _apiClient.checkOutVisitor(p['id'] as String? ?? '');
      case SyncActionType.updateParkingSlot:
        await _apiClient.updateParkingSlot(
          slotId: p['slotId'] as String? ?? '',
          status: ParkingStatus.fromApi(p['status'] as String?),
          vehicleNumber: p['vehicleNumber'] as String? ?? '',
          assignedFlat: p['assignedFlat'] as String? ?? '',
          notes: p['notes'] as String? ?? '',
        );
    }
  }
  int get availableParkingCount =>
      _parkingSlots.where((s) => s.status == ParkingStatus.available).length;
  int get occupiedParkingCount =>
      _parkingSlots.where((s) => s.status == ParkingStatus.occupied).length;
  int get reservedParkingCount =>
      _parkingSlots.where((s) => s.status == ParkingStatus.reserved).length;
  int get unreadNotificationCount => _notifications.where((n) => !n.read).length;

  VisitorReport buildVisitorReport({
    ReportPeriod period = ReportPeriod.daily,
    String query = '',
  }) {
    return VisitorReport.fromEntries(_visitors, period: period, query: query);
  }

  Future<void> refreshParkingSlots() async {
    if (!useRemoteBackend) return;
    final slots = await _apiClient.fetchParkingSlots();
    _parkingSlots
      ..clear()
      ..addAll(slots);
    notifyListeners();
  }

  Future<ParkingSlot> updateParkingSlot({
    required String slotId,
    required ParkingStatus status,
    String vehicleNumber = '',
    String assignedFlat = '',
    String notes = '',
  }) async {
    if (useRemoteBackend) {
      final updated = await _apiClient.updateParkingSlot(
        slotId: slotId,
        status: status,
        vehicleNumber: vehicleNumber,
        assignedFlat: assignedFlat,
        notes: notes,
      );
      final idx = _parkingSlots.indexWhere((s) => s.slotId == slotId);
      if (idx != -1) _parkingSlots[idx] = updated;
      notifyListeners();
      return updated;
    }

    final idx = _parkingSlots.indexWhere((s) => s.slotId == slotId);
    if (idx == -1) {
      throw const ApiException('Parking slot not found.');
    }
    final updated = _parkingSlots[idx].copyWith(
      status: status,
      vehicleNumber: status == ParkingStatus.available ? '' : vehicleNumber.trim().toUpperCase(),
      assignedFlat: status == ParkingStatus.available ? '' : assignedFlat.trim().toUpperCase(),
      notes: notes.trim(),
      updatedBy: _actorIdentity,
      updatedAt: DateTime.now(),
    );
    _parkingSlots[idx] = updated;
    notifyListeners();
    return updated;
  }

  Future<SosAlert> triggerSosAlert({
    required SosType type,
    required bool confirmedByUser,
    String message = '',
    String flatNumber = '',
  }) async {
    if (!confirmedByUser) {
      throw const ApiException('Explicit user confirmation is required to send an SOS alert.');
    }

    if (useRemoteBackend) {
      final created = await _apiClient.triggerSosAlert(
        type: type,
        confirmedByUser: confirmedByUser,
        message: message,
        flatNumber: flatNumber,
      );
      _sosAlerts.insert(0, created);
      notifyListeners();
      return created;
    }

    final alert = SosAlert(
      id: 'sos-${DateTime.now().microsecondsSinceEpoch}',
      type: type,
      status: SosStatus.active,
      triggeredBy: _actorIdentity,
      createdAt: DateTime.now(),
      message: message.trim(),
      flatNumber: flatNumber.trim().toUpperCase(),
    );
    _sosAlerts.insert(0, alert);
    _recordSecurityAudit(
      action: 'sos_triggered',
      flatNumber: alert.flatNumber,
      details: 'SOS [${type.label}] ${alert.message}',
    );
    notifyListeners();
    return alert;
  }

  Future<SosAlert> updateSosStatus({
    required String id,
    required SosStatus status,
    String responderNotes = '',
  }) async {
    if (!activeRole.canCheckInOut) {
      throw const ApiException('Access denied: only security guards or admins can update SOS status.');
    }

    if (useRemoteBackend) {
      final updated = await _apiClient.updateSosStatus(
        id: id,
        status: status,
        responderNotes: responderNotes,
      );
      final idx = _sosAlerts.indexWhere((a) => a.id == id);
      if (idx != -1) _sosAlerts[idx] = updated;
      notifyListeners();
      return updated;
    }

    final idx = _sosAlerts.indexWhere((a) => a.id == id);
    if (idx == -1) {
      throw const ApiException('SOS alert not found.');
    }
    final updated = _sosAlerts[idx].copyWith(
      status: status,
      responderNotes: responderNotes.trim(),
      respondedBy: _actorIdentity,
    );
    _sosAlerts[idx] = updated;
    notifyListeners();
    return updated;
  }

  Future<FeedbackEntry> submitFeedback({
    required FeedbackCategory category,
    required String title,
    required String description,
    String flatNumber = '',
  }) async {
    final cleanTitle = title.trim();
    final cleanDesc = description.trim();
    if (cleanTitle.length < 3) {
      throw const ApiException('Title must be at least 3 characters.');
    }
    if (cleanDesc.length < 5) {
      throw const ApiException('Description must be at least 5 characters.');
    }

    if (useRemoteBackend) {
      final created = await _apiClient.submitFeedback(
        category: category,
        title: cleanTitle,
        description: cleanDesc,
        flatNumber: flatNumber,
      );
      _feedbackEntries.insert(0, created);
      notifyListeners();
      return created;
    }

    final entry = FeedbackEntry(
      id: 'fb-${DateTime.now().microsecondsSinceEpoch}',
      category: category,
      title: cleanTitle,
      description: cleanDesc,
      status: FeedbackStatus.open,
      submittedBy: _actorIdentity,
      createdAt: DateTime.now(),
      flatNumber: flatNumber.trim().toUpperCase(),
    );
    _feedbackEntries.insert(0, entry);
    notifyListeners();
    return entry;
  }

  Future<FeedbackEntry> respondToFeedback({
    required String id,
    required FeedbackStatus status,
    required String adminResponse,
  }) async {
    if (!activeRole.canAccessAdminPanel) {
      throw const ApiException('Access denied: only administrators can respond and update progress.');
    }
    final cleanResp = adminResponse.trim();
    if (cleanResp.length < 2) {
      throw const ApiException('Response message is required.');
    }

    if (useRemoteBackend) {
      final updated = await _apiClient.respondToFeedback(
        id: id,
        status: status,
        adminResponse: cleanResp,
      );
      final idx = _feedbackEntries.indexWhere((f) => f.id == id);
      if (idx != -1) _feedbackEntries[idx] = updated;
      notifyListeners();
      return updated;
    }

    final idx = _feedbackEntries.indexWhere((f) => f.id == id);
    if (idx == -1) {
      throw const ApiException('Complaint/feedback record not found.');
    }
    final updated = _feedbackEntries[idx].copyWith(
      status: status,
      adminResponse: cleanResp,
      respondedBy: _actorIdentity,
      respondedAt: DateTime.now(),
    );
    _feedbackEntries[idx] = updated;
    notifyListeners();
    return updated;
  }

  String get _actorIdentity =>
      _session?.email ?? _session?.name ?? '${activeRole.label} (Gate Desk)';

  void _recordSecurityAudit({
    required String action,
    String visitorId = '',
    String visitorName = '',
    String flatNumber = '',
    String details = '',
  }) {
    final now = DateTime.now();
    _securityLogs.insert(
      0,
      SecurityAuditLog(
        id: 'sec-${now.microsecondsSinceEpoch}',
        action: action,
        performedBy: _actorIdentity,
        performedByRole: activeRole.apiValue,
        timestamp: now,
        visitorId: visitorId,
        visitorName: visitorName,
        flatNumber: flatNumber,
        details: details,
      ),
    );
  }

  Future<VisitorEntry> verifyVisitorPass(String rawPassCode) async {
    if (!activeRole.canCheckInOut) {
      throw const ApiException('Access denied: only security guards or admins can verify passes.');
    }
    final code = rawPassCode.trim().toUpperCase();
    if (code.isEmpty) {
      throw const ApiException('Enter a gate pass code (e.g. VIS-4821).');
    }

    if (useRemoteBackend) {
      final verified = await _apiClient.verifyVisitorGate(passCode: code);
      await refreshSecurityData();
      return verified;
    }

    final idx = _visitors.indexWhere((v) => v.passCode.toUpperCase() == code);
    if (idx == -1) {
      throw const ApiException('Visitor pass not found for verification.');
    }
    final target = _visitors[idx];
    _recordSecurityAudit(
      action: 'visitor_verified',
      visitorId: target.id,
      visitorName: target.visitorName,
      flatNumber: target.flatNumber,
      details: 'Verified ${target.passCode} (${target.status.label})',
    );
    notifyListeners();
    return target;
  }

  Future<SuspiciousActivityReport> reportSuspiciousActivity({
    required String title,
    required String description,
    required IncidentSeverity severity,
    String flatNumber = '',
    String visitorId = '',
  }) async {
    if (!activeRole.canCheckInOut) {
      throw const ApiException('Access denied: only security guards or admins can report incidents.');
    }
    final cleanTitle = title.trim();
    final cleanDesc = description.trim();
    if (cleanTitle.length < 3) {
      throw const ApiException('Incident title must be at least 3 characters.');
    }
    if (cleanDesc.length < 5) {
      throw const ApiException('Incident description must be at least 5 characters.');
    }

    if (useRemoteBackend) {
      final created = await _apiClient.reportSuspiciousActivity(
        title: cleanTitle,
        description: cleanDesc,
        severity: severity,
        flatNumber: flatNumber,
        visitorId: visitorId,
      );
      await refreshSecurityData();
      return created;
    }

    final now = DateTime.now();
    final report = SuspiciousActivityReport(
      id: 'rep-${now.microsecondsSinceEpoch}',
      title: cleanTitle,
      description: cleanDesc,
      severity: severity,
      reportedBy: _actorIdentity,
      reportedByRole: activeRole.apiValue,
      createdAt: now,
      flatNumber: flatNumber.trim().toUpperCase(),
      visitorId: visitorId,
    );
    _suspiciousReports.insert(0, report);
    _recordSecurityAudit(
      action: 'suspicious_report',
      visitorId: visitorId,
      flatNumber: report.flatNumber,
      details: '[${severity.label.toUpperCase()}] $cleanTitle',
    );
    notifyListeners();
    return report;
  }

  Future<void> refreshSecurityData() async {
    if (!useRemoteBackend) return;
    try {
      final results = await Future.wait<Object>([
        _apiClient.fetchSecurityLogs(),
        _apiClient.fetchSuspiciousReports(),
      ]);
      _securityLogs
        ..clear()
        ..addAll(results[0] as List<SecurityAuditLog>);
      _suspiciousReports
        ..clear()
        ..addAll(results[1] as List<SuspiciousActivityReport>);
      notifyListeners();
    } on ApiException catch (e) {
      _lastError = e.message;
      notifyListeners();
    }
  }
  NotificationPermissionState get notificationPermission => _notificationService.permission;
  String? get lastNotificationStatus => _lastNotificationStatus;

  Future<NotificationPermissionState> requestNotificationPermission({
    bool simulateDenied = false,
  }) async {
    final state = await _notificationService.requestPermission(simulateDenied: simulateDenied);
    _lastNotificationStatus = state == NotificationPermissionState.granted
        ? 'Notifications enabled.'
        : 'Notifications ${state.label.toLowerCase()}. Alerts will be logged in-app safely.';
    notifyListeners();
    return state;
  }

  void _emitNotification({
    required NotificationType type,
    required String title,
    required String message,
    String visitorId = '',
    String flatNumber = '',
  }) {
    final notif = _notificationService.dispatchSafe(
      type: type,
      title: title,
      message: message,
      visitorId: visitorId,
      flatNumber: flatNumber,
    );
    _notifications.insert(0, notif);
    _lastNotificationStatus = notif.status == NotificationDeliveryStatus.delivered
        ? '${notif.title}: ${notif.status.label}'
        : (notif.error ?? notif.status.label);
  }

  Future<void> markNotificationRead(String id) async {
    final idx = _notifications.indexWhere((n) => n.id == id);
    if (idx != -1) {
      _notifications[idx] = _notifications[idx].copyWith(read: true);
      notifyListeners();
    }
    if (useRemoteBackend) {
      try {
        await _apiClient.markNotificationRead(id);
      } on ApiException catch (e) {
        _lastNotificationStatus = 'Could not sync read status: ${e.message}';
        notifyListeners();
      }
    }
  }

  Future<void> refreshNotifications() async {
    if (!useRemoteBackend) return;
    try {
      final remote = await _apiClient.fetchNotifications();
      _notifications
        ..clear()
        ..addAll(remote);
      _lastNotificationStatus = 'Notifications synced from backend.';
      notifyListeners();
    } on ApiException catch (e) {
      _lastNotificationStatus = 'Notification sync failed: ${e.message}';
      notifyListeners();
    }
  }

  List<VisitorEntry> get activeInsideVisitors => _visitors
      .where((v) => v.status == VisitorStatus.checkedIn)
      .toList();

  List<VisitorEntry> get pendingApprovalVisitors => _visitors
      .where((v) => v.status == VisitorStatus.expected)
      .toList();

  List<VisitorEntry> get filteredVisitors {
    final q = _searchQuery.trim().toLowerCase();
    final fromStart = _fromDateFilter != null
        ? DateTime(_fromDateFilter!.year, _fromDateFilter!.month, _fromDateFilter!.day)
        : null;
    final toEnd = _toDateFilter != null
        ? DateTime(_toDateFilter!.year, _toDateFilter!.month, _toDateFilter!.day, 23, 59, 59, 999)
        : null;

    return _visitors.where((v) {
      final matchesStatus = _statusFilter == null || v.status == _statusFilter;
      if (!matchesStatus) return false;

      if (fromStart != null || toEnd != null) {
        final target = v.entryDate ?? v.createdAt;
        if (fromStart != null && target.isBefore(fromStart)) return false;
        if (toEnd != null && target.isAfter(toEnd)) return false;
      }

      if (q.isEmpty) return true;
      return v.visitorName.toLowerCase().contains(q) ||
          v.flatNumber.toLowerCase().contains(q) ||
          v.residentName.toLowerCase().contains(q) ||
          v.phone.toLowerCase().contains(q) ||
          v.passCode.toLowerCase().contains(q) ||
          v.purpose.label.toLowerCase().contains(q);
    }).toList();
  }

  int get totalCount => _remoteSummary?.totalVisitors ?? _visitors.length;
  int get insideCount =>
      _remoteSummary?.currentlyInside ??
      _visitors.where((v) => v.status == VisitorStatus.checkedIn).length;
  int get expectedCount =>
      _remoteSummary?.pendingApprovals ??
      _visitors.where((v) => v.status == VisitorStatus.expected).length;
  int get pendingApprovalCount => expectedCount;
  int get checkedOutCount =>
      _remoteSummary?.checkedOut ??
      _visitors.where((v) => v.status == VisitorStatus.checkedOut).length;
  DashboardSummary? get remoteSummary => _remoteSummary;

  Future<void> init() async {
    _isLoading = true;
    _lastError = null;
    notifyListeners();

    await ApiConfig.loadSavedBaseUrl();
    _pendingSyncQueue
      ..clear()
      ..addAll(await _syncQueueService.loadQueue());

    if (useRemoteBackend) {
      await refreshDashboard();
      if (_visitors.isNotEmpty || _remoteSummary != null) {
        _isLoading = false;
        notifyListeners();
        return;
      }
    }

    final loaded = await _storage.loadVisitors();
    _visitors
      ..clear()
      ..addAll(loaded);
    _isLoading = false;
    notifyListeners();
  }

  Future<void> refreshDashboard() async {
    if (!useRemoteBackend) {
      notifyListeners();
      return;
    }
    try {
      final results = await Future.wait<Object>([
        _apiClient.fetchVisitors(),
        _apiClient.fetchDashboardSummary(),
      ]);
      final remote = results[0] as List<VisitorEntry>;
      final summary = results[1] as DashboardSummary;
      _visitors
        ..clear()
        ..addAll(remote);
      _remoteSummary = summary;
      _connectionState = NetworkConnectionState.online;
      _lastError = null;
      await _storage.saveVisitors(_visitors);
      notifyListeners();
    } on ApiException catch (e) {
      if (e.isRetryable || e.statusCode == 503) {
        _connectionState = NetworkConnectionState.offline;
      }
      _lastError = e.message;
      notifyListeners();
    }
  }

  Future<BackendHealthResult> testBackendConnection() async {
    _isTestingConnection = true;
    _lastError = null;
    notifyListeners();

    final result = await _apiClient.testConnection();
    _lastHealthResult = result;
    if (!result.ok) {
      _lastError = result.message;
    }
    _isTestingConnection = false;
    notifyListeners();
    return result;
  }

  Future<void> updateBackendUrl(String url) async {
    await ApiConfig.setBaseUrl(url);
    _lastHealthResult = null;
    _lastError = null;
    notifyListeners();
  }

  void setSearchQuery(String query) {
    _searchQuery = query;
    notifyListeners();
  }

  void setStatusFilter(VisitorStatus? status) {
    _statusFilter = status;
    notifyListeners();
  }

  void setDateRangeFilter({DateTime? from, DateTime? to}) {
    _fromDateFilter = from;
    _toDateFilter = to;
    notifyListeners();
  }

  void clearFilters() {
    _searchQuery = '';
    _statusFilter = null;
    _fromDateFilter = null;
    _toDateFilter = null;
    notifyListeners();
  }

  Future<VisitorEntry> addVisitor({
    required String visitorName,
    required String phone,
    required String flatNumber,
    required VisitorPurpose purpose,
    required bool checkInNow,
    String residentName = '',
    DateTime? entryDate,
    String vehicleNumber = '',
    String notes = '',
  }) async {
    _lastError = null;
    final resolvedEntryDate = entryDate ?? DateTime.now();

    if (useRemoteBackend) {
      try {
        final created = await _apiClient.createVisitor(
          visitorName: visitorName,
          phone: phone,
          flatNumber: flatNumber,
          residentName: residentName,
          purpose: purpose,
          checkInNow: checkInNow,
          entryDate: resolvedEntryDate,
          vehicleNumber: vehicleNumber,
          notes: notes,
        );
        _visitors.insert(0, created);
        await _storage.saveVisitors(_visitors);
        await refreshDashboard();
        return created;
      } on ApiException catch (e) {
        if (!e.isRetryable && e.statusCode != 503) {
          _lastError = e.message;
          notifyListeners();
          rethrow;
        }
        _connectionState = NetworkConnectionState.offline;
        _lastError = e.message;
        await _enqueueSyncAction(SyncActionType.createVisitor, {
          'visitorName': visitorName.trim(),
          'phone': phone.trim(),
          'flatNumber': flatNumber.trim().toUpperCase(),
          'residentName': residentName.trim(),
          'purpose': purpose.name,
          'checkInNow': checkInNow,
          'entryDate': resolvedEntryDate.toIso8601String(),
          'vehicleNumber': vehicleNumber.trim().toUpperCase(),
          'notes': notes.trim(),
        });
      }
    }

    final now = DateTime.now();
    final code = 1000 + Random().nextInt(9000);
    final entry = VisitorEntry(
      id: now.microsecondsSinceEpoch.toString(),
      visitorName: visitorName.trim(),
      phone: phone.trim(),
      flatNumber: flatNumber.trim().toUpperCase(),
      residentName: residentName.trim(),
      purpose: purpose,
      status: checkInNow ? VisitorStatus.checkedIn : VisitorStatus.expected,
      passCode: 'VIS-$code',
      createdAt: now,
      entryDate: resolvedEntryDate,
      vehicleNumber: vehicleNumber.trim().toUpperCase(),
      notes: notes.trim(),
      checkInTime: checkInNow ? now : null,
    );

    _visitors.insert(0, entry);
    _emitNotification(
      type: NotificationType.visitorRequest,
      title: 'New Visitor Request',
      message: '${entry.visitorName} (${entry.purpose.label}) for Flat ${entry.flatNumber}',
      visitorId: entry.id,
      flatNumber: entry.flatNumber,
    );
    notifyListeners();
    await _storage.saveVisitors(_visitors);
    return entry;
  }

  Future<void> approveVisitor(String id, {String remarks = ''}) async {
    _lastError = null;
    if (useRemoteBackend) {
      try {
        final updated = await _apiClient.approveVisitor(id, remarks: remarks);
        final index = _visitors.indexWhere((v) => v.id == id);
        if (index != -1) _visitors[index] = updated;
        await _storage.saveVisitors(_visitors);
        await refreshDashboard();
        return;
      } on ApiException catch (e) {
        _lastError = e.message;
        notifyListeners();
        rethrow;
      }
    }

    final index = _visitors.indexWhere((v) => v.id == id);
    if (index == -1) return;
    final now = DateTime.now();
    final randHex = (100000 + Random().nextInt(899999)).toRadixString(16).toUpperCase();
    final token = 'VISQR-$randHex-${now.microsecondsSinceEpoch.toString().substring(8)}';
    _visitors[index] = _visitors[index].copyWith(
      status: VisitorStatus.approved,
      approvalRemarks: remarks.trim(),
      decidedAt: now,
      qrToken: token,
      qrExpiresAt: now.add(const Duration(hours: 24)),
      qrUsed: false,
    );
    _emitNotification(
      type: NotificationType.visitorApproved,
      title: 'Visitor Approved',
      message: '${_visitors[index].visitorName} (Flat ${_visitors[index].flatNumber}) was approved.',
      visitorId: _visitors[index].id,
      flatNumber: _visitors[index].flatNumber,
    );
    notifyListeners();
    await _storage.saveVisitors(_visitors);
  }

  Future<VisitorEntry> verifyQrPass(String rawToken) async {
    _lastError = null;
    final qrToken = rawToken.trim().toUpperCase();
    if (qrToken.isEmpty) {
      throw const ApiException('QR pass token is required.');
    }

    if (useRemoteBackend) {
      try {
        final updated = await _apiClient.verifyQrPass(qrToken);
        final index = _visitors.indexWhere((v) => v.id == updated.id);
        if (index != -1) _visitors[index] = updated;
        await _storage.saveVisitors(_visitors);
        await refreshDashboard();
        return updated;
      } on ApiException catch (e) {
        _lastError = e.message;
        notifyListeners();
        rethrow;
      }
    }

    final index = _visitors.indexWhere((v) => v.qrToken.toUpperCase() == qrToken);
    if (index == -1) {
      throw const ApiException('Invalid QR pass: no matching visitor pass found.');
    }
    final current = _visitors[index];
    if (current.status == VisitorStatus.rejected) {
      throw const ApiException('Rejected visitor QR pass cannot be accepted.');
    }
    if (current.qrUsed ||
        current.status == VisitorStatus.checkedIn ||
        current.status == VisitorStatus.checkedOut) {
      throw const ApiException('Duplicate QR scan rejected: this QR pass has already been used.');
    }
    if (current.qrExpiresAt == null || DateTime.now().isAfter(current.qrExpiresAt!)) {
      throw const ApiException('Expired QR pass: this pass is no longer valid.');
    }

    final now = DateTime.now();
    final updated = current.copyWith(
      qrUsed: true,
      qrUsedAt: now,
      status: VisitorStatus.checkedIn,
      checkInTime: now,
    );
    _visitors[index] = updated;
    _recordSecurityAudit(
      action: 'qr_verified_checkin',
      visitorId: updated.id,
      visitorName: updated.visitorName,
      flatNumber: updated.flatNumber,
      details: 'QR verified: ${updated.qrToken}',
    );
    notifyListeners();
    await _storage.saveVisitors(_visitors);
    return updated;
  }

  Future<void> rejectVisitor(String id, {String remarks = ''}) async {
    _lastError = null;
    if (useRemoteBackend) {
      try {
        final updated = await _apiClient.rejectVisitor(id, remarks: remarks);
        final index = _visitors.indexWhere((v) => v.id == id);
        if (index != -1) _visitors[index] = updated;
        await _storage.saveVisitors(_visitors);
        await refreshDashboard();
        return;
      } on ApiException catch (e) {
        _lastError = e.message;
        notifyListeners();
        rethrow;
      }
    }

    final index = _visitors.indexWhere((v) => v.id == id);
    if (index == -1) return;
    _visitors[index] = _visitors[index].copyWith(
      status: VisitorStatus.rejected,
      approvalRemarks: remarks.trim(),
      decidedAt: DateTime.now(),
    );
    _emitNotification(
      type: NotificationType.visitorRejected,
      title: 'Visitor Rejected',
      message: '${_visitors[index].visitorName} (Flat ${_visitors[index].flatNumber}) was rejected.',
      visitorId: _visitors[index].id,
      flatNumber: _visitors[index].flatNumber,
    );
    notifyListeners();
    await _storage.saveVisitors(_visitors);
  }

  Future<void> checkInVisitor(String id) async {
    _lastError = null;
    if (useRemoteBackend) {
      try {
        final updated = await _apiClient.checkInVisitor(id);
        final index = _visitors.indexWhere((v) => v.id == id);
        if (index != -1) _visitors[index] = updated;
        await _storage.saveVisitors(_visitors);
        await refreshDashboard();
        return;
      } on ApiException catch (e) {
        _lastError = e.message;
        notifyListeners();
        rethrow;
      }
    }

    final index = _visitors.indexWhere((v) => v.id == id);
    if (index == -1) return;
    final current = _visitors[index];
    if (current.status == VisitorStatus.checkedIn) {
      throw const ApiException('Visitor is already checked in. Duplicate check-in is not allowed.');
    }
    if (current.status == VisitorStatus.checkedOut) {
      throw const ApiException('Visitor has already checked out.');
    }
    if (current.status == VisitorStatus.rejected) {
      throw const ApiException('Rejected visitor requests cannot be checked in.');
    }

    _visitors[index] = current.copyWith(
      status: VisitorStatus.checkedIn,
      checkInTime: DateTime.now(),
    );
    _recordSecurityAudit(
      action: 'gate_checkin',
      visitorId: current.id,
      visitorName: current.visitorName,
      flatNumber: current.flatNumber,
      details: 'Checked in (${current.passCode})',
    );
    notifyListeners();
    await _storage.saveVisitors(_visitors);
  }

  Future<void> checkOutVisitor(String id) async {
    _lastError = null;
    if (useRemoteBackend) {
      try {
        final updated = await _apiClient.checkOutVisitor(id);
        final index = _visitors.indexWhere((v) => v.id == id);
        if (index != -1) _visitors[index] = updated;
        await _storage.saveVisitors(_visitors);
        await refreshDashboard();
        return;
      } on ApiException catch (e) {
        _lastError = e.message;
        notifyListeners();
        rethrow;
      }
    }

    final index = _visitors.indexWhere((v) => v.id == id);
    if (index == -1) return;
    final current = _visitors[index];
    if (current.status == VisitorStatus.checkedOut) {
      throw const ApiException('Visitor has already checked out.');
    }
    if (current.status != VisitorStatus.checkedIn || current.checkInTime == null) {
      throw const ApiException('Cannot check out a visitor who has not checked in yet.');
    }

    final now = DateTime.now();
    final diffSec = now.difference(current.checkInTime!).inSeconds;
    final safeSeconds = diffSec < 0 ? 0 : diffSec;
    final safeMinutes = (safeSeconds / 60).round();

    _visitors[index] = current.copyWith(
      status: VisitorStatus.checkedOut,
      checkOutTime: now,
      visitDurationSeconds: safeSeconds,
      visitDurationMinutes: safeMinutes,
    );
    _emitNotification(
      type: NotificationType.visitorCheckout,
      title: 'Visitor Checked Out',
      message: '${current.visitorName} checked out from Flat ${current.flatNumber} (${safeMinutes}m).',
      visitorId: current.id,
      flatNumber: current.flatNumber,
    );
    _recordSecurityAudit(
      action: 'gate_checkout',
      visitorId: current.id,
      visitorName: current.visitorName,
      flatNumber: current.flatNumber,
      details: 'Checked out (${safeMinutes}m)',
    );
    notifyListeners();
    await _storage.saveVisitors(_visitors);
  }

  Future<void> deleteVisitor(String id) async {
    _lastError = null;
    if (useRemoteBackend) {
      try {
        await _apiClient.deleteVisitor(id);
      } on ApiException catch (e) {
        _lastError = e.message;
        notifyListeners();
        rethrow;
      }
    }

    _visitors.removeWhere((v) => v.id == id);
    await _storage.saveVisitors(_visitors);
    if (useRemoteBackend) {
      await refreshDashboard();
    } else {
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _monitorTimer?.cancel();
    _apiClient.dispose();
    super.dispose();
  }
}
