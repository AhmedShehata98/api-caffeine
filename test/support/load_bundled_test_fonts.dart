import 'package:flutter/services.dart';

Future<void> loadBundledTestFonts() async {
  for (final font in [
    ('Inter', 'assets/fonts/Inter[opsz,wght].ttf'),
    ('GoogleSansFlex', 'assets/fonts/GoogleSansFlex.ttf'),
    ('JetBrainsMono', 'assets/fonts/JetBrainsMono[wght].ttf'),
    ('MaterialIcons', 'fonts/MaterialIcons-Regular.otf'),
  ]) {
    await (FontLoader(font.$1)..addFont(rootBundle.load(font.$2))).load();
  }
}
