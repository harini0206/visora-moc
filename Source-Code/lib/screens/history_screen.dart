import 'package:material_ui/material_ui.dart';

import '../models/visitor_entry.dart';
import '../providers/visitor_provider.dart';
import '../widgets/approval_dialog.dart';
import '../widgets/visitor_card.dart';
import 'visitor_detail_screen.dart';

class HistoryScreen extends StatelessWidget {
  const HistoryScreen({super.key, required this.provider});

  final VisitorProvider provider;

  String _formatDate(DateTime? dt) {
    if (dt == null) return 'Any';
    final y = dt.year.toString().padLeft(4, '0');
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  Future<void> _pickDate(BuildContext context, {required bool isFrom}) async {
    final initial = (isFrom ? provider.fromDateFilter : provider.toDateFilter) ?? DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2020),
      lastDate: DateTime(2035),
    );
    if (picked == null) return;
    if (isFrom) {
      provider.setDateRangeFilter(from: picked, to: provider.toDateFilter);
    } else {
      provider.setDateRangeFilter(from: provider.fromDateFilter, to: picked);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final items = provider.filteredVisitors;

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
      children: [
        Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Visitor Log',
                    style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Search, filter by date & status, or tap any record for details.',
                    style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
                  ),
                ],
              ),
            ),
            IconButton(
              tooltip: 'Reload from database',
              onPressed: provider.refreshDashboard,
              icon: const Icon(Icons.refresh),
            ),
          ],
        ),
        const SizedBox(height: 16),
        TextField(
          onChanged: provider.setSearchQuery,
          decoration: const InputDecoration(
            hintText: 'Search visitor, resident, flat (A-204), phone, or VIS code...',
            prefixIcon: Icon(Icons.search),
          ),
        ),
        const SizedBox(height: 10),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            OutlinedButton.icon(
              onPressed: () => _pickDate(context, isFrom: true),
              icon: const Icon(Icons.date_range, size: 17),
              label: Text('From: ${_formatDate(provider.fromDateFilter)}'),
            ),
            OutlinedButton.icon(
              onPressed: () => _pickDate(context, isFrom: false),
              icon: const Icon(Icons.date_range, size: 17),
              label: Text('To: ${_formatDate(provider.toDateFilter)}'),
            ),
            ActionChip(
              label: const Text('Today'),
              onPressed: () {
                final now = DateTime.now();
                provider.setDateRangeFilter(from: now, to: now);
              },
            ),
            if (provider.fromDateFilter != null ||
                provider.toDateFilter != null ||
                provider.statusFilter != null ||
                provider.searchQuery.isNotEmpty)
              TextButton(
                onPressed: provider.clearFilters,
                child: const Text('Clear Filters'),
              ),
          ],
        ),
        const SizedBox(height: 10),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              FilterChip(
                label: const Text('All'),
                selected: provider.statusFilter == null,
                onSelected: (_) => provider.setStatusFilter(null),
              ),
              const SizedBox(width: 8),
              ...VisitorStatus.values.map(
                (status) => Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: FilterChip(
                    label: Text(status.label),
                    selected: provider.statusFilter == status,
                    onSelected: (_) => provider.setStatusFilter(status),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        if (items.isEmpty)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(28),
              child: Column(
                children: [
                  Icon(Icons.inbox_outlined, size: 36, color: colors.primary),
                  const SizedBox(height: 10),
                  Text(
                    'No matching visitor records',
                    style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                  ),
                ],
              ),
            ),
          )
        else
          ...items.map(
            (entry) => Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: VisitorCard(
                entry: entry,
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => VisitorDetailScreen(entry: entry),
                    ),
                  );
                },
                onApprove: provider.activeRole.canApproveOrReject &&
                        entry.status == VisitorStatus.expected
                    ? () async {
                        final remarks = await showApprovalRemarksDialog(
                          context,
                          visitorName: entry.visitorName,
                          approve: true,
                        );
                        if (remarks != null) {
                          await provider.approveVisitor(entry.id, remarks: remarks);
                        }
                      }
                    : null,
                onReject: provider.activeRole.canApproveOrReject &&
                        entry.status == VisitorStatus.expected
                    ? () async {
                        final remarks = await showApprovalRemarksDialog(
                          context,
                          visitorName: entry.visitorName,
                          approve: false,
                        );
                        if (remarks != null) {
                          await provider.rejectVisitor(entry.id, remarks: remarks);
                        }
                      }
                    : null,
                onCheckIn: provider.activeRole.canCheckInOut &&
                        (entry.status == VisitorStatus.expected ||
                            entry.status == VisitorStatus.approved)
                    ? () => provider.checkInVisitor(entry.id)
                    : null,
                onCheckOut: provider.activeRole.canCheckInOut &&
                        entry.status == VisitorStatus.checkedIn
                    ? () => provider.checkOutVisitor(entry.id)
                    : null,
                onDelete: provider.activeRole.canDeleteVisitors
                    ? () => provider.deleteVisitor(entry.id)
                    : null,
              ),
            ),
          ),
      ],
    );
  }
}
