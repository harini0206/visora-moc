enum IncidentSeverity {
  low('low', 'Low'),
  medium('medium', 'Medium'),
  high('high', 'High');

  const IncidentSeverity(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static IncidentSeverity fromApi(String? value) {
    return IncidentSeverity.values.firstWhere(
      (s) => s.apiValue == value,
      orElse: () => IncidentSeverity.medium,
    );
  }
}

class SecurityAuditLog {
  const SecurityAuditLog({
    required this.id,
    required this.action,
    required this.performedBy,
    required this.performedByRole,
    required this.timestamp,
    this.visitorId = '',
    this.visitorName = '',
    this.flatNumber = '',
    this.details = '',
  });

  final String id;
  final String action;
  final String performedBy;
  final String performedByRole;
  final DateTime timestamp;
  final String visitorId;
  final String visitorName;
  final String flatNumber;
  final String details;

  factory SecurityAuditLog.fromJson(Map<String, dynamic> json) {
    return SecurityAuditLog(
      id: json['id'] as String? ?? '',
      action: json['action'] as String? ?? '',
      performedBy: json['performedBy'] as String? ?? 'guard',
      performedByRole: json['performedByRole'] as String? ?? 'security_guard',
      timestamp: DateTime.tryParse(json['timestamp'] as String? ?? '') ?? DateTime.now(),
      visitorId: json['visitorId'] as String? ?? '',
      visitorName: json['visitorName'] as String? ?? '',
      flatNumber: json['flatNumber'] as String? ?? '',
      details: json['details'] as String? ?? '',
    );
  }
}

class SuspiciousActivityReport {
  const SuspiciousActivityReport({
    required this.id,
    required this.title,
    required this.description,
    required this.severity,
    required this.reportedBy,
    required this.reportedByRole,
    required this.createdAt,
    this.flatNumber = '',
    this.visitorId = '',
    this.status = 'open',
  });

  final String id;
  final String title;
  final String description;
  final IncidentSeverity severity;
  final String reportedBy;
  final String reportedByRole;
  final DateTime createdAt;
  final String flatNumber;
  final String visitorId;
  final String status;

  factory SuspiciousActivityReport.fromJson(Map<String, dynamic> json) {
    return SuspiciousActivityReport(
      id: json['id'] as String? ?? '',
      title: json['title'] as String? ?? '',
      description: json['description'] as String? ?? '',
      severity: IncidentSeverity.fromApi(json['severity'] as String?),
      reportedBy: json['reportedBy'] as String? ?? 'guard',
      reportedByRole: json['reportedByRole'] as String? ?? 'security_guard',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
      flatNumber: json['flatNumber'] as String? ?? '',
      visitorId: json['visitorId'] as String? ?? '',
      status: json['status'] as String? ?? 'open',
    );
  }
}
