/// The user's effective role in a project (highest of the direct and the
/// team-based role; organization owners and admins count as editors).
enum ProjectRole {
  viewer,
  editor;

  bool get canEdit => this == editor;

  static ProjectRole? parse(Object? value) => switch (value) {
    'editor' => editor,
    'viewer' => viewer,
    _ => null,
  };
}
