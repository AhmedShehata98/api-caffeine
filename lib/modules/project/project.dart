/// Public interface of the project module.
/// Other modules must import ONLY this file.
library;

export 'models/project.dart';
export 'models/project_member.dart';
export 'models/project_role.dart';
export 'providers/project_providers.dart';
export 'repositories/project_repository.dart'; // abstract contract only
export 'providers/project_realtime_providers.dart';
export 'package:api_caffeine/core/realtime/project_realtime.dart' show ChangeType, PresenceUser, ProjectChange;
export 'widgets/presence_avatars.dart';
export 'widgets/project_role_banner.dart';
export 'widgets/project_settings_dialog.dart' show showProjectSettingsDialog;
export 'widgets/project_switcher.dart';
export 'widgets/projects_panel.dart';
