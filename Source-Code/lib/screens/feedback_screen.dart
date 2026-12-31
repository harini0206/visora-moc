import 'package:material_ui/material_ui.dart';

import '../models/feedback_entry.dart';
import '../providers/visitor_provider.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';

class FeedbackScreen extends StatefulWidget {
  const FeedbackScreen({super.key, required this.provider});

  final VisitorProvider provider;

  @override
  State<FeedbackScreen> createState() => _FeedbackScreenState();
}

class _FeedbackScreenState extends State<FeedbackScreen> {
  final _titleController = TextEditingController();
  final _flatController = TextEditingController();
  final _descController = TextEditingController();

  FeedbackCategory _category = FeedbackCategory.complaint;
  String? _statusMessage;
  bool _isSuccess = false;

  @override
  void dispose() {
    _titleController.dispose();
    _flatController.dispose();
    _descController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _statusMessage = null);
    try {
      await widget.provider.submitFeedback(
        category: _category,
        title: _titleController.text,
        description: _descController.text,
        flatNumber: _flatController.text,
      );
      if (!mounted) return;
      setState(() {
        _isSuccess = true;
        _statusMessage = 'Submitted! Track status below.';
      });
      _titleController.clear();
      _flatController.clear();
      _descController.clear();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isSuccess = false;
        _statusMessage = e.message;
      });
    }
  }

  Future<void> _openAdminRespondDialog(FeedbackEntry entry) async {
    final responseController = TextEditingController(text: entry.adminResponse);
    FeedbackStatus nextStatus = entry.status;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              title: Text('Respond: ${entry.title}'),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  DropdownButtonFormField<FeedbackStatus>(
                    initialValue: nextStatus,
                    decoration: const InputDecoration(labelText: 'Progress Status'),
                    items: FeedbackStatus.values
                        .map((s) => DropdownMenuItem(value: s, child: Text(s.label)))
                        .toList(),
                    onChanged: (val) {
                      if (val != null) setDialogState(() => nextStatus = val);
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: responseController,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Admin Response',
                      hintText: 'Enter resolution or progress update...',
                    ),
                  ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(dialogContext).pop(false),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  onPressed: () => Navigator.of(dialogContext).pop(true),
                  child: const Text('Update Progress'),
                ),
              ],
            );
          },
        );
      },
    );

    if (confirmed != true) return;
    try {
      await widget.provider.respondToFeedback(
        id: entry.id,
        status: nextStatus,
        adminResponse: responseController.text,
      );
      if (!mounted) return;
      setState(() {
        _isSuccess = true;
        _statusMessage = 'Updated "${entry.title}" to ${nextStatus.label}.';
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isSuccess = false;
        _statusMessage = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final items = widget.provider.feedbackEntries;
    final isAdmin = widget.provider.activeRole.canAccessAdminPanel;

    return Scaffold(
      appBar: AppBar(title: const Text('Complaints & Feedback')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            children: [
              Text(
                'Community Helpdesk',
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 4),
              Text(
                'Submit complaints, suggestions, or feedback and track resolution progress.',
                style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
              ),
              const SizedBox(height: 16),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 8,
                        children: FeedbackCategory.values.map((c) {
                          return ChoiceChip(
                            label: Text(c.label),
                            selected: _category == c,
                            onSelected: (_) => setState(() => _category = c),
                          );
                        }).toList(),
                      ),
                      const SizedBox(height: 12),
                      TextField(
                        controller: _titleController,
                        decoration: const InputDecoration(
                          labelText: 'Subject / Title',
                          hintText: 'e.g. North Gate intercom issue',
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _flatController,
                        decoration: const InputDecoration(
                          labelText: 'Flat / Villa No. (Optional)',
                          hintText: 'e.g. A-204',
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _descController,
                        maxLines: 3,
                        decoration: const InputDecoration(
                          labelText: 'Description',
                          hintText: 'Describe your complaint, suggestion, or feedback...',
                        ),
                      ),
                      if (_statusMessage != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          _statusMessage!,
                          style: TextStyle(
                            color: _isSuccess ? Colors.green.shade800 : colors.error,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                      const SizedBox(height: 14),
                      SizedBox(
                        width: double.infinity,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: AppTheme.brandGradient,
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: FilledButton.icon(
                            onPressed: _submit,
                            style: FilledButton.styleFrom(
                              backgroundColor: Colors.transparent,
                              shadowColor: Colors.transparent,
                            ),
                            icon: const Icon(Icons.send_outlined),
                            label: const Text('Submit Feedback'),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 18),
              Text(
                'Submitted Items (${items.length})',
                style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 8),
              if (items.isEmpty)
                const Card(
                  child: Padding(
                    padding: EdgeInsets.all(18),
                    child: Text('No complaints or feedback submitted yet.'),
                  ),
                )
              else
                ...items.map(
                  (entry) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    '${entry.category.label}: ${entry.title}',
                                    style: theme.textTheme.titleSmall?.copyWith(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                                Chip(label: Text(entry.status.label)),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(entry.description),
                            if (entry.adminResponse.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              Text(
                                'Admin Response (${entry.respondedBy}): ${entry.adminResponse}',
                                style: TextStyle(
                                  color: colors.primary,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                            if (isAdmin) ...[
                              const SizedBox(height: 8),
                              Align(
                                alignment: Alignment.centerRight,
                                child: FilledButton.tonal(
                                  onPressed: () => _openAdminRespondDialog(entry),
                                  child: const Text('Respond / Update'),
                                ),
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
