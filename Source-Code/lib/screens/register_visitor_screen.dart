import 'package:material_ui/material_ui.dart';

import '../models/visitor_entry.dart';
import '../providers/visitor_provider.dart';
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
  final _flatController = TextEditingController();
  final _vehicleController = TextEditingController();

  VisitorPurpose _purpose = VisitorPurpose.guest;
  bool _checkInNow = true;

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    _flatController.dispose();
    _vehicleController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;

    final entry = await widget.provider.addVisitor(
      visitorName: _nameController.text,
      phone: _phoneController.text,
      flatNumber: _flatController.text,
      purpose: _purpose,
      checkInNow: _checkInNow,
      vehicleNumber: _vehicleController.text,
    );

    _nameController.clear();
    _phoneController.clear();
    _flatController.clear();
    _vehicleController.clear();

    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        content: Text('Gate pass ${entry.passCode} created for ${entry.visitorName}'),
      ),
    );
    widget.onRegistered();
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
          'Create an instant gate pass or pre-approve an expected visitor.',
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
                    validator: (v) =>
                        (v == null || v.trim().isEmpty) ? 'Enter visitor name' : null,
                  ),
                  const SizedBox(height: 14),
                  LayoutBuilder(
                    builder: (context, constraints) {
                      final wide = constraints.maxWidth >= 560;
                      final phoneField = TextFormField(
                        controller: _phoneController,
                        keyboardType: TextInputType.phone,
                        textInputAction: TextInputAction.next,
                        decoration: const InputDecoration(
                          labelText: 'Phone Number',
                          hintText: '10-digit mobile',
                          prefixIcon: Icon(Icons.phone_outlined),
                        ),
                        validator: (v) => (v == null || v.trim().length < 7)
                            ? 'Enter valid phone number'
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
                            Expanded(child: phoneField),
                            const SizedBox(width: 14),
                            Expanded(child: flatField),
                          ],
                        );
                      }
                      return Column(
                        children: [
                          phoneField,
                          const SizedBox(height: 14),
                          flatField,
                        ],
                      );
                    },
                  ),
                  const SizedBox(height: 14),
                  TextFormField(
                    controller: _vehicleController,
                    textInputAction: TextInputAction.done,
                    decoration: const InputDecoration(
                      labelText: 'Vehicle Number (Optional)',
                      hintText: 'e.g. TN 37 AB 4412',
                      prefixIcon: Icon(Icons.directions_car_outlined),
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
                  const SizedBox(height: 18),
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
                          padding: const EdgeInsets.symmetric(vertical: 15),
                        ),
                        icon: const Icon(Icons.qr_code_2),
                        label: const Text(
                          'Generate Gate Pass',
                          style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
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
