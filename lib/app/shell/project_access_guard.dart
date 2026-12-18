import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:api_caffeine/modules/project/project.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Notices when the user lost access to the open project (removed from it or
/// from the organization): keeps unsaved edits as local drafts, moves to
/// another project and says so. Re-checks the role when the window regains
/// focus, since membership changes are not pushed.
class ProjectAccessGuard extends ConsumerStatefulWidget {
  const ProjectAccessGuard({required this.child, super.key});

  final Widget child;

  @override
  ConsumerState<ProjectAccessGuard> createState() => _ProjectAccessGuardState();
}

class _ProjectAccessGuardState extends ConsumerState<ProjectAccessGuard>
    with WidgetsBindingObserver {
  bool _handling = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      ref.invalidate(currentProjectRoleProvider);
    }
  }

  Future<void> _onRemoved() async {
    if (_handling) return;
    _handling = true;
    final project = ref.read(currentProjectProvider).value;
    if (project == null) {
      _handling = false;
      return;
    }
    final tabs = ref.read(requestTabsProvider).tabs;
    final saved = await ref
        .read(requestDraftRecoveryProvider)
        .saveUnsaved(tabs);
    if (!mounted) return;
    ref.read(requestTabsProvider.notifier).closeAll();
    await ref.read(selectedProjectIdProvider.notifier).select(null);
    if (!mounted) return;
    context.go('/collections');
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(
            saved == 0
                ? 'You were removed from this project'
                : 'You were removed from this project. $saved unsaved '
                      '${saved == 1 ? 'request was' : 'requests were'} kept on this device.',
          ),
        ),
      );
    _handling = false;
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(currentProjectRoleProvider, (_, next) {
      // `null` is "no access any more"; loading and errors are ignored.
      if (next case AsyncData(value: null)) _onRemoved();
    });
    return widget.child;
  }
}
