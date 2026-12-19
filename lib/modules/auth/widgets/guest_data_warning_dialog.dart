import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/widgets/confirm_dialog.dart';

/// Warns that logging in to an existing account leaves the guest's work
/// behind. Returns true only if the user chose to log in anyway.
Future<bool> showGuestDataWarningDialog(BuildContext context) =>
    showConfirmDialog(
      context,
      title: 'Log in to an existing account?',
      message:
          'The work you did as a guest will not be carried over. '
          'To keep it, create a new account instead.',
      confirmLabel: 'Log in anyway',
      destructive: true,
    );
