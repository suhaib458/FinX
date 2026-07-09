import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../ui/screens/splash_screen.dart';
import '../../ui/screens/auth_screen.dart';
import '../../ui/screens/onboarding_screen.dart';
import '../../ui/screens/dashboard_screen.dart';
import '../../ui/screens/settings_screen.dart';
import '../../providers/auth_provider.dart';
import '../../providers/user_provider.dart';

final appRouterProvider = Provider<GoRouter>((ref) {
  final authState = ref.watch(authStateProvider);
  final userState = ref.watch(userProvider);

  return GoRouter(
    initialLocation: '/',
    redirect: (BuildContext context, GoRouterState state) {
      final isAuthLoading = authState.isLoading;
      final isUserLoading = userState.isLoading;
      final isGoingToAuth = state.matchedLocation == '/auth';
      final isGoingToSplash = state.matchedLocation == '/';

      if (isAuthLoading) {
        return isGoingToSplash ? null : '/';
      }

      final isAuthenticated = authState.value != null;

      if (!isAuthenticated) {
        return isGoingToAuth ? null : '/auth';
      }

      // If user doc is still loading, do not redirect them away from auth/splash
      if (isUserLoading) {
        if (isGoingToAuth || isGoingToSplash) return null;
        return '/';
      }

      final appUser = userState.value;
      if (appUser == null) {
        // Authenticated but no user doc yet. Keep them on auth or splash until created.
        if (isGoingToAuth || isGoingToSplash) return null;
        return '/';
      }

      final isPhoneVerified = appUser.phoneVerified;
      final isOnboardingCompleted = appUser.onboardingCompleted;

      if (!isPhoneVerified) {
        return isGoingToAuth ? null : '/auth';
      }

      if (!isOnboardingCompleted) {
        final isGoingToOnboarding = state.matchedLocation == '/onboarding';
        return isGoingToOnboarding ? null : '/onboarding';
      }

      // If fully authenticated, verified, and onboarded, but trying to go to splash/auth/onboarding
      if (isGoingToAuth || isGoingToSplash || state.matchedLocation == '/onboarding') {
        return '/dashboard';
      }

      return null;
    },
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/auth',
        builder: (context, state) => const AuthScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => const OnboardingScreen(),
      ),
      GoRoute(
        path: '/dashboard',
        builder: (context, state) => const DashboardScreen(),
      ),
      GoRoute(
        path: '/settings',
        builder: (context, state) => const SettingsScreen(),
      ),
    ],
  );
});
