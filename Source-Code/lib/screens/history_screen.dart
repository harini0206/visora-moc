import 'package:material_ui/material_ui.dart';

import '../models/visitor_entry.dart';
import '../providers/visitor_provider.dart';
import '../widgets/approval_dialog.dart';
import '../widgets/visitor_card.dart';

class HistoryScreen extends StatelessWidget {
  const HistoryScreen({super.key, required this.provider});

  final VisitorProvider provider;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final items = provider.filteredVisitors;

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
      children: [
        Text(
          'Visitor Log',
          style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 4),
        Text(
          'Search by name, flat number, phone, or gate pass code.',
          style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
        ),
        const SizedBox(height: 16),
        TextField(
          onChanged: provider.setSearchQuery,
          decoration: const InputDecoration(
            hintText: 'Search visitors, flats (e.g. A-204), or VIS code...',
            prefixIcon: Icon(Icons.search),
          ),
        ),
        const SizedBox(height: 12),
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
