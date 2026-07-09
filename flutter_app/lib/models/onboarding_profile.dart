class OnboardingProfile {
  final String financialGoal;
  final num monthlyIncome;
  final String preferredLanguage;
  final bool notificationsEnabled;
  final String currency;

  OnboardingProfile({
    required this.financialGoal,
    required this.monthlyIncome,
    required this.preferredLanguage,
    required this.notificationsEnabled,
    required this.currency,
  });

  Map<String, dynamic> toMap() {
    return {
      'financialProfile': {
        'monthlyIncome': monthlyIncome,
        'mainGoal': financialGoal,
      },
      'preferences': {
        'language': preferredLanguage,
        'notifications': notificationsEnabled,
        'currency': currency,
      },
      'onboardingCompleted': true,
      'updatedAt': DateTime.now().toIso8601String(),
    };
  }
}
