import 'package:go_router/go_router.dart';
import 'package:api_caffeine/modules/pipelines/screens/pipelines_screen.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_collection_launch.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_request_launch.dart';

final pipelinesRoutes = <RouteBase>[
  GoRoute(
    path: '/pipelines',
    builder: (context, state) => PipelinesScreen(
      initialCollection: state.extra is PipelineCollectionLaunch
          ? state.extra as PipelineCollectionLaunch
          : null,
      initialRequest: state.extra is PipelineRequestLaunch
          ? state.extra as PipelineRequestLaunch
          : null,
    ),
  ),
];
