import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:flutter/services.dart';
import 'package:api_caffeine/app/services/invite_link_listener.dart';
import 'package:api_caffeine/app/shell/nav_rail.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/app/shell/sidebar/sidebar.dart';
import 'package:api_caffeine/app/shell/status_bar.dart';
import 'package:api_caffeine/app/shell/top_bar.dart';
import 'package:api_caffeine/app/shell/project_access_guard.dart';
import 'package:api_caffeine/app/shell/project_gate.dart';
import 'package:api_caffeine/modules/project/project.dart';

class _FocusFilterIntent extends Intent {
  const _FocusFilterIntent();
}

/// Project shell: nav rail, top bar, sidebar, page content and status bar.
class AppShell extends StatefulWidget {
  const AppShell({required this.location, required this.child, super.key});

  final String location;
  final Widget child;

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  final _filterFocus = FocusNode(debugLabel: 'sidebar filter');

  /// Sections that browse collections show the sidebar.
  bool get _showSidebar =>
      widget.location.startsWith('/collections') ||
      widget.location.startsWith('/request');

  @override
  void dispose() {
    _filterFocus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Shortcuts(
      shortcuts: const {
        SingleActivator(LogicalKeyboardKey.keyK, control: true):
            _FocusFilterIntent(),
      },
      child: Actions(
        actions: {
          _FocusFilterIntent: CallbackAction<_FocusFilterIntent>(
            onInvoke: (_) {
              if (_showSidebar) _filterFocus.requestFocus();
              return null;
            },
          ),
        },
        child: Focus(
          autofocus: true,
          child: InviteLinkListener(
            child: AuthCallbackErrorListener(
              child: Scaffold(
                body: Row(
                  children: [
                    ShellNavRail(location: widget.location),
                    Expanded(
                      child: Column(
                        children: [
                          const ShellTopBar(),
                          const ProjectRoleBanner(),
                          Expanded(
                            child: ProjectGate(
                              child: ProjectAccessGuard(
                                child: Row(
                                  children: [
                                    MotionExpansion(
                                      open: _showSidebar,
                                      axis: Axis.horizontal,
                                      builder: (_) => ShellSidebar(
                                        filterFocus: _filterFocus,
                                      ),
                                    ),
                                    Expanded(child: widget.child),
                                  ],
                                ),
                              ),
                            ),
                          ),
                          const ShellStatusBar(),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
