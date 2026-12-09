import 'dart:convert';

/// Limits session diagnostics before encoding or recursively comparing values.
class PipelineDiagnosticJson {
  const PipelineDiagnosticJson();

  bool accepts(Object? value) {
    final pending = <(Object?, int)>[(value, 0)];
    var visited = 0;
    while (pending.isNotEmpty) {
      final (current, depth) = pending.removeLast();
      if (++visited > 128 || depth > 8) return false;
      if (current is String) {
        if (current.length > 256) return false;
      } else if (current is num) {
        if (!current.isFinite) return false;
      } else if (current is List) {
        if (current.length > 128 - visited - pending.length) return false;
        for (final child in current) {
          pending.add((child, depth + 1));
        }
      } else if (current is Map) {
        if (current.length > 128 - visited - pending.length) return false;
        for (final entry in current.entries) {
          if (entry.key is! String || (entry.key as String).length > 256) {
            return false;
          }
          pending.add((entry.value, depth + 1));
        }
      } else if (current != null && current is! bool) {
        return false;
      }
    }
    return true;
  }

  String? encode(Object? value) {
    if (!accepts(value)) return null;
    final encoded = jsonEncode(value);
    return encoded.length <= 512 ? encoded : null;
  }

  bool equal(Object? left, Object? right) {
    if (left is List && right is List) {
      return left.length == right.length &&
          left.asMap().entries.every(
            (entry) => equal(entry.value, right[entry.key]),
          );
    }
    if (left is Map && right is Map) {
      return left.length == right.length &&
          left.keys.every(
            (key) => right.containsKey(key) && equal(left[key], right[key]),
          );
    }
    return left.runtimeType == right.runtimeType && left == right;
  }
}
