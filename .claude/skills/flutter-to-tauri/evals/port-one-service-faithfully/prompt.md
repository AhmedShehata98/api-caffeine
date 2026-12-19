---
tags: [skill-creator]
max_turns: 50
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

I'm halfway through moving our Flutter app to Tauri. Next up is label_service.dart. Can you port it to a Rust library crate in label_core/ with tests? It has to behave exactly like the Dart one because old labels are compared with stored ones.

Input files: label_service.dart
