import 'package:api_caffeine/core/error/result.dart';

import '../models/mcp_server.dart';

abstract interface class McpServerRepository {
  Future<Result<List<McpServer>>> list(String projectId);
  Future<Result<McpServer>> create({
    required String projectId,
    required McpServerDraft draft,
    int? position,
  });
  Future<Result<McpServer>> update({
    required String projectId,
    required String id,
    required McpServerDraft draft,
    int? position,
  });
  Future<Result<void>> delete({
    required String projectId,
    required String id,
  });
}
