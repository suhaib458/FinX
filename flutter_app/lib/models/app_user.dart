class AppUser {
  final String uid;
  final String email;
  final String? displayName;
  final bool phoneVerified;
  final bool onboardingCompleted;

  AppUser({
    required this.uid,
    required this.email,
    this.displayName,
    this.phoneVerified = false,
    this.onboardingCompleted = false,
  });

  factory AppUser.fromMap(String uid, Map<String, dynamic> data) {
    return AppUser(
      uid: uid,
      email: data['email'] ?? '',
      displayName: data['displayName'],
      phoneVerified: data['phoneVerified'] ?? false,
      onboardingCompleted: data['onboardingCompleted'] ?? false,
    );
  }

  Map<String, dynamic> toMap() {
    return {
      'email': email,
      if (displayName != null) 'displayName': displayName,
      'phoneVerified': phoneVerified,
      'onboardingCompleted': onboardingCompleted,
      'updatedAt': DateTime.now().toIso8601String(),
    };
  }
}
