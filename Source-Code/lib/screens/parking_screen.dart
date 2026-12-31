import 'package:material_ui/material_ui.dart';

import '../models/parking_slot.dart';
import '../providers/visitor_provider.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';

class ParkingScreen extends StatefulWidget {
  const ParkingScreen({super.key, required this.provider});

  final VisitorProvider provider;

  @override
  State<ParkingScreen> createState() => _ParkingScreenState();
}

class _ParkingScreenState extends State<ParkingScreen> {
  ParkingStatus? _filter;
  String? _bannerMessage;
  bool _isSuccess = false;

  Future<void> _editSlot(ParkingSlot slot) async {
    ParkingStatus selectedStatus = slot.status;
    final vehicleController = TextEditingController(text: slot.vehicleNumber);
    final flatController = TextEditingController(text: slot.assignedFlat);
    final notesController = TextEditingController(text: slot.notes);

    final save = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              title: Text('Update ${slot.slotId} (${slot.zone})'),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    DropdownButtonFormField<ParkingStatus>(
                      initialValue: selectedStatus,
                      decoration: const InputDecoration(labelText: 'Space Status'),
                      items: ParkingStatus.values
                          .map((s) => DropdownMenuItem(value: s, child: Text(s.label)))
                          .toList(),
                      onChanged: (val) {
                        if (val != null) setDialogState(() => selectedStatus = val);
                      },
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: flatController,
                      decoration: const InputDecoration(labelText: 'Assigned Flat (Optional)'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: vehicleController,
                      decoration: const InputDecoration(labelText: 'Vehicle Number (Optional)'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: notesController,
                      decoration: const InputDecoration(labelText: 'Notes (Optional)'),
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(dialogContext).pop(false),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  onPressed: () => Navigator.of(dialogContext).pop(true),
                  child: const Text('Save Changes'),
                ),
              ],
            );
          },
        );
      },
    );

    if (save != true) return;
    try {
      final updated = await widget.provider.updateParkingSlot(
        slotId: slot.slotId,
        status: selectedStatus,
        vehicleNumber: vehicleController.text,
        assignedFlat: flatController.text,
        notes: notesController.text,
      );
      if (!mounted) return;
      setState(() {
        _isSuccess = true;
        _bannerMessage = 'Saved ${updated.slotId} as ${updated.status.label}.';
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isSuccess = false;
        _bannerMessage = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final provider = widget.provider;
    final slots = provider.parkingSlots.where((s) {
      return _filter == null || s.status == _filter;
    }).toList();

    return Scaffold(
      appBar: AppBar(title: const Text('Parking Management')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            children: [
              Text(
                'Community Parking Spaces',
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 4),
              Text(
                'View available, occupied, and reserved slots and update allocations.',
                style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: _ParkingKpi(
                      label: 'Available',
                      count: provider.availableParkingCount,
                      color: Colors.green.shade700,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _ParkingKpi(
                      label: 'Occupied',
                      count: provider.occupiedParkingCount,
                      color: AppTheme.primaryBlue,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _ParkingKpi(
                      label: 'Reserved',
                      count: provider.reservedParkingCount,
                      color: AppTheme.accentPurple,
                    ),
                  ),
                ],
              ),
              if (_bannerMessage != null) ...[
                const SizedBox(height: 12),
                Text(
                  _bannerMessage!,
                  style: TextStyle(
                    color: _isSuccess ? Colors.green.shade800 : colors.error,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
              const SizedBox(height: 14),
              Wrap(
                spacing: 8,
                children: [
                  FilterChip(
                    label: const Text('All'),
                    selected: _filter == null,
                    onSelected: (_) => setState(() => _filter = null),
                  ),
                  ...ParkingStatus.values.map(
                    (s) => FilterChip(
                      label: Text(s.label),
                      selected: _filter == s,
                      onSelected: (_) => setState(() => _filter = s),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              ...slots.map(
                (slot) => Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    child: ListTile(
                      leading: CircleAvatar(
                        backgroundColor: colors.primary.withValues(alpha: 0.1),
                        foregroundColor: colors.primary,
                        child: const Icon(Icons.local_parking),
                      ),
                      title: Text(
                        '${slot.slotId} (${slot.zone}) • ${slot.status.label}',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(
                        [
                          if (slot.assignedFlat.isNotEmpty) 'Flat ${slot.assignedFlat}',
                          if (slot.vehicleNumber.isNotEmpty) slot.vehicleNumber,
                          if (slot.notes.isNotEmpty) slot.notes,
                        ].join(' • ').ifEmpty('Ready for allocation'),
                      ),
                      trailing: FilledButton.tonal(
                        onPressed: () => _editSlot(slot),
                        child: const Text('Update'),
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

extension on String {
  String ifEmpty(String fallback) => isEmpty ? fallback : this;
}

class _ParkingKpi extends StatelessWidget {
  const _ParkingKpi({
    required this.label,
    required this.count,
    required this.color,
  });

  final String label;
  final int count;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '$count',
              style: theme.textTheme.headlineSmall?.copyWith(
                fontWeight: FontWeight.w800,
                color: color,
              ),
            ),
            const SizedBox(height: 2),
            Text(label, style: theme.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
          ],
        ),
      ),
    );
  }
}
