import 'package:flutter/material.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/theme/app_fonts.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/requests/models/send_state.dart';
import 'package:api_caffeine/modules/requests/providers/request_providers.dart';
import 'package:api_caffeine/modules/requests/widgets/method_menu.dart';
import 'package:api_caffeine/modules/requests/widgets/save_request_flow.dart';
import 'package:api_caffeine/modules/requests/widgets/url_field.dart';
import 'package:api_caffeine/modules/requests/widgets/variable_highlight_controller.dart';

/// Method menu, URL field and the Send / Cancel button. `{{variables}}` in
/// the URL are colored in place; undefined ones are amber.
class RequestBar extends ConsumerStatefulWidget {
  const RequestBar({super.key});

  @override
  ConsumerState<RequestBar> createState() => _RequestBarState();
}

class _RequestBarState extends ConsumerState<RequestBar> {
  late final _url = VariableHighlightController(
    text: ref.read(requestDraftProvider).url,
  );
  final _focus = FocusNode();
  // Preserve the editable selection and focus when the field moves between rows.
  final _fieldKey = GlobalKey();

  @override
  void dispose() {
    _url.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // The Params table can rewrite the URL; mirror it into the field.
    ref.listen(requestDraftProvider.select((draft) => draft.url), (_, url) {
      if (_url.text != url) _url.text = url;
    });

    final method = ref.watch(requestDraftProvider.select((d) => d.method));
    final sending = ref.watch(sendStateProvider) is SendLoading;
    final values = ref.watch(variableResolverProvider).values;
    final draft = ref.read(requestDraftProvider.notifier);
    final sender = ref.read(sendStateProvider.notifier);
    _url.resolvedNames = values.keys.toSet();

    final scale = MediaQuery.textScalerOf(context).scale(14) / 14;
    final picker = MethodMenu(method: method, onChanged: draft.setMethod);
    final field = UrlField(
      key: _fieldKey,
      controller: _url,
      focusNode: _focus,
      variableNames: values.keys,
      onChanged: draft.setUrl,
      onSubmitted: sender.send,
    );
    final canEdit = ref.watch(canEditProvider);
    final save = IconButton(
      tooltip: canEdit ? 'Save (Ctrl+S)' : viewerTooltip,
      onPressed: canEdit ? () => saveActiveRequest(context, ref) : null,
      icon: const Icon(Icons.save_outlined),
    );

    return Padding(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth;
          final showHint = width >= 320 + 200 * scale;
          final compact = width < 240 + 140 * scale;
          final iconsOnly = width < 170 + 100 * scale;
          final Widget action;
          if (iconsOnly) {
            action = IconButton.filled(
              tooltip: sending ? 'Cancel' : 'Send (Ctrl+Enter)',
              onPressed: sending ? sender.cancel : sender.send,
              icon: MotionReveal(
                key: ValueKey(sending),
                duration: AppMotion.fast,
                child: Icon(sending ? Icons.stop : Icons.send),
              ),
            );
          } else if (sending) {
            action = OutlinedButton(
              onPressed: sender.cancel,
              child: const MotionReveal(
                duration: AppMotion.fast,
                child: Text('Cancel'),
              ),
            );
          } else {
            action = Tooltip(
              message: 'Send (Ctrl+Enter)',
              excludeFromSemantics: true,
              child: FilledButton(
                onPressed: sender.send,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text('Send', maxLines: 1),
                    if (showHint) ...[
                      const SizedBox(width: AppSpacing.sm),
                      const Text('Ctrl+Enter', style: AppFonts.shortcut),
                    ],
                  ],
                ),
              ),
            );
          }
          if (compact) {
            return Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                field,
                const SizedBox(height: AppSpacing.xs),
                Row(
                  children: [
                    Flexible(
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: picker,
                      ),
                    ),
                    action,
                    save,
                  ],
                ),
              ],
            );
          }
          return Row(
            children: [
              picker,
              const SizedBox(width: AppSpacing.sm),
              Expanded(child: field),
              const SizedBox(width: AppSpacing.sm),
              action,
              save,
            ],
          );
        },
      ),
    );
  }
}
