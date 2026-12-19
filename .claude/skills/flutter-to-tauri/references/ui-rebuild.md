# Rebuilding the UI

Rebuild from the running app, not from the widget tree. Widget code says how Flutter was
persuaded to draw something; screenshots and behaviour say what's needed. Capture every screen
in each theme and at the minimum window size first. Existing golden images are a good start.

## Order

1. **Tokens.** Turn `ThemeData`, `ColorScheme` and `ThemeExtension` into CSS variables. If
   colours came from `ColorScheme.fromSeed`, print the resolved values from Dart instead of
   recomputing them.
2. **Primitives.** Button, field, menu, dialog, tabs, table, tooltip. Use an unstyled accessible
   library (Radix, Base UI, Ark) rather than writing focus and keyboard handling yourself.
3. **Shell.** Window, navigation, panes, status bar.
4. **Screens,** each with its module's slice.

## Widget mapping

| Flutter | Web |
|---|---|
| `Row`, `Column`, `Expanded` | Flexbox, `flex: 1` |
| `Stack` + `Positioned` | Grid overlay or `position: absolute` |
| `LayoutBuilder` | Container queries |
| `ListView.builder` | A virtual list beyond a few hundred rows |
| `Overlay`, `MenuAnchor`, `showDialog` | Accessible primitives, `<dialog>` |
| `Focus`, `Shortcuts`, `Actions` | One key map with a focus-scope check |
| `CustomPainter` | SVG if small, canvas if large or animated |
| `TextOverflow.ellipsis` | `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`, plus `min-width: 0` on the flex child |
| `IndexedStack`, keep-alive | Keep mounted and hide; unmounting loses scroll and input |
| `MediaQuery.disableAnimations` | `prefers-reduced-motion` |

`min-width: 0` is worth remembering: flex children refuse to shrink below their content, and that
is behind most "pane won't resize" bugs.

## Make it feel like an app

A webview brings browser habits that a Flutter app never had. Check each:

- Ctrl+F, Ctrl+R, F5, Ctrl+P, Ctrl+plus and Alt+Left have browser meanings. Handle the ones the
  app uses, and block reload in release builds, because it wipes unsaved state.
- Right-click opens the browser menu. Replace it, but keep copy and paste in fields.
- Text is selectable everywhere. Use `user-select: none` on chrome, never on content.
- Dropping a file can navigate away from the app. Handle drops explicitly.
- Links must open in the system browser.
- Closing the window doesn't ask about unsaved work. Handle `onCloseRequested`.
- Set the window background to the theme colour and show the window once ready, or dark theme
  users get a white flash.
- `Ctrl` vs `Cmd`: port the app's existing rule rather than guessing.

## Engines

Windows uses WebView2 (Chromium), macOS WKWebView, Linux WebKitGTK. Flutter looked the same
everywhere; this won't. Check the features you rely on against the oldest macOS you support, since
its webview updates with the OS, and try heavy scrolling and GPU effects on Linux early.

## Accessibility and performance

Flutter's `Semantics` labels become real elements and `aria-*`. Prefer a `<button>` to a clickable
`<div>`.

Measure with release builds and real data. Typical costs: rendering thousands of nodes instead of
virtualising, parsing large JSON on the UI thread (parse in Rust or a worker), and sending big
payloads over IPC for each keystroke.

## Comparing

Place screenshots of the same state side by side and check layout, spacing, colour, content and
states. Text rendering differs by engine, so pixel diffs against Flutter goldens always fail. Take
new baselines from the Tauri app once the user accepts a screen.
