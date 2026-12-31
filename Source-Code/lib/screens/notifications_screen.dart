import 'package:material_ui/material_ui.dart';

import '../models/app_notification.dart';
import '../providers/visitor_provider.dart';

class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key, required this.provider});

  final VisitorProvider provider;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final items = provider.notifications;
    final perm = provider.notificationPermission;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          IconButton(
            tooltip: 'Sync notifications',
            onPressed: provider.refreshNotifications,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 12,
                        runSpacing: 8,
                        children: [
                          Text(
                            'Permission: ${perm.label}',
                            style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                          ),
                          FilledButton.tonal(
                            onPressed: () => provider.requestNotificationPermission(
                              simulateDenied: perm == NotificationPermissionState.granted,
                            ),
                            child: Text(
                              perm == NotificationPermissionState.granted
                                  ? 'Test Denied State'
                                  : 'Enable Notifications',
                            ),
                          ),
                        ],
                      ),
                      if (provider.lastNotificationStatus != null) ...[
                        const SizedBox(height: 8),
                        Text(
                          provider.lastNotificationStatus!,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: perm == NotificationPermissionState.granted
                                ? colors.primary
                                : colors.error,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              if (items.isEmpty)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(28),
                    child: Column(
                      children: [
                        Icon(Icons.notifications_none, size: 36, color: colors.primary),
                        const SizedBox(height: 10),
                        Text(
                          'No notifications yet',
                          style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Alerts appear here for new requests, approvals, rejections, and check-outs.',
                          textAlign: TextAlign.center,
                          style: theme.textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
                        ),
                      ],
                    ),
                  ),
                )
              else
                ...items.map(
                  (n) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: (n.status == NotificationDeliveryStatus.delivered
                                  ? colors.primary
                                  : colors.error)
                              .withValues(alpha: 0.12),
                          foregroundColor: n.status == NotificationDeliveryStatus.delivered
                              ? colors.primary
                              : colors.error,
                          child: Icon(
                            n.status == NotificationDeliveryStatus.delivered
                                ? Icons.notifications_active_outlined
                                : Icons.notification_important_outlined,
                          ),
                        ),
                        title: Text(
                          '${n.title} • ${n.status.label}',
                          style: TextStyle(
                            fontWeight: n.read ? FontWeight.w500 : FontWeight.w700,
                          ),
                        ),
                        subtitle: Text(
                          n.error != null ? '${n.message}\n${n.error}' : n.message,
                        ),
                        trailing: n.read
                            ? const Icon(Icons.done_all, size: 18)
                            : TextButton(
                                onPressed: () => provider.markNotificationRead(n.id),
                                child: const Text('Mark read'),
                              ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
