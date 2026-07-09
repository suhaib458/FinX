import '../core/network/api_client.dart';
import 'package:dio/dio.dart';

class PhoneVerificationService {
  final ApiClient _apiClient = ApiClient();

  Future<bool> sendOtp(String phoneNumber) async {
    try {
      final response = await _apiClient.dio.post('/api/phone/send-otp', data: {
        'phoneNumber': phoneNumber,
      });
      return response.statusCode == 200 && response.data['success'] == true;
    } on DioException catch (_) {
      return false;
    }
  }

  Future<bool> verifyOtp(String phoneNumber, String code) async {
    try {
      final response = await _apiClient.dio.post('/api/phone/verify-otp', data: {
        'phoneNumber': phoneNumber,
        'code': code,
      });
      return response.statusCode == 200 && response.data['success'] == true;
    } on DioException catch (_) {
      return false;
    }
  }
}
