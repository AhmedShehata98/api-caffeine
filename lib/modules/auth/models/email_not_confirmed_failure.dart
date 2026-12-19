import 'package:api_caffeine/core/error/failure.dart';

/// The password is right but the email was never confirmed. The log in form
/// sends a new code and asks for it.
class EmailNotConfirmedFailure extends AuthFailure {
  const EmailNotConfirmedFailure()
    : super('Confirm your email to finish creating your account.');
}
