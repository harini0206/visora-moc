import 'package:material_ui/material_ui.dart';

import '../models/visitor_entry.dart';
import '../theme/app_theme.dart';

class VisitorCard extends StatelessWidget {
  const VisitorCard({
    super.key,
    required this.entry,
    this.onTap,
    this.onApprove,
    this.onReject,
    this.onCheckIn,
    this.onCheckOut,
    this.onDelete,
  });

  final VisitorEntry entry;
  final VoidCallback? onTap;
  final VoidCallback? onApprove;
  final VoidCallback? onReject;
  final VoidCallback? onCheckIn;
  final VoidCallback? onCheckOut;
  final VoidCallback? onDelete;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final statusStyle = _statusColors(entry.status);

    return Card(
      margin: EdgeInsets.zero,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: Padding(
          padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    gradient: AppTheme.brandGradient,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Icon(_purposeIcon(entry.purpose), color: Colors.white, size: 22),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        entry.visitorName,
                        style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        entry.residentName.isNotEmpty
                            ? 'Flat ${entry.flatNumber} (${entry.residentName}) • ${entry.purpose.label} • ${entry.phone}'
                            : 'Flat ${entry.flatNumber} • ${entry.purpose.label} • ${entry.phone}',
                        style: theme.textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
                      ),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(
                    color: statusStyle.bg,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    entry.status.label,
                    style: TextStyle(
                      color: statusStyle.fg,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                _InfoChip(icon: Icons.qr_code_2, label: entry.passCode),
                if (entry.vehicleNumber.isNotEmpty)
                  _InfoChip(icon: Icons.directions_car_outlined, label: entry.vehicleNumber),
                if (entry.approvalRemarks.isNotEmpty)
                  _InfoChip(icon: Icons.comment_outlined, label: entry.approvalRemarks),
                if (entry.status == VisitorStatus.checkedOut && entry.formattedDuration != null)
                  _InfoChip(icon: Icons.timer_outlined, label: 'Duration ${entry.formattedDuration}'),
                _InfoChip(icon: Icons.schedule, label: _timeSummary(entry)),
              ],
            ),
            if (onApprove != null ||
                onReject != null ||
                onCheckIn != null ||
                onCheckOut != null ||
                onDelete != null) ...[
              const SizedBox(height: 12),
              Wrap(
                alignment: WrapAlignment.end,
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (entry.status == VisitorStatus.expected && onApprove != null)
                    FilledButton.icon(
                      onPressed: onApprove,
                      style: FilledButton.styleFrom(backgroundColor: Colors.green.shade600),
                      icon: const Icon(Icons.check, size: 18),
                      label: const Text('Approve'),
                    ),
                  if (entry.status == VisitorStatus.expected && onReject != null)
                    OutlinedButton.icon(
                      onPressed: onReject,
                      style: OutlinedButton.styleFrom(foregroundColor: colors.error),
                      icon: const Icon(Icons.close, size: 18),
                      label: const Text('Reject'),
                    ),
                  if ((entry.status == VisitorStatus.expected ||
                          entry.status == VisitorStatus.approved) &&
                      onCheckIn != null)
                    FilledButton.icon(
                      onPressed: onCheckIn,
                      icon: const Icon(Icons.login, size: 18),
                      label: const Text('Check In'),
                    ),
                  if (entry.status == VisitorStatus.checkedIn && onCheckOut != null)
                    FilledButton.tonalIcon(
                      onPressed: onCheckOut,
                      icon: const Icon(Icons.logout, size: 18),
                      label: const Text('Check Out'),
                    ),
                  if (onDelete != null)
                    IconButton(
                      tooltip: 'Remove entry',
                      onPressed: onDelete,
                      icon: Icon(Icons.delete_outline, color: colors.error),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
      ),
    );
  }

  static IconData _purposeIcon(VisitorPurpose purpose) {
    return switch (purpose) {
      VisitorPurpose.guest => Icons.person_outline,
      VisitorPurpose.delivery => Icons.local_shipping_outlined,
      VisitorPurpose.service => Icons.handyman_outlined,
      VisitorPurpose.cab => Icons.local_taxi_outlined,
    };
  }

  static ({Color bg, Color fg}) _statusColors(VisitorStatus status) {
    return switch (status) {
      VisitorStatus.checkedIn => (
          bg: const Color(0xFFDBEAFE),
          fg: const Color(0xFF1D4ED8),
        ),
      VisitorStatus.approved => (
          bg: const Color(0xFFDCFCE7),
          fg: const Color(0xFF15803D),
        ),
      VisitorStatus.rejected => (
          bg: const Color(0xFFFEE2E2),
          fg: const Color(0xFFB91C1C),
        ),
      VisitorStatus.expected => (
          bg: const Color(0xFFEDE9FE),
          fg: const Color(0xFF6D28D9),
        ),
      VisitorStatus.checkedOut => (
          bg: const Color(0xFFE2E8F0),
          fg: const Color(0xFF475569),
        ),
    };
  }

  static String _timeSummary(VisitorEntry entry) {
    final target = entry.checkOutTime ?? entry.checkInTime ?? entry.decidedAt ?? entry.createdAt;
    final h = target.hour.toString().padLeft(2, '0');
    final m = target.minute.toString().padLeft(2, '0');
    final prefix = switch (entry.status) {
      VisitorStatus.checkedIn => 'In at',
      VisitorStatus.approved => 'Approved',
      VisitorStatus.rejected => 'Rejected',
      VisitorStatus.checkedOut => 'Out at',
      VisitorStatus.expected => 'Added',
    };
    return '$prefix $h:$m';
  }
}

class _InfoChip extends StatelessWidget {
  const _InfoChip({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: colors.primary.withValues(alpha: 0.07),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 15, color: colors.primary),
          const SizedBox(width: 6),
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: colors.onSurface,
            ),
          ),
        ],
      ),
    );
  }
}
