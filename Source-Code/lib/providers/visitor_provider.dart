import 'dart:math';

import 'package:flutter/foundation.dart';

import '../core/api_config.dart';
import '../models/user_session.dart';
import '../models/visitor_entry.dart';
import '../services/api_client.dart';
import '../services/visitor_storage_service.dart';

class VisitorProvider extends ChangeNotifier {
  VisitorProvider({
    VisitorStorageService? storage,
    VisoraApiClient? apiClient,
    this.useRemoteBackend = false,
  })  : _storage = storage ?? VisitorStorageService(),
        _apiClient = apiClient ?? VisoraApiClient();

  final VisitorStorageService _storage;
  final VisoraApiClient _apiClient;
  final bool useRemoteBackend;

  final List<VisitorEntry> _visitors = [];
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
      _lastError = null;
      await _storage.saveVisitors(_visitors);
      notifyListeners();
    } on ApiException catch (e) {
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
        _lastError = e.message;
        notifyListeners();
        rethrow;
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
    _apiClient.dispose();
    super.dispose();
  }
}
