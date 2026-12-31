enum NetworkConnectionState {
  online('Online'),
  offline('Offline'),
  reconnecting('Reconnecting'),
  syncing('Syncing');

  const NetworkConnectionState(this.label);
  final String label;
}

enum SyncActionType {
  createVisitor,
  approveVisitor,
  rejectVisitor,
  checkInVisitor,
  checkOutVisitor,
  updateParkingSlot;

  static SyncActionType fromString(String value) {
    return SyncActionType.values.firstWhere(
      (t) => t.name == value,
      orElse: () => SyncActionType.createVisitor,
    );
  }
}

class PendingSyncAction {
  const PendingSyncAction({
    required this.id,
    required this.type,
    required this.payload,
    required this.createdAt,
    this.attempts = 0,
    this.lastError,
  });

  final String id;
  final SyncActionType type;
  final Map<String, dynamic> payload;
  final DateTime createdAt;
  final int attempts;
  final String? lastError;

  PendingSyncAction copyWith({int? attempts, String? lastError}) {
    return PendingSyncAction(
      id: id,
      type: type,
      payload: payload,
      createdAt: createdAt,
      attempts: attempts ?? this.attempts,
      lastError: lastError ?? this.lastError,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'type': type.name,
      'payload': payload,
      'createdAt': createdAt.toIso8601String(),
      'attempts': attempts,
      'lastError': lastError,
    };
  }

  factory PendingSyncAction.fromJson(Map<String, dynamic> json) {
    return PendingSyncAction(
      id: json['id'] as String? ?? '',
      type: SyncActionType.fromString(json['type'] as String? ?? ''),
      payload: (json['payload'] as Map<String, dynamic>?) ?? const {},
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
      attempts: (json['attempts'] as num?)?.toInt() ?? 0,
      lastError: json['lastError'] as String?,
    );
  }
}
