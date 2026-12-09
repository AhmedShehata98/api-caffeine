class PipelineRequestLaunch {
  const PipelineRequestLaunch({
    required this.workspaceId,
    required this.collectionId,
    required this.requestId,
  });
  final String workspaceId;
  final String collectionId;
  final String requestId;
}
