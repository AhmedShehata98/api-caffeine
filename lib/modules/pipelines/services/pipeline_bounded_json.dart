/// Bounds input size and nesting before decoding session or schema JSON.
bool pipelineJsonWithinBounds(String source) {
  if (source.length > 65536) return false;
  var depth = 0;
  var quoted = false;
  var escaped = false;
  for (final char in source.codeUnits) {
    if (quoted) {
      if (escaped) {
        escaped = false;
      } else if (char == 92) {
        escaped = true;
      } else if (char == 34) {
        quoted = false;
      }
    } else if (char == 34) {
      quoted = true;
    } else if (char == 123 || char == 91) {
      if (++depth > 64) return false;
    } else if (char == 125 || char == 93) {
      depth--;
    }
  }
  return true;
}
