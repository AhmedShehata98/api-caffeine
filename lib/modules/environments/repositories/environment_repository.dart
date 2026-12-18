import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/environments/models/environment.dart';
import 'package:api_caffeine/modules/environments/models/environment_variable.dart';

abstract interface class EnvironmentRepository {
  Future<Result<List<Environment>>> list(String projectId);

  Future<Result<Environment>> create({
    required String projectId,
    required String name,
  });

  /// With [expectedVersion] the update only applies when nobody changed the
  /// environment since it was loaded; otherwise it fails with `ConflictFailure`.
  Future<Result<Environment>> rename(
    String id,
    String name, {
    int? expectedVersion,
  });

  Future<Result<Environment>> setProduction(
    String id,
    bool isProduction, {
    int? expectedVersion,
  });

  /// Replaces the variable rows (`env_vars`): rows with an id are updated,
  /// rows without one are inserted, rows that are missing are deleted.
  Future<Result<Environment>> saveVariables(
    String id,
    List<EnvironmentVariable> variables,
  );

  Future<Result<void>> delete(String id);
}
