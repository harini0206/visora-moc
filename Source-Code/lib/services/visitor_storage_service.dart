import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../models/visitor_entry.dart';

class VisitorStorageService {
  static const _storageKey = 'visora_visitors_v1';

  Future<List<VisitorEntry>> loadVisitors() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_storageKey);
    if (raw == null || raw.isEmpty) {
      final seeded = _defaultSeedVisitors();
      await saveVisitors(seeded);
      return seeded;
    }

    try {
      final decoded = jsonDecode(raw) as List<dynamic>;
      return decoded
          .whereType<Map<String, dynamic>>()
          .map(VisitorEntry.fromJson)
          .toList();
    } catch (_) {
      return _defaultSeedVisitors();
    }
  }

  Future<void> saveVisitors(List<VisitorEntry> entries) async {
    final prefs = await SharedPreferences.getInstance();
    final encoded = jsonEncode(entries.map((e) => e.toJson()).toList());
    await prefs.setString(_storageKey, encoded);
  }

  List<VisitorEntry> _defaultSeedVisitors() {
    final now = DateTime.now();
    return [
      VisitorEntry(
        id: 'seed-1',
        visitorName: 'Aarav Sharma',
        phone: '9876543210',
        flatNumber: 'A-204',
        purpose: VisitorPurpose.guest,
        status: VisitorStatus.checkedIn,
        passCode: 'VIS-4821',
        createdAt: now.subtract(const Duration(hours: 2)),
        checkInTime: now.subtract(const Duration(hours: 1, minutes: 45)),
        vehicleNumber: 'TN 37 AB 4412',
      ),
      VisitorEntry(
        id: 'seed-2',
        visitorName: 'Priya Nair',
        phone: '9845011223',
        flatNumber: 'B-102',
        purpose: VisitorPurpose.delivery,
        status: VisitorStatus.expected,
        passCode: 'VIS-7390',
        createdAt: now.subtract(const Duration(minutes: 35)),
      ),
      VisitorEntry(
        id: 'seed-3',
        visitorName: 'Karthik Electricals',
        phone: '9790123456',
        flatNumber: 'C-305',
        purpose: VisitorPurpose.service,
        status: VisitorStatus.checkedOut,
        passCode: 'VIS-1954',
        createdAt: now.subtract(const Duration(hours: 5)),
        checkInTime: now.subtract(const Duration(hours: 4, minutes: 50)),
        checkOutTime: now.subtract(const Duration(hours: 3, minutes: 20)),
      ),
    ];
  }
}
