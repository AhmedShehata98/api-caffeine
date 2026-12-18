import 'dart:async';

import 'package:app_links/app_links.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/modules/organization/organization.dart';

/// Links the OS hands to the app (`api-caffeine://...`). Overridden in tests,
/// where no platform plugin exists.
final appLinksProvider = Provider<Stream<Uri>>((ref) {
  final links = AppLinks();
  return links.uriLinkStream;
});

/// Link the app was launched with, if any.
final initialAppLinkProvider = FutureProvider<Uri?>(
  (ref) => AppLinks().getInitialLink(),
);

/// Opens the "Join with invitation link" dialog when the app receives an
/// `api-caffeine://invite/<token>` link. Other links (sign-in callbacks) are
/// left to the auth module.
class InviteLinkListener extends ConsumerStatefulWidget {
  const InviteLinkListener({required this.child, super.key});

  final Widget child;

  @override
  ConsumerState<InviteLinkListener> createState() => _InviteLinkListenerState();
}

class _InviteLinkListenerState extends ConsumerState<InviteLinkListener> {
  StreamSubscription<Uri>? _subscription;

  @override
  void initState() {
    super.initState();
    _subscription = ref.read(appLinksProvider).listen(_open);
    ref.read(initialAppLinkProvider.future).then((uri) {
      if (uri != null && mounted) _open(uri);
    }, onError: (_) {});
  }

  void _open(Uri uri) {
    if (inviteTokenFromUri(uri) == null || !mounted) return;
    showJoinInvitationDialog(context, initialLink: uri.toString());
  }

  @override
  void dispose() {
    _subscription?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
