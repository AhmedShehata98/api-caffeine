import 'dart:convert';

final _code = RegExp(r'^(?=.*\d)[A-Z0-9]{4,8}$');

/// Shard for an id. Unsynced items have negative ids.
int bucket(int id) => id % 6;

/// Labels are cut to 12 characters.
String shorten(String label) =>
    label.length <= 12 ? label : label.substring(0, 12);

bool isValidCode(String code) => _code.hasMatch(code);

/// Stored and compared as text.
String encodeLabel(int id, String label, List<String> tags) => jsonEncode({
      'label': shorten(label),
      'bucket': bucket(id),
      'tags': tags.map((t) => t.trim().toLowerCase()).toSet().toList(),
    });
