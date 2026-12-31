import 'package:material_ui/material_ui.dart';

import '../providers/visitor_provider.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';

class QrScannerScreen extends StatefulWidget {
  const QrScannerScreen({super.key, required this.provider});

  final VisitorProvider provider;

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  final _tokenController = TextEditingController();
  bool _isVerifying = false;
  String? _resultMessage;
  bool _isSuccess = false;

  @override
  void dispose() {
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _verify([String? overrideToken]) async {
    final token = (overrideToken ?? _tokenController.text).trim();
    if (token.isEmpty) {
      setState(() {
        _isSuccess = false;
        _resultMessage = 'Scan or enter a QR pass token first.';
      });
      return;
    }

    setState(() {
      _isVerifying = true;
      _resultMessage = null;
    });

    try {
      final verified = await widget.provider.verifyQrPass(token);
      if (!mounted) return;
      setState(() {
        _isSuccess = true;
        _resultMessage =
            'Verified! ${verified.visitorName} (Flat ${verified.flatNumber}) checked in.';
      });
      _tokenController.clear();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _isSuccess = false;
        _resultMessage = e.message;
      });
    } finally {
      if (mounted) {
        setState(() => _isVerifying = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;

    return Scaffold(
      appBar: AppBar(title: const Text('QR Gate Verification')),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 540),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 28),
            children: [
              Text(
                'Scan Visitor QR Pass',
                style: theme.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 4),
              Text(
                'Verifies single-use QR passes and rejects duplicate or expired tokens.',
                style: theme.textTheme.bodyMedium?.copyWith(color: colors.onSurfaceVariant),
              ),
              const SizedBox(height: 18),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      TextField(
                        controller: _tokenController,
                        decoration: const InputDecoration(
                          labelText: 'QR Pass Token',
                          hintText: 'e.g. VISQR-4A91BC...',
                          prefixIcon: Icon(Icons.qr_code_scanner),
                        ),
                      ),
                      const SizedBox(height: 16),
                      if (_resultMessage != null) ...[
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: (_isSuccess ? Colors.green : colors.error)
                                .withValues(alpha: 0.1),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Text(
                            _resultMessage!,
                            style: TextStyle(
                              color: _isSuccess ? Colors.green.shade800 : colors.error,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        const SizedBox(height: 14),
                      ],
                      SizedBox(
                        width: double.infinity,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: AppTheme.brandGradient,
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: FilledButton.icon(
                            onPressed: _isVerifying ? null : () => _verify(),
                            style: FilledButton.styleFrom(
                              backgroundColor: Colors.transparent,
                              shadowColor: Colors.transparent,
                              padding: const EdgeInsets.symmetric(vertical: 15),
                            ),
                            icon: const Icon(Icons.verified_outlined),
                            label: Text(
                              _isVerifying ? 'Verifying...' : 'Verify & Check In',
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                        ),
                      ),
                    ],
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
