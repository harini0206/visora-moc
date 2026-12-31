import 'dart:math';

import 'package:flutter/foundation.dart';

import '../models/visitor_entry.dart';
import '../services/visitor_storage_service.dart';

class VisitorProvider extends ChangeNotifier {
  VisitorProvider({VisitorStorageService? storage})
      : _storage = storage ?? VisitorStorageService();

  final VisitorStorageService _storage;
  final List<VisitorEntry> _visitors = [];
  bool _isLoading = true;
  String _searchQuery = '';
  VisitorStatus? _statusFilter;

  bool get isLoading => _isLoading;
  String get searchQuery => _searchQuery;
  VisitorStatus? get statusFilter => _statusFilter;

  List<VisitorEntry> get allVisitors => List.unmodifiable(_visitors);

  List<VisitorEntry> get activeInsideVisitors => _visitors
      .where((v) => v.status == VisitorStatus.checkedIn)
      .toList();

  List<VisitorEntry> get filteredVisitors {
    final q = _searchQuery.trim().toLowerCase();
    return _visitors.where((v) {
      final matchesStatus = _statusFilter == null || v.status == _statusFilter;
      if (!matchesStatus) return false;
      if (q.isEmpty) return true;
      return v.visitorName.toLowerCase().contains(q) ||
          v.flatNumber.toLowerCase().contains(q) ||
          v.phone.toLowerCase().contains(q) ||
          v.passCode.toLowerCase().contains(q);
    }).toList();
  }

  int get insideCount =>
      _visitors.where((v) => v.status == VisitorStatus.checkedIn).length;
  int get expectedCount =>
      _visitors.where((v) => v.status == VisitorStatus.expected).length;
  int get checkedOutCount =>
      _visitors.where((v) => v.status == VisitorStatus.checkedOut).length;

  Future<void> init() async {
    _isLoading = true;
    notifyListeners();
    final loaded = await _storage.loadVisitors();
    _visitors
      ..clear()
      ..addAll(loaded);
    _isLoading = false;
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

  Future<VisitorEntry> addVisitor({
    required String visitorName,
    required String phone,
    required String flatNumber,
    required VisitorPurpose purpose,
    required bool checkInNow,
    String vehicleNumber = '',
  }) async {
    final now = DateTime.now();
    final code = 1000 + Random().nextInt(9000);
    final entry = VisitorEntry(
      id: now.microsecondsSinceEpoch.toString(),
      visitorName: visitorName.trim(),
      phone: phone.trim(),
      flatNumber: flatNumber.trim().toUpperCase(),
      purpose: purpose,
      status: checkInNow ? VisitorStatus.checkedIn : VisitorStatus.expected,
      passCode: 'VIS-$code',
      createdAt: now,
      vehicleNumber: vehicleNumber.trim().toUpperCase(),
      checkInTime: checkInNow ? now : null,
    );

    _visitors.insert(0, entry);
    notifyListeners();
    await _storage.saveVisitors(_visitors);
    return entry;
  }

  Future<void> checkInVisitor(String id) async {
    final index = _visitors.indexWhere((v) => v.id == id);
    if (index == -1) return;
    _visitors[index] = _visitors[index].copyWith(
      status: VisitorStatus.checkedIn,
      checkInTime: DateTime.now(),
    );
    notifyListeners();
    await _storage.saveVisitors(_visitors);
  }

  Future<void> checkOutVisitor(String id) async {
    final index = _visitors.indexWhere((v) => v.id == id);
    if (index == -1) return;
    _visitors[index] = _visitors[index].copyWith(
      status: VisitorStatus.checkedOut,
      checkOutTime: DateTime.now(),
    );
    notifyListeners();
    await _storage.saveVisitors(_visitors);
  }

  Future<void> deleteVisitor(String id) async {
    _visitors.removeWhere((v) => v.id == id);
    notifyListeners();
    await _storage.saveVisitors(_visitors);
  }
}
