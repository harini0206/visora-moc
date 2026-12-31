import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../models/pending_sync_action.dart';

class SyncQueueService {
  static const _queueKey = 'visora_pending_sync_v1';

  Future<List<PendingSyncAction>> loadQueue() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_queueKey);
    if (raw == null || raw.isEmpty) return [];

    try {
      final decoded = jsonDecode(raw) as List<dynamic>;
      return decoded
          .whereType<Map<String, dynamic>>()
          .map(PendingSyncAction.fromJson)
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> saveQueue(List<PendingSyncAction> items) async {
    final prefs = await SharedPreferences.getInstance();
    final encoded = jsonEncode(items.map((e) => e.toJson()).toList());
    await prefs.setString(_queueKey, encoded);
  }
}
