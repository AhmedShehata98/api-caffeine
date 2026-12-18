import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/widgets/notice_banner.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/requests/models/send_state.dart';
import 'package:api_caffeine/modules/requests/providers/request_providers.dart';
import 'package:api_caffeine/modules/requests/widgets/response_result_view.dart';

/// Response pane: idle, loading, error and the Body / Headers result views.
class ResponseViewer extends ConsumerWidget {
  const ResponseViewer({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return switch (ref.watch(sendStateProvider)) {
      SendIdle() => const _Message(
        icon: Icons.send_outlined,
        text: 'Send a request to see the response.',
      ),
      SendLoading() => const _Loading(),
      SendFailed(:final failure) when failure is MissingSecretFailure =>
        MotionReveal(
          child: Padding(
            padding: const EdgeInsets.all(AppSpacing.lg),
            child: Align(
              alignment: Alignment.topCenter,
              child: NoticeBanner(
                icon: Icons.visibility_off_outlined,
                message: failure.message,
                actionLabel: 'Open Environments',
                onAction: () => context.go('/environments'),
              ),
            ),
          ),
        ),
      SendFailed(:final failure) => MotionReveal(
        child: _Message(
          icon: Icons.error_outline,
          text: failure.message,
          isError: true,
        ),
      ),
      SendSuccess(:final response, :final schemaTest) => ResponseResultView(
        key: ObjectKey(response),
        response: response,
        schemaTest: schemaTest,
        currentSchema: ref.watch(requestDraftProvider).responseSchemaSource,
        onEditSchema: () =>
            ref.read(schemaEditorRequestProvider.notifier).open(),
      ),
    };
  }
}

class _Message extends ConsumerWidget {
  const _Message({
    required this.icon,
    required this.text,
    this.isError = false,
  });

  final IconData icon;
  final String text;
  final bool isError;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scheme = Theme.of(context).colorScheme;
    final color = isError ? scheme.error : scheme.primary;
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.sm),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 56,
              height: 56,
              decoration: BoxDecoration(
                color: scheme.surfaceContainerHigh,
                borderRadius: BorderRadius.circular(AppRadius.cardLarge),
                border: Border.all(color: scheme.outlineVariant),
              ),
              child: Icon(icon, size: 28, color: color),
            ),
            const SizedBox(height: AppSpacing.md),
            if (isError) ...[
              Text(
                'Request failed',
                maxLines: 1,
                style: Theme.of(context).textTheme.titleSmall,
              ),
              const SizedBox(height: AppSpacing.xs),
            ],
            Semantics(
              liveRegion: isError,
              child: Text(text, textAlign: TextAlign.center),
            ),
            const SizedBox(height: AppSpacing.sm),
            if (isError)
              TextButton(
                onPressed: ref.read(sendStateProvider.notifier).send,
                child: const Text('Retry'),
              )
            else
              Text(
                'Press Ctrl+Enter to send',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12, color: scheme.onSurfaceVariant),
              ),
          ],
        ),
      ),
    );
  }
}

class _Loading extends ConsumerWidget {
  const _Loading();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.sm),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const _DelayedProgress(),
            const SizedBox(height: AppSpacing.md),
            const Text('Sending…'),
            const SizedBox(height: AppSpacing.sm),
            TextButton(
              onPressed: ref.read(sendStateProvider.notifier).cancel,
              child: const Text('Cancel'),
            ),
          ],
        ),
      ),
    );
  }
}

/// Keep Cancel in place even if the request finishes before the reveal.
class _DelayedProgress extends StatefulWidget {
  const _DelayedProgress();
  @override
  State<_DelayedProgress> createState() => _DelayedProgressState();
}

class _DelayedProgressState extends State<_DelayedProgress> {
  Timer? _timer;
  bool _visible = false;
  @override
  void initState() {
    super.initState();
    _timer = Timer(
      AppMotion.progressDelay,
      () => setState(() => _visible = true),
    );
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 36,
    child: _visible
        ? AppMotion.reduceMotionOf(context)
              ? const Icon(Icons.hourglass_empty)
              : const CircularProgressIndicator(
                  semanticsLabel: 'Sending request',
                )
        : null,
  );
}
