import 'package:freezed_annotation/freezed_annotation.dart';
import 'package:api_caffeine/modules/project/models/project_role.dart';

part 'project_member.freezed.dart';

/// A person with a direct role on a project.
@freezed
abstract class ProjectMember with _$ProjectMember {
  const factory ProjectMember({
    required String userId,
    required ProjectRole role,
    String? name,
    String? email,
    String? avatarUrl,
  }) = _ProjectMember;
}

/// A team that has a role on a project.
@freezed
abstract class ProjectTeamAccess with _$ProjectTeamAccess {
  const factory ProjectTeamAccess({
    required String teamId,
    required String teamName,
    required ProjectRole role,
  }) = _ProjectTeamAccess;
}
