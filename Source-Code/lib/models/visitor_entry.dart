enum VisitorPurpose {
  guest('Guest'),
  delivery('Delivery'),
  service('Service'),
  cab('Cab');

  const VisitorPurpose(this.label);
  final String label;

  static VisitorPurpose fromString(String value) {
    return VisitorPurpose.values.firstWhere(
      (e) => e.name == value,
      orElse: () => VisitorPurpose.guest,
    );
  }
}

enum VisitorStatus {
  expected('Expected'),
  approved('Approved'),
  rejected('Rejected'),
  checkedIn('Inside'),
  checkedOut('Checked Out');

  const VisitorStatus(this.label);
  final String label;

  static VisitorStatus fromString(String value) {
    return VisitorStatus.values.firstWhere(
      (e) => e.name == value,
      orElse: () => VisitorStatus.expected,
    );
  }
}

class VisitorEntry {
  const VisitorEntry({
    required this.id,
    required this.visitorName,
    required this.phone,
    required this.flatNumber,
    required this.purpose,
    required this.status,
    required this.passCode,
    required this.createdAt,
    this.residentName = '',
    this.vehicleNumber = '',
    this.notes = '',
    this.approvalRemarks = '',
    this.entryDate,
    this.decidedAt,
    this.checkInTime,
    this.checkOutTime,
    this.visitDurationSeconds,
    this.visitDurationMinutes,
    this.qrToken = '',
    this.qrExpiresAt,
    this.qrUsed = false,
    this.qrUsedAt,
  });

  final String id;
  final String visitorName;
  final String phone;
  final String flatNumber;
  final String residentName;
  final VisitorPurpose purpose;
  final VisitorStatus status;
  final String passCode;
  final DateTime createdAt;
  final String vehicleNumber;
  final String notes;
  final String approvalRemarks;
  final DateTime? entryDate;
  final DateTime? decidedAt;
  final DateTime? checkInTime;
  final DateTime? checkOutTime;
  final int? visitDurationSeconds;
  final int? visitDurationMinutes;
  final String qrToken;
  final DateTime? qrExpiresAt;
  final bool qrUsed;
  final DateTime? qrUsedAt;

  String? get formattedDuration {
    int? seconds = visitDurationSeconds;
    if (seconds == null && checkInTime != null && checkOutTime != null) {
      final diff = checkOutTime!.difference(checkInTime!).inSeconds;
      seconds = diff < 0 ? 0 : diff;
    }
    if (seconds == null) return null;
    if (seconds < 60) return '${seconds}s';
    final totalMinutes = (seconds / 60).round();
    final hours = totalMinutes ~/ 60;
    final mins = totalMinutes % 60;
    if (hours == 0) return '${mins}m';
    return mins == 0 ? '${hours}h' : '${hours}h ${mins}m';
  }

  VisitorEntry copyWith({
    VisitorStatus? status,
    String? approvalRemarks,
    DateTime? decidedAt,
    DateTime? checkInTime,
    DateTime? checkOutTime,
    int? visitDurationSeconds,
    int? visitDurationMinutes,
    String? qrToken,
    DateTime? qrExpiresAt,
    bool? qrUsed,
    DateTime? qrUsedAt,
  }) {
    return VisitorEntry(
      id: id,
      visitorName: visitorName,
      phone: phone,
      flatNumber: flatNumber,
      residentName: residentName,
      purpose: purpose,
      status: status ?? this.status,
      passCode: passCode,
      createdAt: createdAt,
      vehicleNumber: vehicleNumber,
      notes: notes,
      approvalRemarks: approvalRemarks ?? this.approvalRemarks,
      entryDate: entryDate,
      decidedAt: decidedAt ?? this.decidedAt,
      checkInTime: checkInTime ?? this.checkInTime,
      checkOutTime: checkOutTime ?? this.checkOutTime,
      visitDurationSeconds: visitDurationSeconds ?? this.visitDurationSeconds,
      visitDurationMinutes: visitDurationMinutes ?? this.visitDurationMinutes,
      qrToken: qrToken ?? this.qrToken,
      qrExpiresAt: qrExpiresAt ?? this.qrExpiresAt,
      qrUsed: qrUsed ?? this.qrUsed,
      qrUsedAt: qrUsedAt ?? this.qrUsedAt,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'visitorName': visitorName,
      'phone': phone,
      'flatNumber': flatNumber,
      'residentName': residentName,
      'purpose': purpose.name,
      'status': status.name,
      'passCode': passCode,
      'createdAt': createdAt.toIso8601String(),
      'vehicleNumber': vehicleNumber,
      'notes': notes,
      'approvalRemarks': approvalRemarks,
      'entryDate': entryDate?.toIso8601String(),
      'decidedAt': decidedAt?.toIso8601String(),
      'checkInTime': checkInTime?.toIso8601String(),
      'checkOutTime': checkOutTime?.toIso8601String(),
      'visitDurationSeconds': visitDurationSeconds,
      'visitDurationMinutes': visitDurationMinutes,
      'qrToken': qrToken,
      'qrExpiresAt': qrExpiresAt?.toIso8601String(),
      'qrUsed': qrUsed,
      'qrUsedAt': qrUsedAt?.toIso8601String(),
    };
  }

  factory VisitorEntry.fromJson(Map<String, dynamic> json) {
    return VisitorEntry(
      id: json['id'] as String? ?? '',
      visitorName: json['visitorName'] as String? ?? 'Visitor',
      phone: json['phone'] as String? ?? '',
      flatNumber: json['flatNumber'] as String? ?? '',
      residentName: json['residentName'] as String? ?? '',
      purpose: VisitorPurpose.fromString(json['purpose'] as String? ?? ''),
      status: VisitorStatus.fromString(json['status'] as String? ?? ''),
      passCode: json['passCode'] as String? ?? 'VIS-0000',
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
      vehicleNumber: json['vehicleNumber'] as String? ?? '',
      notes: json['notes'] as String? ?? '',
      approvalRemarks: json['approvalRemarks'] as String? ?? '',
      entryDate: json['entryDate'] != null
          ? DateTime.tryParse(json['entryDate'] as String)
          : null,
      decidedAt: json['decidedAt'] != null
          ? DateTime.tryParse(json['decidedAt'] as String)
          : null,
      checkInTime: json['checkInTime'] != null
          ? DateTime.tryParse(json['checkInTime'] as String)
          : null,
      checkOutTime: json['checkOutTime'] != null
          ? DateTime.tryParse(json['checkOutTime'] as String)
          : null,
      visitDurationSeconds: (json['visitDurationSeconds'] as num?)?.toInt(),
      visitDurationMinutes: (json['visitDurationMinutes'] as num?)?.toInt(),
      qrToken: json['qrToken'] as String? ?? '',
      qrExpiresAt: json['qrExpiresAt'] != null
          ? DateTime.tryParse(json['qrExpiresAt'] as String)
          : null,
      qrUsed: json['qrUsed'] == true,
      qrUsedAt: json['qrUsedAt'] != null
          ? DateTime.tryParse(json['qrUsedAt'] as String)
          : null,
    );
  }
}
