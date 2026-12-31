import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../models/visitor_entry.dart';
import '../theme/app_theme.dart';

class VisitorDetailScreen extends StatelessWidget {
  const VisitorDetailScreen({super.key, required this.entry});

  final VisitorEntry entry;

  String _formatDateTime(DateTime? dt) {
    if (dt == null) return '—';
    final y = dt.year.toString().padLeft(4, '0');
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    return '$y-$m-$d  $hh:$mm';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return Scaffold(
      appBar: AppBar(title: const Text('Visitor Details')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 28),
            children: [
              Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  gradient: AppTheme.brandGradient,
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      entry.passCode,
                      style: const TextStyle(
                        color: Colors.white70,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      entry.visitorName,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 22,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Status: ${entry.status.label} • ${entry.purpose.label}',
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Visitor & Resident Info',
                        style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 10),
                      _DetailRow(label: 'Phone Number', value: entry.phone),
                      _DetailRow(
                        label: 'Resident Name',
                        value: entry.residentName.isNotEmpty ? entry.residentName : '—',
                      ),
                      _DetailRow(label: 'Flat / Villa No.', value: entry.flatNumber),
                      _DetailRow(
                        label: 'Vehicle Number',
                        value: entry.vehicleNumber.isNotEmpty ? entry.vehicleNumber : '—',
                      ),
                      _DetailRow(
                        label: 'Entry Notes',
                        value: entry.notes.isNotEmpty ? entry.notes : '—',
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Gate Timestamps & Approval',
                        style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 10),
                      _DetailRow(
                        label: 'Entry Date',
                        value: _formatDateTime(entry.entryDate ?? entry.createdAt),
                      ),
                      _DetailRow(label: 'Check-In Time', value: _formatDateTime(entry.checkInTime)),
                      _DetailRow(label: 'Check-Out Time', value: _formatDateTime(entry.checkOutTime)),
                      _DetailRow(
                        label: 'Visit Duration',
                        value: entry.formattedDuration ?? '—',
                      ),
                      _DetailRow(
                        label: 'Approval Remarks',
                        value: entry.approvalRemarks.isNotEmpty ? entry.approvalRemarks : '—',
                      ),
                      _DetailRow(label: 'Decision Time', value: _formatDateTime(entry.decidedAt)),
                    ],
                  ),
                ),
              ),
              if (entry.qrToken.isNotEmpty) ...[
                const SizedBox(height: 14),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(18),
                    child: Column(
                      children: [
                        Text(
                          'Digital QR Gate Pass',
                          style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(color: const Color(0xFFE5E9F7)),
                          ),
                          child: QrImageView(
                            data: entry.qrToken,
                            version: QrVersions.auto,
                            size: 160,
                          ),
                        ),
                        const SizedBox(height: 10),
                        SelectableText(
                          entry.qrToken,
                          style: theme.textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          entry.qrUsed
                              ? 'Status: Used (Single-use pass consumed)'
                              : 'Valid until: ${_formatDateTime(entry.qrExpiresAt)}',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: entry.qrUsed ? colors.error : colors.primary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 8),
              Text(
                'Record ID: ${entry.id}',
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 132,
            child: Text(
              label,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}
