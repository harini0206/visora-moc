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
    this.entryDate,
    this.checkInTime,
    this.checkOutTime,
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
  final DateTime? entryDate;
  final DateTime? checkInTime;
  final DateTime? checkOutTime;

  VisitorEntry copyWith({
    VisitorStatus? status,
    DateTime? checkInTime,
    DateTime? checkOutTime,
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
      entryDate: entryDate,
      checkInTime: checkInTime ?? this.checkInTime,
      checkOutTime: checkOutTime ?? this.checkOutTime,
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
      'entryDate': entryDate?.toIso8601String(),
      'checkInTime': checkInTime?.toIso8601String(),
      'checkOutTime': checkOutTime?.toIso8601String(),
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
      entryDate: json['entryDate'] != null
          ? DateTime.tryParse(json['entryDate'] as String)
          : null,
      checkInTime: json['checkInTime'] != null
          ? DateTime.tryParse(json['checkInTime'] as String)
          : null,
      checkOutTime: json['checkOutTime'] != null
          ? DateTime.tryParse(json['checkOutTime'] as String)
          : null,
    );
  }
}
