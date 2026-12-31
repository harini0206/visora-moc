enum SosType {
  medical('medical', 'Medical'),
  fire('fire', 'Fire'),
  security('security', 'Security Threat'),
  other('other', 'Other Emergency');

  const SosType(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static SosType fromApi(String? value) {
    return SosType.values.firstWhere(
      (t) => t.apiValue == value,
      orElse: () => SosType.security,
    );
  }
}

enum SosStatus {
  active('active', 'Active'),
  acknowledged('acknowledged', 'Acknowledged'),
  resolved('resolved', 'Resolved');

  const SosStatus(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static SosStatus fromApi(String? value) {
    return SosStatus.values.firstWhere(
      (s) => s.apiValue == value,
      orElse: () => SosStatus.active,
    );
  }
}

class EmergencyContact {
  const EmergencyContact({
    required this.name,
    required this.phone,
    required this.available,
  });

  final String name;
  final String phone;
  final String available;

  static const defaults = [
    EmergencyContact(
      name: 'Visora Main Gate Security',
      phone: 'Ext 100 / +91-90000-10000',
      available: '24/7',
    ),
    EmergencyContact(name: 'Emergency Ambulance', phone: '108', available: '24/7'),
    EmergencyContact(name: 'Fire & Rescue', phone: '101', available: '24/7'),
    EmergencyContact(name: 'Local Police Control', phone: '100', available: '24/7'),
  ];
}

class SosAlert {
  const SosAlert({
    required this.id,
    required this.type,
    required this.status,
    required this.triggeredBy,
    required this.createdAt,
    this.message = '',
    this.flatNumber = '',
    this.responderNotes = '',
    this.respondedBy = '',
  });

  final String id;
  final SosType type;
  final SosStatus status;
  final String triggeredBy;
  final DateTime createdAt;
  final String message;
  final String flatNumber;
  final String responderNotes;
  final String respondedBy;

  SosAlert copyWith({
    SosStatus? status,
    String? responderNotes,
    String? respondedBy,
  }) {
    return SosAlert(
      id: id,
      type: type,
      status: status ?? this.status,
      triggeredBy: triggeredBy,
      createdAt: createdAt,
      message: message,
      flatNumber: flatNumber,
      responderNotes: responderNotes ?? this.responderNotes,
      respondedBy: respondedBy ?? this.respondedBy,
    );
  }

  factory SosAlert.fromJson(Map<String, dynamic> json) {
    return SosAlert(
      id: json['id'] as String? ?? '',
      type: SosType.fromApi(json['type'] as String?),
      status: SosStatus.fromApi(json['status'] as String?),
      triggeredBy: json['triggeredBy'] as String? ?? 'resident',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
      message: json['message'] as String? ?? '',
      flatNumber: json['flatNumber'] as String? ?? '',
      responderNotes: json['responderNotes'] as String? ?? '',
      respondedBy: json['respondedBy'] as String? ?? '',
    );
  }
}
