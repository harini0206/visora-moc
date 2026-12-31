import 'package:material_ui/material_ui.dart';

Future<String?> showApprovalRemarksDialog(
  BuildContext context, {
  required String visitorName,
  required bool approve,
}) {
  final controller = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (dialogContext) {
      return AlertDialog(
        title: Text(approve ? 'Approve $visitorName?' : 'Reject $visitorName?'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(
            labelText: 'Remarks (Optional)',
            hintText: 'e.g. Allow at main gate / Not expecting today',
          ),
          maxLines: 2,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(controller.text),
            child: Text(approve ? 'Approve' : 'Reject'),
          ),
        ],
      );
    },
  );
}
