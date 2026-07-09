import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_app/core/l10n/app_localizations.dart';
import '../../providers/auth_provider.dart';
import '../../providers/user_provider.dart';
import '../../models/onboarding_profile.dart';

class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});

  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  final _incomeController = TextEditingController();
  final _goalController = TextEditingController();
  String _preferredLanguage = 'en';
  bool _notificationsEnabled = true;
  String _currency = 'USD';
  bool _isLoading = false;

  void _submit() async {
    final income = num.tryParse(_incomeController.text) ?? 0;
    if (income <= 0 || _goalController.text.isEmpty) return;

    setState(() => _isLoading = true);
    try {
      final user = ref.read(authStateProvider).value;
      if (user != null) {
        final profile = OnboardingProfile(
          financialGoal: _goalController.text,
          monthlyIncome: income,
          preferredLanguage: _preferredLanguage,
          notificationsEnabled: _notificationsEnabled,
          currency: _currency,
        );
        
        final userService = ref.read(userServiceProvider);
        await userService.updateOnboardingProfile(user.uid, profile);
        // The router will automatically redirect to dashboard because userProvider will emit new state
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    
    return Scaffold(
      appBar: AppBar(title: Text(l10n.onboardingTitle)),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          children: [
            TextField(
              controller: _incomeController,
              decoration: InputDecoration(labelText: l10n.monthlyIncome),
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _goalController,
              decoration: InputDecoration(labelText: l10n.financialGoal),
            ),
            const SizedBox(height: 20),
            DropdownButtonFormField<String>(
              initialValue: _currency,
              decoration: InputDecoration(labelText: l10n.currency),
              items: const [
                DropdownMenuItem(value: 'USD', child: Text('USD')),
                DropdownMenuItem(value: 'JOD', child: Text('JOD')),
                DropdownMenuItem(value: 'SAR', child: Text('SAR')),
                DropdownMenuItem(value: 'AED', child: Text('AED')),
              ],
              onChanged: (v) => setState(() => _currency = v ?? 'USD'),
            ),
            const SizedBox(height: 20),
            DropdownButtonFormField<String>(
              initialValue: _preferredLanguage,
              decoration: InputDecoration(labelText: l10n.preferredLanguage),
              items: const [
                DropdownMenuItem(value: 'en', child: Text('English')),
                DropdownMenuItem(value: 'ar', child: Text('Arabic')),
              ],
              onChanged: (v) => setState(() => _preferredLanguage = v ?? 'en'),
            ),
            const SizedBox(height: 20),
            SwitchListTile(
              title: const Text('Enable Notifications'),
              value: _notificationsEnabled,
              onChanged: (v) => setState(() => _notificationsEnabled = v),
            ),
            const SizedBox(height: 30),
            if (_isLoading) const CircularProgressIndicator()
            else ElevatedButton(
              onPressed: _submit,
              child: Text(l10n.continueBtn),
            )
          ],
        ),
      ),
    );
  }
}
