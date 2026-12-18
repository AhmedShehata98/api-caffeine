// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'environment.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_Environment _$EnvironmentFromJson(Map<String, dynamic> json) => _Environment(
  id: json['id'] as String,
  projectId: json['project_id'] as String,
  name: json['name'] as String,
  isProduction: json['is_production'] as bool? ?? false,
  version: (json['version'] as num?)?.toInt() ?? 1,
  variables:
      (json['variables'] as List<dynamic>?)
          ?.map((e) => EnvironmentVariable.fromJson(e as Map<String, dynamic>))
          .toList() ??
      const [],
);

Map<String, dynamic> _$EnvironmentToJson(_Environment instance) =>
    <String, dynamic>{
      'id': instance.id,
      'project_id': instance.projectId,
      'name': instance.name,
      'is_production': instance.isProduction,
      'version': instance.version,
      'variables': instance.variables,
    };
