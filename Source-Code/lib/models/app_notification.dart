enum NotificationType {
  visitorRequest('visitor_request', 'New Request'),
  visitorApproved('visitor_approved', 'Approved'),
  visitorRejected('visitor_rejected', 'Rejected'),
  visitorCheckout('visitor_checkout', 'Checked Out');

  const NotificationType(this.apiValue, this.label);

  final String apiValue;
  final String label;

  static NotificationType fromApi(String? value) {
    return NotificationType.values.firstWhere(
      (e) => e.apiValue == value,
      orElse: () => NotificationType.visitorRequest,
    );
  }
}

enum NotificationDeliveryStatus {
  delivered('delivered', 'Delivered'),
  failed('failed', 'Failed'),
  permissionDenied('permission_denied', 'Permission Denied');

  const NotificationDeliveryStatus(this.apiValue, this.label);

  final String apiValue;
  final String label;

  static NotificationDeliveryStatus fromApi(String? value) {
    return NotificationDeliveryStatus.values.firstWhere(
      (e) => e.apiValue == value,
      orElse: () => NotificationDeliveryStatus.delivered,
    );
  }
}

enum NotificationPermissionState {
  granted('Granted'),
  denied('Denied'),
  unsupported('Unsupported');

  const NotificationPermissionState(this.label);
  final String label;
}

class AppNotification {
  const AppNotification({
    required this.id,
    required this.type,
    required this.title,
    required this.message,
    required this.status,
    required this.createdAt,
    this.visitorId = '',
    this.flatNumber = '',
    this.error,
    this.read = false,
  });

  final String id;
  final NotificationType type;
  final String title;
  final String message;
  final NotificationDeliveryStatus status;
  final DateTime createdAt;
  final String visitorId;
  final String flatNumber;
  final String? error;
  final bool read;

  AppNotification copyWith({bool? read, NotificationDeliveryStatus? status, String? error}) {
    return AppNotification(
      id: id,
      type: type,
      title: title,
      message: message,
      status: status ?? this.status,
      createdAt: createdAt,
      visitorId: visitorId,
      flatNumber: flatNumber,
      error: error ?? this.error,
      read: read ?? this.read,
    );
  }

  factory AppNotification.fromJson(Map<String, dynamic> json) {
    return AppNotification(
      id: json['id'] as String? ?? '',
      type: NotificationType.fromApi(json['type'] as String?),
      title: json['title'] as String? ?? 'Notification',
      message: json['message'] as String? ?? '',
      status: NotificationDeliveryStatus.fromApi(json['status'] as String?),
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
      visitorId: json['visitorId'] as String? ?? '',
      flatNumber: json['flatNumber'] as String? ?? '',
      error: json['error'] as String?,
      read: json['read'] == true,
    );
  }
}
