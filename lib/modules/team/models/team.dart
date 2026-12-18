import 'package:freezed_annotation/freezed_annotation.dart';

part 'team.freezed.dart';
part 'team.g.dart';

enum TeamRole {
  lead,
  member;

  bool get isLead => this == lead;
}

@freezed
abstract class Team with _$Team {
  const factory Team({
    required String id,
    required String organizationId,
    required String name,
  }) = _Team;

  factory Team.fromJson(Map<String, dynamic> json) => _$TeamFromJson(json);
}

@freezed
abstract class TeamMember with _$TeamMember {
  const factory TeamMember({
    required String userId,
    required TeamRole role,
    String? name,
    String? email,
    String? avatarUrl,
  }) = _TeamMember;
}
