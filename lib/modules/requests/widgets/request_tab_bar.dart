import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/confirm_dialog.dart';
import 'package:api_caffeine/core/ui/widgets/method_pill.dart';
import 'package:api_caffeine/modules/requests/models/request_tab.dart';
import 'package:api_caffeine/modules/requests/providers/request_tabs_providers.dart';
import 'package:api_caffeine/modules/requests/requests_routes.dart';

/// Open request tabs (method pill, name, unsaved dot, close) and a "+" button.
class RequestTabBar extends ConsumerWidget {
  const RequestTabBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(requestTabsProvider);
    final notifier = ref.read(requestTabsProvider.notifier);

    return Row(
      children: [
        Flexible(
          child: _TabStrip(
            reduced: AppMotion.reduceMotionOf(context),
            children: [
              for (final tab in state.tabs)
                _TabItem(
                  key: ValueKey(tab.id),
                  tab: tab,
                  active: tab.id == state.activeId,
                  onSelect: () {
                    notifier.activate(tab.id);
                    context.go(requestPath);
                  },
                  onClose: () => _close(context, notifier, tab),
                ),
            ],
          ),
        ),
        IconButton(
          tooltip: 'New request',
          iconSize: 20,
          onPressed: () {
            notifier.openNew();
            context.go(requestPath);
          },
          icon: const Icon(Icons.add),
        ),
      ],
    );
  }

  Future<void> _close(
    BuildContext context,
    RequestTabsNotifier notifier,
    RequestTab tab,
  ) async {
    if (tab.isDirty) {
      final discard = await showConfirmDialog(
        context,
        title: 'Close "${tab.name}"?',
        message: 'This request has unsaved changes that will be lost.',
        confirmLabel: 'Discard',
        destructive: true,
      );
      if (!discard) return;
    }
    notifier.close(tab.id);
  }
}

class _TabStrip extends StatefulWidget {
  const _TabStrip({required this.children, required this.reduced});
  final List<_TabItem> children;
  final bool reduced;

  @override
  State<_TabStrip> createState() => _TabStripState();
}

class _TabStripState extends State<_TabStrip> {
  var _list = GlobalKey<AnimatedListState>();

  @override
  void didUpdateWidget(_TabStrip oldWidget) {
    super.didUpdateWidget(oldWidget);
    final before = oldWidget.children;
    final after = widget.children;
    final delta = after.length - before.length;
    final stopMotion = widget.reduced && !oldWidget.reduced;
    if (delta == 0 && !stopMotion) return;
    // Provider appends one tab or closes one by ID. Bulk changes (including
    // session changes) must discard the old presentation immediately.
    if (stopMotion || after.isEmpty || delta.abs() != 1) {
      _list = GlobalKey<AnimatedListState>();
      return;
    }
    final larger = delta > 0 ? after : before;
    final smaller = delta > 0 ? before : after;
    var index = 0;
    while (index < smaller.length && larger[index].key == smaller[index].key) {
      index++;
    }
    for (var i = index; i < smaller.length; i++) {
      if (larger[i + 1].key != smaller[i].key) {
        _list = GlobalKey<AnimatedListState>();
        return;
      }
    }
    if (delta > 0) {
      _list.currentState!.insertItem(
        index,
        duration: widget.reduced ? Duration.zero : AppMotion.short,
      );
    } else {
      final removed = before[index];
      _list.currentState!.removeItem(
        index,
        (_, animation) => ExcludeSemantics(
          child: ExcludeFocus(
            child: IgnorePointer(child: _transition(removed, animation)),
          ),
        ),
        duration: widget.reduced ? Duration.zero : AppMotion.exit,
      );
    }
  }

  Widget _transition(_TabItem tab, Animation<double> animation) {
    final progress = animation.drive(CurveTween(curve: AppMotion.enter));
    return AnimatedBuilder(
      animation: progress,
      builder: (_, child) => ClipRect(
        clipBehavior: progress.isCompleted ? Clip.none : Clip.hardEdge,
        child: Align(widthFactor: progress.value, child: child),
      ),
      child: FadeTransition(opacity: progress, child: tab),
    );
  }

  @override
  Widget build(BuildContext context) => AnimatedList(
    key: _list,
    shrinkWrap: true,
    scrollDirection: Axis.horizontal,
    initialItemCount: widget.children.length,
    itemBuilder: (_, index, animation) =>
        _transition(widget.children[index], animation),
  );
}

class _TabItem extends StatelessWidget {
  const _TabItem({
    required this.tab,
    required this.active,
    required this.onSelect,
    required this.onClose,
    super.key,
  });

  final RequestTab tab;
  final bool active;
  final VoidCallback onSelect;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return InkWell(
      onTap: onSelect,
      child: Semantics(
        selected: active,
        child: AnimatedContainer(
          duration: AppMotion.duration(context, AppMotion.fast),
          curve: AppMotion.feedback,
          constraints: const BoxConstraints(maxWidth: 240),
          padding: const EdgeInsets.only(left: AppSpacing.md),
          decoration: BoxDecoration(
            color: active ? scheme.surfaceContainerHigh : null,
            // Brand-colored top edge on the active tab, as in the Stitch shell.
            border: Border(
              top: BorderSide(
                width: 2,
                color: active ? scheme.primary : Colors.transparent,
              ),
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              MethodPill(method: tab.draft.method.label),
              const SizedBox(width: AppSpacing.sm),
              Flexible(
                child: Tooltip(
                  message: tab.name,
                  excludeFromSemantics: true,
                  child: Text(
                    tab.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13,
                      color: active
                          ? scheme.onSurface
                          : scheme.onSurfaceVariant,
                    ),
                  ),
                ),
              ),
              if (tab.isDirty)
                Padding(
                  padding: const EdgeInsets.only(left: AppSpacing.sm),
                  child: Tooltip(
                    message: 'Unsaved changes',
                    child: Container(
                      key: const ValueKey('unsaved-dot'),
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(
                        color: scheme.primary,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
                ),
              IconButton(
                tooltip: 'Close',
                iconSize: 14,
                visualDensity: VisualDensity.compact,
                onPressed: onClose,
                icon: const Icon(Icons.close),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
