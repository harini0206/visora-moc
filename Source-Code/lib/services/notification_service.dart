import '../models/app_notification.dart';

class NotificationService {
  NotificationPermissionState _permission = NotificationPermissionState.granted;

  NotificationPermissionState get permission => _permission;

  Future<NotificationPermissionState> requestPermission({bool simulateDenied = false}) async {
    try {
      _permission = simulateDenied
          ? NotificationPermissionState.denied
          : NotificationPermissionState.granted;
      return _permission;
    } catch (_) {
      _permission = NotificationPermissionState.unsupported;
      return _permission;
    }
  }

  void setPermission(NotificationPermissionState state) {
    _permission = state;
  }

  AppNotification dispatchSafe({
    required NotificationType type,
    required String title,
    required String message,
    String visitorId = '',
    String flatNumber = '',
  }) {
    final now = DateTime.now();
    if (_permission != NotificationPermissionState.granted) {
      return AppNotification(
        id: 'notif-${now.microsecondsSinceEpoch}',
        type: type,
        title: title,
        message: message,
        visitorId: visitorId,
        flatNumber: flatNumber,
        status: NotificationDeliveryStatus.permissionDenied,
        error: 'Notification permission is ${_permission.label.toLowerCase()}.',
        createdAt: now,
      );
    }

    return AppNotification(
      id: 'notif-${now.microsecondsSinceEpoch}',
      type: type,
      title: title,
      message: message,
      visitorId: visitorId,
      flatNumber: flatNumber,
      status: NotificationDeliveryStatus.delivered,
      createdAt: now,
    );
  }
}
