import 'dart:io';

import 'package:acme_ink/acme_ink.dart';
import 'package:flutter/material.dart';
import 'package:notes_app/features/notes/preview.dart';

class NotesScreen extends StatelessWidget {
  const NotesScreen({super.key});

  Future<void> exportPdf(String path) =>
      Process.run('pandoc', [path, '-o', '$path.pdf']);

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Column(children: [Text(preview('Hello')), const InkCanvas()]),
      );
}
