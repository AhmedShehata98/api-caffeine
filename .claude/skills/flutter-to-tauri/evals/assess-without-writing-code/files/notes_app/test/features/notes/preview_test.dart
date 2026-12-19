import 'package:flutter_test/flutter_test.dart';
import 'package:notes_app/features/notes/preview.dart';

void main() {
  test('unsynced notes get a valid slot', () => expect(colourSlot(-3), 5));
}
