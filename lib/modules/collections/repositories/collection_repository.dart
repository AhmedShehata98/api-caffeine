import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/collections/models/collection.dart';

abstract interface class CollectionRepository {
  Future<Result<List<Collection>>> list(String projectId);

  Future<Result<Collection>> create({
    required String projectId,
    required String name,
    required int position,
  });

  /// With [expectedVersion] the rename only applies when nobody changed the
  /// collection since; otherwise it fails with `ConflictFailure`.
  Future<Result<Collection>> rename(
    String id,
    String name, {
    int? expectedVersion,
  });

  /// Deletes the collection and, by cascade, its requests.
  Future<Result<void>> delete(String id);

  /// Copies the collection and all its requests under [newName].
  Future<Result<Collection>> duplicate(String id, String newName);
}
