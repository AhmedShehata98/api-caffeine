import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_url.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

enum PipelineInheritedSource { url, header, auth, body }

/// Finds unresolved variables in inherited request fields that will be sent.
class PipelineInheritedVariables {
  const PipelineInheritedVariables();

  Map<String, Set<PipelineInheritedSource>> unresolvedBySource(
    PipelineStep step,
    HttpRequestDraft draft,
    Map<String, String> environment,
  ) {
    final resolver = VariableResolver(environment);
    final missing = <String, Set<PipelineInheritedSource>>{};
    void check(String text, PipelineInheritedSource source) {
      for (final name in resolver.resolve(text).unresolved) {
        (missing[name] ??= {}).add(source);
      }
    }

    final targets = step.overrides
        .map((override) => override['target'])
        .whereType<Map>();
    bool overridden(String kind, [String? key]) => targets.any((target) {
      if (target['kind'] != kind) return false;
      final targetKey = target['key'];
      if (key == null) return true;
      if (targetKey is! String) return false;
      return kind == 'header'
          ? targetKey.toLowerCase() == key.toLowerCase()
          : targetKey == key;
    });

    if (!overridden('url')) {
      check(
        const PipelineInheritedUrl().filter(
          draft.url,
          step.overrides,
          resolver,
        ),
        PipelineInheritedSource.url,
      );
    }
    for (final header in draft.headers.where((header) => header.enabled)) {
      check(header.key, PipelineInheritedSource.header);
      final key = resolver.apply(header.key);
      final overwrittenByAuth = switch (draft.auth) {
        BearerAuth() || BasicAuth() => key.toLowerCase() == 'authorization',
        ApiKeyAuth(:final name, :final location) =>
          location == ApiKeyLocation.header &&
              resolver.apply(name).isNotEmpty &&
              resolver.apply(name).toLowerCase() == key.toLowerCase(),
        NoAuth() => false,
      };
      if (key.trim().isNotEmpty &&
          !overridden('header', key) &&
          !overwrittenByAuth) {
        check(header.value, PipelineInheritedSource.header);
      }
    }
    switch (draft.auth) {
      case NoAuth():
        break;
      case BearerAuth(:final token):
        if (!overridden('header', 'Authorization')) {
          check(token, PipelineInheritedSource.auth);
        }
      case BasicAuth(:final username, :final password):
        if (!overridden('header', 'Authorization')) {
          check(username, PipelineInheritedSource.auth);
          check(password, PipelineInheritedSource.auth);
        }
      case ApiKeyAuth(:final name, :final value, :final location):
        check(name, PipelineInheritedSource.auth);
        final resolvedName = resolver.apply(name);
        final kind = location == ApiKeyLocation.header ? 'header' : 'query';
        if (resolvedName.isNotEmpty && !overridden(kind, resolvedName)) {
          check(value, PipelineInheritedSource.auth);
        }
    }
    if (!overridden('body')) {
      switch (draft.body.type) {
        case BodyType.json:
        case BodyType.raw:
          check(draft.body.text, PipelineInheritedSource.body);
        case BodyType.formData:
        case BodyType.urlEncoded:
          for (final field in draft.body.fields.where(
            (field) => field.enabled,
          )) {
            check(field.key, PipelineInheritedSource.body);
            if (field.key.trim().isNotEmpty) {
              check(field.value, PipelineInheritedSource.body);
            }
          }
        case BodyType.none:
          break;
      }
    }
    return missing;
  }
}
