import 'package:dio/dio.dart';
import 'package:firebase_auth/firebase_auth.dart';

const String apiBaseUrl = String.fromEnvironment('FINX_API_BASE_URL', defaultValue: 'http://localhost:3000');

class ApiClient {
  static final ApiClient _instance = ApiClient._internal();
  late Dio _dio;

  factory ApiClient() {
    return _instance;
  }

  ApiClient._internal() {
    _dio = Dio(BaseOptions(
      baseUrl: apiBaseUrl,
      connectTimeout: const Duration(seconds: 10),
      receiveTimeout: const Duration(seconds: 15),
    ));

    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final user = FirebaseAuth.instance.currentUser;
          if (user != null) {
            try {
              final token = await user.getIdToken();
              if (token != null) {
                options.headers['Authorization'] = 'Bearer $token';
              }
            } catch (e) {
              // Failed to get token, proceed without it or handle appropriately
            }
          }
          return handler.next(options);
        },
        onError: (DioException e, handler) {
          // Gracefully handle common errors without logging sensitive data
          final statusCode = e.response?.statusCode;
          if (statusCode == 401 || statusCode == 403) {
            // Unauthenticated / Unauthorized
          } else if (statusCode == 429) {
            // Rate limit exceeded
          } else if (statusCode == 500) {
            // Internal server error
          }
          return handler.next(e);
        },
      ),
    );
  }

  Dio get dio => _dio;
}
