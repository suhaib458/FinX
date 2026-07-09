import 'package:cloud_firestore/cloud_firestore.dart';
import '../models/app_user.dart';
import '../models/onboarding_profile.dart';

class UserService {
  final FirebaseFirestore _db = FirebaseFirestore.instance;

  Future<AppUser?> getUser(String uid) async {
    final doc = await _db.collection('users').doc(uid).get();
    if (!doc.exists) return null;
    return AppUser.fromMap(uid, doc.data()!);
  }

  Stream<AppUser?> watchUser(String uid) {
    return _db.collection('users').doc(uid).snapshots().map((doc) {
      if (!doc.exists) return null;
      return AppUser.fromMap(uid, doc.data()!);
    });
  }

  Future<void> createInitialUserProfile(String uid, String email, String? displayName) async {
    final doc = await _db.collection('users').doc(uid).get();
    if (!doc.exists) {
      // Create user without protected fields
      await _db.collection('users').doc(uid).set({
        'email': email,
        if (displayName != null) 'displayName': displayName,
        'onboardingCompleted': false,
        'createdAt': DateTime.now().toIso8601String(),
      });
    }
  }

  Future<void> updateOnboardingProfile(String uid, OnboardingProfile profile) async {
    // Write only safe nested fields
    await _db.collection('users').doc(uid).update(profile.toMap());
  }

  Future<void> markWelcomeSeen(String uid) async {
    await _db.collection('users').doc(uid).update({
      'welcomeCardSeen': true,
    });
  }
}
