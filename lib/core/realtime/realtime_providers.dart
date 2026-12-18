import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/realtime/project_realtime.dart';

/// Builds the realtime channel of a project. Overridable in tests.
final projectRealtimeFactoryProvider =
    Provider<ProjectRealtime Function(String projectId)>((ref) {
      final SupabaseClient client = ref.watch(supabaseClientProvider);
      return (projectId) => ProjectRealtime(client, projectId);
    });
