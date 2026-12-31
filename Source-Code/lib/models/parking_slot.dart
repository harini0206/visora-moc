enum ParkingStatus {
  available('available', 'Available'),
  occupied('occupied', 'Occupied'),
  reserved('reserved', 'Reserved');

  const ParkingStatus(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static ParkingStatus fromApi(String? value) {
    return ParkingStatus.values.firstWhere(
      (s) => s.apiValue == value,
      orElse: () => ParkingStatus.available,
    );
  }
}

class ParkingSlot {
  const ParkingSlot({
    required this.slotId,
    required this.zone,
    required this.status,
    this.vehicleNumber = '',
    this.assignedFlat = '',
    this.notes = '',
    this.updatedBy = 'system',
    this.updatedAt,
  });

  final String slotId;
  final String zone;
  final ParkingStatus status;
  final String vehicleNumber;
  final String assignedFlat;
  final String notes;
  final String updatedBy;
  final DateTime? updatedAt;

  ParkingSlot copyWith({
    ParkingStatus? status,
    String? vehicleNumber,
    String? assignedFlat,
    String? notes,
    String? updatedBy,
    DateTime? updatedAt,
  }) {
    return ParkingSlot(
      slotId: slotId,
      zone: zone,
      status: status ?? this.status,
      vehicleNumber: vehicleNumber ?? this.vehicleNumber,
      assignedFlat: assignedFlat ?? this.assignedFlat,
      notes: notes ?? this.notes,
      updatedBy: updatedBy ?? this.updatedBy,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  factory ParkingSlot.fromJson(Map<String, dynamic> json) {
    return ParkingSlot(
      slotId: json['slotId'] as String? ?? '',
      zone: json['zone'] as String? ?? '',
      status: ParkingStatus.fromApi(json['status'] as String?),
      vehicleNumber: json['vehicleNumber'] as String? ?? '',
      assignedFlat: json['assignedFlat'] as String? ?? '',
      notes: json['notes'] as String? ?? '',
      updatedBy: json['updatedBy'] as String? ?? 'system',
      updatedAt: json['updatedAt'] != null
          ? DateTime.tryParse(json['updatedAt'] as String)
          : null,
    );
  }

  static List<ParkingSlot> defaultSeeds() {
    final now = DateTime.now();
    return [
      ParkingSlot(slotId: 'P-A1', zone: 'Block A', status: ParkingStatus.available, updatedAt: now),
      ParkingSlot(
        slotId: 'P-A2',
        zone: 'Block A',
        status: ParkingStatus.occupied,
        vehicleNumber: 'TN 37 AB 4412',
        assignedFlat: 'A-204',
        notes: 'Resident guest vehicle',
        updatedAt: now,
      ),
      ParkingSlot(
        slotId: 'P-B1',
        zone: 'Block B',
        status: ParkingStatus.reserved,
        assignedFlat: 'B-102',
        notes: 'Reserved for evening visitor',
        updatedAt: now,
      ),
      ParkingSlot(slotId: 'P-V1', zone: 'Visitor Bay', status: ParkingStatus.available, updatedAt: now),
    ];
  }
}
