import 'package:material_ui/material_ui.dart';

import '../models/visitor_entry.dart';
import '../providers/visitor_provider.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';

class RegisterVisitorScreen extends StatefulWidget {
  const RegisterVisitorScreen({
    super.key,
    required this.provider,
    required this.onRegistered,
  });

  final VisitorProvider provider;
  final VoidCallback onRegistered;

  @override
  State<RegisterVisitorScreen> createState() => _RegisterVisitorScreenState();
}

class _RegisterVisitorScreenState extends State<RegisterVisitorScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _residentNameController = TextEditingController();
  final _flatController = TextEditingController();
  final _vehicleController = TextEditingController();
  final _notesController = TextEditingController();

  VisitorPurpose _purpose = VisitorPurpose.guest;
  DateTime _entryDate = DateTime.now();
  bool _checkInNow = true;
  bool _isSubmitting = false;
  String? _errorMessage;

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    _residentNameController.dispose();
    _flatController.dispose();
    _vehicleController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  Future<void> _pickEntryDate() async {
    final picked = await showDatePicker(
      context: context,
      initialDate: _entryDate,
      firstDate: DateTime(2020),
      lastDate: DateTime(2035),
    );
    if (picked != null && mounted) {
      setState(() {
        _entryDate = DateTime(
          picked.year,
          picked.month,
          picked.day,
          _entryDate.hour,
          _entryDate.minute,
        );
      });
    }
  }

  String _formatEntryDate(DateTime dt) {
    final y = dt.year.toString().padLeft(4, '0');
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    return '$y-$m-$d';
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;

    setState(() {
      _isSubmitting = true;
      _errorMessage = null;
    });

    try {
      final entry = await widget.provider.addVisitor(
        visitorName: _nameController.text,
        phone: _phoneController.text,
        flatNumber: _flatController.text,
        residentName: _residentNameController.text,
        purpose: _purpose,
        checkInNow: _checkInNow,
        entryDate: _entryDate,
        vehicleNumber: _vehicleController.text,
        notes: _notesController.text,
      );

      _nameController.clear();
      _phoneController.clear();
      _residentNameController.clear();
      _flatController.clear();
      _vehicleController.clear();
      _notesController.clear();

      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          content: Text('Gate pass ${entry.passCode} created for ${entry.visitorName}'),
        ),
      );
      widget.onRegistered();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _errorMessage = e.message);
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

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
      children: [
        Text(
          'Register Visitor',
          style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 4),
        Text(
          'Enter visitor, resident, purpose, and entry details to issue a gate pass.',
          style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
        ),
        const SizedBox(height: 20),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextFormField(
                    controller: _nameController,
                    textInputAction: TextInputAction.next,
                    decoration: const InputDecoration(
                      labelText: 'Visitor Name',
                      hintText: 'e.g. Rohan Verma',
                      prefixIcon: Icon(Icons.person_outline),
                    ),
                    validator: (v) => (v == null || v.trim().length < 2)
                        ? 'Visitor name must be at least 2 characters'
                        : null,
                  ),
                  const SizedBox(height: 14),
                  TextFormField(
                    controller: _phoneController,
                    keyboardType: TextInputType.phone,
                    textInputAction: TextInputAction.next,
                    decoration: const InputDecoration(
                      labelText: 'Phone Number',
                      hintText: '10 to 15 digits',
                      prefixIcon: Icon(Icons.phone_outlined),
                    ),
                    validator: (v) {
                      final digits = (v ?? '').replaceAll(RegExp(r'[\s\-()+]'), '');
                      if (!RegExp(r'^\d{10,15}$').hasMatch(digits)) {
                        return 'Enter a valid 10 to 15 digit phone number';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 14),
                  LayoutBuilder(
                    builder: (context, constraints) {
                      final wide = constraints.maxWidth >= 560;
                      final residentField = TextFormField(
                        controller: _residentNameController,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: 'Resident Name',
                          hintText: 'e.g. Harini S',
                          prefixIcon: Icon(Icons.badge_outlined),
                        ),
                        validator: (v) => (v == null || v.trim().length < 2)
                            ? 'Enter resident name (min 2 chars)'
                            : null,
                      );
                      final flatField = TextFormField(
                        controller: _flatController,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: 'Flat / Villa No.',
                          hintText: 'e.g. A-204',
                          prefixIcon: Icon(Icons.home_outlined),
                        ),
                        validator: (v) =>
                            (v == null || v.trim().isEmpty) ? 'Enter flat number' : null,
                      );

                      if (wide) {
                        return Row(
                          children: [
                            Expanded(child: residentField),
                            const SizedBox(width: 14),
                            Expanded(child: flatField),
                          ],
                        );
                      }
                      return Column(
                        children: [
                          residentField,
                          const SizedBox(height: 14),
                          flatField,
                        ],
                      );
                    },
                  ),
                  const SizedBox(height: 14),
                  LayoutBuilder(
                    builder: (context, constraints) {
                      final wide = constraints.maxWidth >= 560;
                      final dateTile = InkWell(
                        onTap: _pickEntryDate,
                        borderRadius: BorderRadius.circular(14),
                        child: InputDecorator(
                          decoration: const InputDecoration(
                            labelText: 'Entry Date',
                            prefixIcon: Icon(Icons.calendar_today_outlined),
                          ),
                          child: Text(_formatEntryDate(_entryDate)),
                        ),
                      );
                      final vehicleField = TextFormField(
                        controller: _vehicleController,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: 'Vehicle Number (Optional)',
                          hintText: 'e.g. TN 37 AB 4412',
                          prefixIcon: Icon(Icons.directions_car_outlined),
                        ),
                      );
                      if (wide) {
                        return Row(
                          children: [
                            Expanded(child: dateTile),
                            const SizedBox(width: 14),
                            Expanded(child: vehicleField),
                          ],
                        );
                      }
                      return Column(
                        children: [
                          dateTile,
                          const SizedBox(height: 14),
                          vehicleField,
                        ],
                      );
                    },
                  ),
                  const SizedBox(height: 14),
                  TextFormField(
                    controller: _notesController,
                    textInputAction: TextInputAction.done,
                    decoration: const InputDecoration(
                      labelText: 'Entry Notes (Optional)',
                      hintText: 'e.g. Package delivery at main gate',
                      prefixIcon: Icon(Icons.notes_outlined),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    'Visit Purpose',
                    style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    children: VisitorPurpose.values.map((purpose) {
                      final selected = _purpose == purpose;
                      return ChoiceChip(
                        label: Text(purpose.label),
                        selected: selected,
                        onSelected: (_) => setState(() => _purpose = purpose),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 18),
                  SwitchListTile.adaptive(
                    contentPadding: EdgeInsets.zero,
                    title: const Text(
                      'Check in immediately',
                      style: TextStyle(fontWeight: FontWeight.w600),
                    ),
                    subtitle: Text(
                      _checkInNow
                          ? 'Marks visitor as currently inside the gate'
                          : 'Saves as pre-approved / expected arrival',
                    ),
                    value: _checkInNow,
                    onChanged: (val) => setState(() => _checkInNow = val),
                  ),
                  if (_errorMessage != null) ...[
                    const SizedBox(height: 10),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: colors.error.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        _errorMessage!,
                        style: TextStyle(color: colors.error, fontWeight: FontWeight.w600),
                      ),
                    ),
                  ],
                  const SizedBox(height: 18),
                  SizedBox(
                    width: double.infinity,
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        gradient: AppTheme.brandGradient,
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: FilledButton.icon(
                        onPressed: _isSubmitting ? null : _submit,
                        style: FilledButton.styleFrom(
                          backgroundColor: Colors.transparent,
                          shadowColor: Colors.transparent,
                          padding: const EdgeInsets.symmetric(vertical: 15),
                        ),
                        icon: const Icon(Icons.qr_code_2),
                        label: Text(
                          _isSubmitting ? 'Saving Visitor...' : 'Generate Gate Pass',
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}
