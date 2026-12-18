import 'package:freezed_annotation/freezed_annotation.dart';
import 'package:api_caffeine/modules/environments/models/environment_variable.dart';

part 'environment.freezed.dart';
part 'environment.g.dart';

@freezed
abstract class Environment with _$Environment {
  const Environment._();

  const factory Environment({
    required String id,
    required String projectId,
    required String name,
    @Default(false) bool isProduction,

    /// Row version for optimistic concurrency (bumped by the database).
    @Default(1) int version,
    @Default([]) List<EnvironmentVariable> variables,
  }) = _Environment;

  factory Environment.fromJson(Map<String, dynamic> json) =>
      _$EnvironmentFromJson(json);

  /// `key -> value` of the enabled variables. A later row wins over an
  /// earlier one with the same key. Secrets that are not set on this device
  /// are left out, so `{{key}}` stays unresolved instead of sending the
  /// placeholder.
  Map<String, String> get values => {
    for (final v in variables)
      if (v.enabled && !v.missingOnDevice && v.key.trim().isNotEmpty)
        v.key.trim(): v.value,
  };
}
