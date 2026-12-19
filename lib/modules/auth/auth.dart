/// Public interface of the auth module.
/// Other modules must import ONLY this file.
library;

export 'models/auth_user.dart';
export 'models/avatar_image.dart';
export 'models/email_code_purpose.dart';
export 'models/email_not_confirmed_failure.dart';
export 'models/github_account_exists_failure.dart';
export 'providers/auth_providers.dart';
export 'repositories/auth_repository.dart'; // abstract contract only
export 'screens/auth_screen.dart';
export 'widgets/auth_callback_error_listener.dart';
export 'widgets/user_avatar.dart';
