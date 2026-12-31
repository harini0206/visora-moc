import 'package:material_ui/material_ui.dart';

import '../models/security_models.dart';
import '../providers/visitor_provider.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';

class SecurityGuardScreen extends StatefulWidget {
  const SecurityGuardScreen({super.key, required this.provider});

  final VisitorProvider provider;

  @override
  State<SecurityGuardScreen> createState() => _SecurityGuardScreenState();
}

class _SecurityGuardScreenState extends State<SecurityGuardScreen> {
  final _passCodeController = TextEditingController();
  final _incidentTitleController = TextEditingController();
  final _incidentDescController = TextEditingController();
  final _incidentFlatController = TextEditingController();

  IncidentSeverity _severity = IncidentSeverity.medium;
  String? _verifyMessage;
  bool _verifySuccess = false;
  String? _reportMessage;
  bool _reportSuccess = false;

  @override
  void dispose() {
    _passCodeController.dispose();
    _incidentTitleController.dispose();
    _incidentDescController.dispose();
    _incidentFlatController.dispose();
    super.dispose();
  }

  Future<void> _verifyPass() async {
    setState(() => _verifyMessage = null);
    try {
      final entry = await widget.provider.verifyVisitorPass(_passCodeController.text);
      if (!mounted) return;
      setState(() {
        _verifySuccess = true;
        _verifyMessage =
            'Verified ${entry.visitorName} (${entry.passCode}) • Flat ${entry.flatNumber}';
      });
      _passCodeController.clear();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _verifySuccess = false;
        _verifyMessage = e.message;
      });
    }
  }

  Future<void> _submitSuspiciousReport() async {
    setState(() => _reportMessage = null);
    try {
      final report = await widget.provider.reportSuspiciousActivity(
        title: _incidentTitleController.text,
        description: _incidentDescController.text,
        severity: _severity,
        flatNumber: _incidentFlatController.text,
      );
      if (!mounted) return;
      setState(() {
        _reportSuccess = true;
        _reportMessage =
            'Incident logged by ${report.reportedBy} (${report.severity.label})';
      });
      _incidentTitleController.clear();
      _incidentDescController.clear();
      _incidentFlatController.clear();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _reportSuccess = false;
        _reportMessage = e.message;
      });
    }
  }

  String _formatTs(DateTime dt) {
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    final ss = dt.second.toString().padLeft(2, '0');
    return '${dt.year}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')} $hh:$mm:$ss';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final provider = widget.provider;

    if (!provider.activeRole.canCheckInOut) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.security, size: 48, color: colors.error),
                  const SizedBox(height: 12),
                  Text(
                    'Security Access Required (403)',
                    style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Role "${provider.activeRole.label}" cannot access Security Guard monitoring.',
                    textAlign: TextAlign.center,
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
      children: [
        Text(
          'Security Guard Desk',
          style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 4),
        Text(
          'Visitor verification, entry monitoring, and suspicious activity reporting.',
          style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
        ),
        const SizedBox(height: 18),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Visitor Pass Verification',
                  style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _passCodeController,
                  decoration: const InputDecoration(
                    labelText: 'Pass Code (e.g. VIS-4821)',
                    prefixIcon: Icon(Icons.verified_user_outlined),
                  ),
                ),
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: _verifyPass,
                  icon: const Icon(Icons.check_circle_outline),
                  label: const Text('Verify Visitor'),
                ),
                if (_verifyMessage != null) ...[
                  const SizedBox(height: 10),
                  Text(
                    _verifyMessage!,
                    style: TextStyle(
                      color: _verifySuccess ? Colors.green.shade800 : colors.error,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Report Suspicious Activity',
                  style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _incidentTitleController,
                  decoration: const InputDecoration(
                    labelText: 'Incident Title',
                    hintText: 'e.g. Unidentified vehicle near Block B',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _incidentFlatController,
                  decoration: const InputDecoration(
                    labelText: 'Flat / Zone (Optional)',
                    hintText: 'e.g. B-102 or North Gate',
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _incidentDescController,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'Details',
                    hintText: 'Describe the activity observed...',
                  ),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  children: IncidentSeverity.values.map((s) {
                    return ChoiceChip(
                      label: Text(s.label),
                      selected: _severity == s,
                      onSelected: (_) => setState(() => _severity = s),
                    );
                  }).toList(),
                ),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: AppTheme.brandGradient,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: FilledButton.icon(
                      onPressed: _submitSuspiciousReport,
                      style: FilledButton.styleFrom(
                        backgroundColor: Colors.transparent,
                        shadowColor: Colors.transparent,
                      ),
                      icon: const Icon(Icons.report_problem_outlined),
                      label: const Text('Submit Security Report'),
                    ),
                  ),
                ),
                if (_reportMessage != null) ...[
                  const SizedBox(height: 10),
                  Text(
                    _reportMessage!,
                    style: TextStyle(
                      color: _reportSuccess ? Colors.green.shade800 : colors.error,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Text(
          'Entry Monitoring & Security Audit Log (${provider.securityLogs.length})',
          style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 8),
        if (provider.securityLogs.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(16),
              child: Text('No security actions recorded yet.'),
            ),
          )
        else
          ...provider.securityLogs.map(
            (log) => Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Card(
                child: ListTile(
                  leading: const Icon(Icons.shield_outlined),
                  title: Text('${log.action} • ${log.details}'),
                  subtitle: Text(
                    'By ${log.performedBy} (${log.performedByRole}) • ${_formatTs(log.timestamp)}',
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}
