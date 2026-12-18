// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'audit_entry.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

_AuditEntry _$AuditEntryFromJson(Map<String, dynamic> json) => _AuditEntry(
  id: json['id'] as String,
  organizationId: json['organization_id'] as String,
  projectId: json['project_id'] as String?,
  actorId: json['actor_id'] as String?,
  action: json['action'] as String,
  entityType: json['entity_type'] as String,
  entityId: json['entity_id'] as String?,
  metadata: json['metadata'] as Map<String, dynamic>? ?? const {},
  createdAt: DateTime.parse(json['created_at'] as String),
);

Map<String, dynamic> _$AuditEntryToJson(_AuditEntry instance) =>
    <String, dynamic>{
      'id': instance.id,
      'organization_id': instance.organizationId,
      'project_id': instance.projectId,
      'actor_id': instance.actorId,
      'action': instance.action,
      'entity_type': instance.entityType,
      'entity_id': instance.entityId,
      'metadata': instance.metadata,
      'created_at': instance.createdAt.toIso8601String(),
    };
