/// First [max] characters of a note, for the list.
String preview(String text, {int max = 80}) =>
    text.length <= max ? text : '${text.substring(0, max)}...';

/// Colour slot for a note; ids can be negative for unsynced notes.
int colourSlot(int id) => id % 8;
