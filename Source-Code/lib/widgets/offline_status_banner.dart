import 'package:material_ui/material_ui.dart';

import '../models/pending_sync_action.dart';
import '../providers/visitor_provider.dart';

class OfflineStatusBanner extends StatelessWidget {
  const OfflineStatusBanner({super.key, required this.provider});

  final VisitorProvider provider;

  @override
  Widget build(BuildContext context) {
    final showBanner =
        provider.isOffline ||
        provider.pendingSyncCount > 0 ||
        provider.connectionState == NetworkConnectionState.reconnecting ||
        provider.connectionState == NetworkConnectionState.syncing;

    if (!showBanner) return const SizedBox.shrink();

    final isBusy =
        provider.connectionState == NetworkConnectionState.reconnecting ||
        provider.connectionState == NetworkConnectionState.syncing;
    final bgColor = provider.isOffline ? const Color(0xFFFEF2F2) : const Color(0xFFEEF2FF);
    final fgColor = provider.isOffline ? const Color(0xFFB91C1C) : const Color(0xFF3730A3);

    final statusText = switch (provider.connectionState) {
      NetworkConnectionState.offline =>
        'Offline Mode${provider.pendingSyncCount > 0 ? " • ${provider.pendingSyncCount} pending change(s)" : ""}',
      NetworkConnectionState.reconnecting => 'Reconnecting to server...',
      NetworkConnectionState.syncing => 'Syncing ${provider.pendingSyncCount} pending change(s)...',
      NetworkConnectionState.online =>
        '${provider.pendingSyncCount} pending change(s) ready to sync',
    };

    return Material(
      color: bgColor,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        child: Row(
          children: [
            Icon(
              provider.isOffline ? Icons.cloud_off_outlined : Icons.sync,
              size: 18,
              color: fgColor,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                statusText,
                style: TextStyle(
                  color: fgColor,
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            TextButton(
              onPressed: isBusy ? null : provider.checkConnectivityAndSync,
              child: Text(isBusy ? 'Working...' : 'Retry & Sync'),
            ),
          ],
        ),
      ),
    );
  }
}
