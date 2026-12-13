# Run a pipeline

A pipeline runs saved HTTP requests in order. It uses the last saved version
of each request. Step overrides apply only to that pipeline.

## Pass a login token to another request

1. Save a login request and a request that requires authentication. Select a
   test environment and keep credentials in secret environment variables.
2. Open **Pipelines**, create a pipeline, and add the login request first.
   Add the authenticated request second.
3. Select the second step and add a header override named `Authorization`.
   Type `Bearer ` with a trailing space, then choose **Insert variable**.
4. Select the login step and **JSON body**. Choose **Browse response fields**
   if a saved schema or complete session sample is available. Otherwise enter
   the path manually, such as `.access_token`. Confirm the reference and
   save the override.
5. Use **Check pipeline**. Select an issue to open the affected step. Once
   checks pass and changes are saved, choose **Run pipeline**.

The first failed step stops execution. The default success range is HTTP
200–299 unless a status assertion changes it. **Stop** cancels the active
request and skips subsequent steps. It cannot undo changes on the server.
Production environments require confirmation.

## Inspect and recover

Select a step to open the inspector. The tab stays selected as you move
between steps. Selecting a preflight issue opens the relevant tab and moves
keyboard focus to its controls.

| Tab | What you can do |
| --- | --- |
| Config | Review the saved request, change its reference, preview the request, or disable the step |
| Inputs | Override the URL, headers, query parameters, or body |
| Outputs | Browse response fields and mark sensitive paths |
| Tests | Review inherited schema validation and edit step assertions |
| Advanced | Change the timeout and review the stop-on-failure policy |

On an enabled step, open **Outputs** and choose **Step outputs** to copy a reference to its
status, headers, text, or JSON body. **Browse response fields** lets you
choose a nested path from the saved schema or a complete, redacted run sample.
Type part of a path to filter the list. When one match remains, press
**Enter** to select it. If several paths match, choose one or keep typing.
The copy buttons put the expression on the clipboard and leave response
values out. Use **Use entire body** to clear the selected path.

The inspector shows where authentication and Content-Type come from.
Removing a body drops its automatic content type. A header explicitly set
on the saved request remains until you override or suppress it.

Use **Preview request** to inspect a protected request without sending it.
Bindings that depend on earlier responses need a run. The console keeps the
latest run in memory. Mark sensitive response paths before running if an API
returns secrets under custom field names.

To review another step, focus **Select step result** in the execution
console and press **Enter**. The menu opens at the current result. Use
**Up** and **Down** to move between steps, **Enter** to select one, or
**Escape** to keep the current result. Scroll the details to read the
response preview.

**Reset** restores a saved request field. **Remove** suppresses it for this
step. If a saved request disappears, replace it or remove the step, then
check any dependent bindings.

If an autosave fails, you can switch views and return to the pipeline.
**Retry save** keeps the local changes. **Discard** restores the saved version.
Before closing the desktop window or switching accounts, finish or cancel any
open pipeline editor. Review pending changes and choose **Stay** to keep
working. Local drafts do not survive a forced shutdown.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Insert | Open the request picker in the pipeline editor |
| Up / Down, Enter | Choose a matching request |
| F2 | Rename the focused step |
| Delete | Review removal of the focused step |
| Alt+Up / Alt+Down | Move the focused step |
| Ctrl+Page Up / Ctrl+Page Down | Cycle through inspector tabs |
| Ctrl+S | Save pending step changes |
| Ctrl+Enter | Run when checks pass |
| Escape | Dismiss the picker or close the inspector |
