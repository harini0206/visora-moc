import 'package:material_ui/material_ui.dart';

import '../core/api_config.dart';
import '../providers/visitor_provider.dart';
import '../theme/app_theme.dart';

class GuideScreen extends StatefulWidget {
  const GuideScreen({super.key, this.provider});

  final VisitorProvider? provider;

  @override
  State<GuideScreen> createState() => _GuideScreenState();
}

class _GuideScreenState extends State<GuideScreen> {
  late final TextEditingController _urlController;

  @override
  void initState() {
    super.initState();
    _urlController = TextEditingController(text: ApiConfig.baseUrl);
  }

  @override
  void dispose() {
    _urlController.dispose();
    super.dispose();
  }

  Future<void> _saveAndTest() async {
    final provider = widget.provider;
    if (provider == null) return;
    try {
      await provider.updateBackendUrl(_urlController.text);
      await provider.testBackendConnection();
    } on ArgumentError catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message.toString())),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final provider = widget.provider;
    final health = provider?.lastHealthResult;

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
      children: [
        Text(
          'Community Directory',
          style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 4),
        Text(
          'Quick gate contacts, residential blocks, and backend connection settings.',
          style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
        ),
        if (provider != null) ...[
          const SizedBox(height: 18),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Backend API Connection',
                    style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Centralized configurable URL (no hardcoded IP addresses).',
                    style: theme.textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _urlController,
                    decoration: const InputDecoration(
                      labelText: 'Backend Base URL',
                      hintText: 'http://localhost:4000',
                      prefixIcon: Icon(Icons.link),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      FilledButton.icon(
                        onPressed: provider.isTestingConnection ? null : _saveAndTest,
                        icon: const Icon(Icons.wifi_tethering),
                        label: Text(
                          provider.isTestingConnection ? 'Testing...' : 'Test Connection',
                        ),
                      ),
                    ],
                  ),
                  if (health != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: (health.ok ? Colors.green : colors.error).withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        health.message,
                        style: TextStyle(
                          color: health.ok ? Colors.green.shade800 : colors.error,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 16),
        const _DirectorySection(
          title: 'Security & Support Contacts',
          items: [
            _DirectoryItem(
              icon: Icons.security,
              title: 'Main Gate Security Desk',
              subtitle: '24/7 Intercom • Ext 100',
            ),
            _DirectoryItem(
              icon: Icons.apartment,
              title: 'Visora Facility Office',
              subtitle: '9:00 AM – 6:00 PM • Ext 105',
            ),
            _DirectoryItem(
              icon: Icons.local_hospital_outlined,
              title: 'Emergency & Medical',
              subtitle: 'Rapid Gate Clearance • Ext 911',
            ),
          ],
        ),
        const SizedBox(height: 16),
        const _DirectorySection(
          title: 'Neighbourhood Blocks',
          items: [
            _DirectoryItem(
              icon: Icons.home_work_outlined,
              title: 'Block A (Flats A-101 to A-408)',
              subtitle: 'North Gate Access',
            ),
            _DirectoryItem(
              icon: Icons.home_work_outlined,
              title: 'Block B (Flats B-101 to B-408)',
              subtitle: 'Central Courtyard Access',
            ),
            _DirectoryItem(
              icon: Icons.home_work_outlined,
              title: 'Block C (Villas C-101 to C-310)',
              subtitle: 'East Gate Access',
            ),
          ],
        ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        gradient: AppTheme.brandGradient,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(Icons.policy_outlined, color: Colors.white, size: 18),
                    ),
                    const SizedBox(width: 10),
                    Text(
                      'Gate Entry Guidelines',
                      style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                const Text('• Verify resident flat number before issuing a gate pass.'),
                const SizedBox(height: 6),
                const Text('• Record vehicle numbers for all four-wheelers at entry.'),
                const SizedBox(height: 6),
                const Text('• Check out delivery and service personnel upon exit.'),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _DirectorySection extends StatelessWidget {
  const _DirectorySection({required this.title, required this.items});

  final String title;
  final List<_DirectoryItem> items;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            ...items,
          ],
        ),
      ),
    );
  }
}

class _DirectoryItem extends StatelessWidget {
  const _DirectoryItem({
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  final IconData icon;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: CircleAvatar(
        backgroundColor: colors.primary.withValues(alpha: 0.1),
        foregroundColor: colors.primary,
        child: Icon(icon, size: 20),
      ),
      title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
      subtitle: Text(subtitle),
    );
  }
}
