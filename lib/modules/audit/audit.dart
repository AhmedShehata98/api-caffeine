/// Public interface of the audit module.
/// Other modules must import ONLY this file.
library;

export 'models/audit_entry.dart';
export 'providers/audit_providers.dart';
export 'repositories/audit_repository.dart'; // abstract contract only
export 'services/audit_text.dart';
export 'widgets/audit_log_panel.dart';
