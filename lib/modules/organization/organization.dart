/// Public interface of the organization module.
/// Other modules must import ONLY this file.
library;

export 'models/invitation.dart';
export 'models/organization.dart';
export 'models/organization_member.dart';
export 'providers/organization_providers.dart';
export 'repositories/organization_repository.dart'; // abstract contract only
export 'services/invite_link.dart';
export 'services/organization_service.dart' show invitationProblem;
export 'screens/organization_dialogs.dart';
export 'widgets/organization_switcher.dart';
export 'widgets/organization_overview.dart';
export 'widgets/members_panel.dart';
