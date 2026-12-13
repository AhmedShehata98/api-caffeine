import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/app/router/app_router.dart';
import 'package:api_caffeine/modules/mcp_lab/mcp_lab.dart';
import 'package:api_caffeine/modules/pipelines/pipelines.dart';
import 'package:window_manager/window_manager.dart';

import 'desktop_close_coordinator.dart';

/// Installed once by main, before the application can open MCP sessions.
/// Widget tests do not register native listeners or load window FFI.
void installDesktopCloseHandler(ProviderContainer container) {
  final window = WindowManager.instance.getCurrent();
  if (window == null) return;
  late ListenerId listener;
  late DesktopCloseCoordinator coordinator;
  void onEvent(WindowEvent event) {
    if (event is WindowCloseRequestedEvent && !coordinator.allowNativeClose) {
      event.request.cancel();
      unawaited(coordinator.requestClose());
    }
  }

  coordinator = DesktopCloseCoordinator(
    confirmClose: () async {
      if (!container.read(pipelineDraftRegistryProvider.exists)) return true;
      final context = container
          .read(appRouterProvider)
          .routerDelegate
          .navigatorKey
          .currentContext;
      return context != null && await confirmLeavingPipelines(context);
    },
    shutdown: () => container.read(mcpSessionOwnerProvider).shutdownForExit(),
    closeWindow: () {
      // A new edit may have started during asynchronous session cleanup.
      if (container.read(pipelineDraftRegistryProvider.exists)) {
        final drafts = container.read(pipelineDraftRegistryProvider);
        if (drafts.editing || drafts.pending.isNotEmpty) return false;
      }
      // Remove the interceptor even when native events arrive asynchronously.
      window.removeListener(listener);
      try {
        final closed = window.close();
        if (!closed) listener = window.addListener(onEvent);
        return closed;
      } on Object {
        listener = window.addListener(onEvent);
        rethrow;
      }
    },
    reportFailure: (failure) => FlutterError.reportError(
      FlutterErrorDetails(
        exception: failure,
        library: 'API Caffeine desktop shutdown',
      ),
    ),
  );
  listener = window.addListener(onEvent);
}
