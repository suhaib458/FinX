import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_app/core/l10n/app_localizations.dart';
import '../../providers/auth_provider.dart';
import '../../providers/user_provider.dart';
import '../../services/phone_verification_service.dart';

class AuthScreen extends ConsumerStatefulWidget {
  const AuthScreen({super.key});

  @override
  ConsumerState<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends ConsumerState<AuthScreen> {
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  final _displayNameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();

  bool _isLogin = true;
  bool _isLoading = false;

  void _submit() async {
    setState(() => _isLoading = true);
    try {
      final authService = ref.read(authServiceProvider);
      final userService = ref.read(userServiceProvider);
      
      if (_isLogin) {
        await authService.signInWithEmailAndPassword(_emailController.text, _passwordController.text);
      } else {
        if (_passwordController.text != _confirmPasswordController.text) {
          throw Exception(AppLocalizations.of(context)?.passwordsDoNotMatch ?? "Passwords do not match");
        }
        final cred = await authService.createUserWithEmailAndPassword(_emailController.text, _passwordController.text);
        if (cred.user != null) {
          await userService.createInitialUserProfile(cred.user!.uid, cred.user!.email!, _displayNameController.text);
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  void _googleSignIn() async {
    setState(() => _isLoading = true);
    try {
      final authService = ref.read(authServiceProvider);
      final userService = ref.read(userServiceProvider);
      final cred = await authService.signInWithGoogle();
      if (cred?.user != null) {
        await userService.createInitialUserProfile(cred!.user!.uid, cred.user!.email!, cred.user!.displayName);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  void _sendOtp() async {
    setState(() => _isLoading = true);
    final svc = PhoneVerificationService();
    final ok = await svc.sendOtp(_phoneController.text);
    if (mounted) {
      setState(() => _isLoading = false);
      if (ok) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('OTP Sent')));
      } else {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppLocalizations.of(context)?.failedToSendOtp ?? 'Failed to send OTP')));
      }
    }
  }

  void _verifyOtp() async {
    setState(() => _isLoading = true);
    final svc = PhoneVerificationService();
    final ok = await svc.verifyOtp(_phoneController.text, _otpController.text);
    if (mounted) {
      setState(() => _isLoading = false);
      if (ok) {
        // Backend marks user phone as verified. GoRouter will react to Firestore update via UserProvider.
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Phone Verified')));
      } else {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppLocalizations.of(context)?.invalidOtp ?? 'Invalid OTP')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authStateProvider).value;
    final appUser = ref.watch(userProvider).value;
    final l10n = AppLocalizations.of(context)!;

    if (user != null && appUser != null && !appUser.phoneVerified) {
      return Scaffold(
        appBar: AppBar(title: Text(l10n.verifyPhone)),
        body: Padding(
          padding: const EdgeInsets.all(16.0),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              TextField(
                controller: _phoneController,
                decoration: InputDecoration(labelText: l10n.phoneNumber),
              ),
              const SizedBox(height: 10),
              ElevatedButton(
                onPressed: _isLoading ? null : _sendOtp,
                child: Text(l10n.sendCode),
              ),
              const SizedBox(height: 20),
              TextField(
                controller: _otpController,
                decoration: InputDecoration(labelText: l10n.verifyCode),
              ),
              const SizedBox(height: 10),
              ElevatedButton(
                onPressed: _isLoading ? null : _verifyOtp,
                child: Text(l10n.verifyPhone),
              ),
            ],
          ),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(_isLogin ? l10n.login : l10n.signup)),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16.0),
        child: Column(
          children: [
            if (!_isLogin)
              TextField(
                controller: _displayNameController,
                decoration: InputDecoration(labelText: l10n.displayName),
              ),
            TextField(
              controller: _emailController,
              decoration: InputDecoration(labelText: l10n.email),
            ),
            TextField(
              controller: _passwordController,
              decoration: InputDecoration(labelText: l10n.password),
              obscureText: true,
            ),
            if (!_isLogin)
              TextField(
                controller: _confirmPasswordController,
                decoration: InputDecoration(labelText: l10n.confirmPassword),
                obscureText: true,
              ),
            const SizedBox(height: 20),
            if (_isLoading) const CircularProgressIndicator()
            else ElevatedButton(
              onPressed: _submit,
              child: Text(_isLogin ? l10n.login : l10n.signup),
            ),
            TextButton(
              onPressed: () => setState(() => _isLogin = !_isLogin),
              child: Text(_isLogin ? l10n.toggleSignup : l10n.toggleLogin),
            ),
            const Divider(),
            ElevatedButton(
              onPressed: _isLoading ? null : _googleSignIn,
              child: Text(l10n.googleSignIn),
            )
          ],
        ),
      ),
    );
  }
}
