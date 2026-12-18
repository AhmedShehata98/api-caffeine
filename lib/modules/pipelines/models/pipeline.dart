/// A saved pipeline definition belonging to a project.
class Pipeline {
  const Pipeline({
    required this.id,
    required this.projectId,
    required this.name,
    required this.formatVersion,
    required this.revision,
    required this.definition,
  });

  final String id;
  final String projectId;
  final String name;
  final int formatVersion;
  final int revision;
  final Map<String, dynamic> definition;

  factory Pipeline.fromRow(Map<String, dynamic> row) => Pipeline(
    id: row['id'] as String,
    projectId: row['project_id'] as String,
    name: row['name'] as String,
    formatVersion: row['format_version'] as int,
    revision: row['version'] as int,
    definition: Map<String, dynamic>.from(row['definition'] as Map),
  );
}
