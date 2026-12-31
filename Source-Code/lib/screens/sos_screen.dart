import 'package:material_ui/material_ui.dart';

import '../models/sos_alert.dart';
import '../providers/visitor_provider.dart';
import '../services/api_client.dart';

class SosScreen extends StatefulWidget {
  const SosScreen({super.key, required this.provider});

  final VisitorProvider provider;

  @override
  State<SosScreen> createState() => _SosScreenState();
}

class _SosScreenState extends State<SosScreen> {
  final _flatController = TextEditingController();
  final _messageController = TextEditingController();

  SosType _selectedType = SosType.security;
  String? _bannerMessage;
  bool _isSuccess = false;
  bool _isSubmitting = false;

  @override
  void dispose() {
    _flatController.dispose();
    _messageController.dispose();
    super.dispose();
  }

  Future<void> _confirmAndTriggerSos() async {
    bool checked = false;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              title: const Text('Confirm Emergency SOS'),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'This will immediately alert Visora Gate Security for a ${_selectedType.label} emergency.',
                  ),
                  const SizedBox(height: 12),
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: checked,
                    onChanged: (v) => setDialogState(() => checked = v ?? false),
                    title: const Text('I confirm this is a real emergency'),
                  ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(dialogContext).pop(false),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  onPressed: checked ? () => Navigator.of(dialogContext).pop(true) : null,
                  style: FilledButton.styleFrom(backgroundColor: Colors.red.shade700),
                  child: const Text('Confirm & Send SOS'),
                ),
              ],
            );
          },
        );
      },
    );

    if (confirmed != true) return;

    setState(() {
      _isSubmitting = true;
      _bannerMessage = null;
    });

    try {
      final alert = await widget.provider.triggerSosAlert(
        type: _selectedType,
        confirmedByUser: true,
        message: _messageController.text,
        flatNumber: _flatController.text,
      );
      if (!mounted) return;
      setState(() {
        _isSuccess = true;
        _bannerMessage =
            'SOS Alert Submitted Successfully! (${alert.type.label} • Status: ${alert.status.label})';
      });
      _messageController.clear();
      _flatController.clear();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isSuccess = false;
        _bannerMessage = e.message;
      });
    } finally {
      if (mounted) {
        setState(() => _isSubmitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final alerts = widget.provider.sosAlerts;
    final canManage = widget.provider.activeRole.canCheckInOut;

    return Scaffold(
      appBar: AppBar(title: const Text('Emergency SOS')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            children: [
              Text(
                'Emergency Assistance & Contacts',
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 4),
              Text(
                'Requires explicit confirmation to prevent accidental alerts.',
                style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              if (_bannerMessage != null) ...[
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: (_isSuccess ? Colors.green : colors.error).withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                      color: _isSuccess ? Colors.green.shade600 : colors.error,
                    ),
                  ),
                  child: Text(
                    _bannerMessage!,
                    style: TextStyle(
                      color: _isSuccess ? Colors.green.shade900 : colors.error,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const SizedBox(height: 14),
              ],
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Trigger Emergency SOS',
                        style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: SosType.values.map((t) {
                          return ChoiceChip(
                            label: Text(t.label),
                            selected: _selectedType == t,
                            onSelected: (_) => setState(() => _selectedType = t),
                          );
                        }).toList(),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _flatController,
                        decoration: const InputDecoration(
                          labelText: 'Flat / Location (Optional)',
                          hintText: 'e.g. A-204',
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _messageController,
                        decoration: const InputDecoration(
                          labelText: 'Emergency Note (Optional)',
                          hintText: 'e.g. Medical assistance needed immediately',
                        ),
                      ),
                      const SizedBox(height: 16),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton.icon(
                          onPressed: _isSubmitting ? null : _confirmAndTriggerSos,
                          style: FilledButton.styleFrom(
                            backgroundColor: Colors.red.shade700,
                            padding: const EdgeInsets.symmetric(vertical: 15),
                          ),
                          icon: const Icon(Icons.sos),
                          label: Text(
                            _isSubmitting ? 'Sending SOS...' : 'Send Emergency SOS',
                            style: const TextStyle(fontWeight: FontWeight.w800),
                          ),
                        ),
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
                        'Emergency Contacts (24/7)',
                        style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      ...EmergencyContact.defaults.map(
                        (c) => ListTile(
                          contentPadding: EdgeInsets.zero,
                          leading: CircleAvatar(
                            backgroundColor: Colors.red.withValues(alpha: 0.1),
                            foregroundColor: Colors.red.shade700,
                            child: const Icon(Icons.call, size: 18),
                          ),
                          title: Text(c.name, style: const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text('${c.phone} • ${c.available}'),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Text(
                'Alert Status Tracking (${alerts.length})',
                style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 8),
              if (alerts.isEmpty)
                const Card(
                  child: Padding(
                    padding: EdgeInsets.all(16),
                    child: Text('No active or past SOS alerts.'),
                  ),
                )
              else
                ...alerts.map(
                  (a) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  '${a.type.label} SOS ${a.flatNumber.isNotEmpty ? "• Flat ${a.flatNumber}" : ""}',
                                  style: theme.textTheme.titleSmall?.copyWith(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                Chip(label: Text(a.status.label)),
                              ],
                            ),
                            if (a.message.isNotEmpty) Text(a.message),
                            Text(
                              'Triggered by ${a.triggeredBy}',
                              style: theme.textTheme.bodySmall?.copyWith(
                                color: colors.onSurfaceVariant,
                              ),
                            ),
                            if (canManage && a.status != SosStatus.resolved) ...[
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 8,
                                children: [
                                  if (a.status == SosStatus.active)
                                    FilledButton.tonal(
                                      onPressed: () => widget.provider.updateSosStatus(
                                        id: a.id,
                                        status: SosStatus.acknowledged,
                                      ),
                                      child: const Text('Acknowledge'),
                                    ),
                                  FilledButton(
                                    onPressed: () => widget.provider.updateSosStatus(
                                      id: a.id,
                                      status: SosStatus.resolved,
                                    ),
                                    child: const Text('Resolve'),
                                  ),
                                ],
                              ),
                            ],
                          ],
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
