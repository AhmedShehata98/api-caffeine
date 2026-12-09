import 'package:api_caffeine/modules/environments/environments.dart';

/// Removes query values that will be replaced by pipeline overrides.
class PipelineInheritedUrl {
  const PipelineInheritedUrl();

  String filter(
    String url,
    List<Map<String, dynamic>> overrides,
    VariableResolver resolver,
  ) {
    final keys = <String>{};
    for (final override in overrides) {
      final target = override['target'];
      if (target is Map &&
          target['kind'] == 'query' &&
          target['key'] is String &&
          (override['operation'] == 'set' ||
              override['operation'] == 'remove')) {
        keys.add(target['key'] as String);
      }
    }
    if (keys.isEmpty) return url;
    final expanded = resolver.apply(url);
    final query = _delimiter(expanded, '?', 0);
    final firstFragment = _delimiter(expanded, '#', 0);
    if (query < 0 || (firstFragment >= 0 && firstFragment < query)) {
      return expanded;
    }
    final fragment = _delimiter(expanded, '#', query + 1);
    final queryEnd = fragment < 0 ? expanded.length : fragment;
    final kept = <String>[];
    var start = query + 1;
    while (start <= queryEnd) {
      final next = _delimiter(expanded, '&', start);
      final end = next < 0 || next > queryEnd ? queryEnd : next;
      final pair = expanded.substring(start, end);
      final equals = _delimiter(pair, '=', 0);
      final rawName = equals < 0 ? pair : pair.substring(0, equals);
      String name;
      try {
        name = Uri.decodeQueryComponent(rawName);
      } on FormatException {
        name = rawName;
      }
      if (!keys.contains(name) && pair.isNotEmpty) kept.add(pair);
      if (end == queryEnd) break;
      start = end + 1;
    }
    return '${expanded.substring(0, query)}${kept.isEmpty ? '' : '?${kept.join('&')}'}${fragment < 0 ? '' : expanded.substring(fragment)}';
  }

  int _delimiter(String text, String delimiter, int start) {
    var inBinding = false;
    for (var index = start; index < text.length; index++) {
      if (!inBinding && text.startsWith('{{', index)) {
        inBinding = true;
        index++;
      } else if (inBinding && text.startsWith('}}', index)) {
        inBinding = false;
        index++;
      } else if (!inBinding && text[index] == delimiter) {
        return index;
      }
    }
    return -1;
  }
}
