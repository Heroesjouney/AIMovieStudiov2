# First-setup verification record

On 2026-12-29 the project owner closed T18 for this development stage and waived the live runs. No live generation was started for this feature. Live evidence is **0 runs performed**. The three-run KPI, performance on real hardware, and playback of the two-frame video remain unverified.

T17 ran the full setup ten times against a local fake studio, fake ComfyUI, and local HTTPS file server. It also exercised a failed image test, changed and missing model files, and a moved engine. These are automated checks.

## Security and safety checks

| Behavior | Automated evidence |
|---|---|
| The download requires agreement to the current file list. Changed source, size, name, or destination invalidates the agreement. | T8–T10 |
| Source redirects stay HTTPS and on approved hosts. Partial files cannot overwrite a completed file. | T3, T9 |
| Generation requires proven local execution and an unused consent item. Simultaneous starts submit one generation. | T6, T12 |
| Cancellation targets the saved ComfyUI job ID. | T13 |
| Deletion rechecks the project identity and contents against the exact offer. The current studio API only accepts the project ID in the final DELETE request, so it cannot enforce an atomic conditional delete across a concurrent studio edit. | T14 |
| The setup project does not acquire a film journal, and the whole path leaves unrelated settings, files, and projects untouched. | T15, T17 |

## Draft reports for the studio maintainer

### The documented basic video workflow lacks a connected model and produces an unusable output

The starter documentation points to the basic video option. In the bundled workflow the video model is not connected, and the output format is not accepted as a finished studio clip. Wire the workflow to its intended model and return a format that Camera Director can import and play. A successful run should add a playable take to the same shot. These observations come from the feature investigation recorded in the specification. The first-setup development run did not reproduce the issue on live hardware.

### Model check labels starter files missing when ComfyUI cannot be reached

The model check reports missing files when the ComfyUI service is stopped or fails to answer. Show that the engine did not respond and that the file checks could not be completed. Reserve the missing state for a successful engine response that confirms the absence. This lets a director distinguish a service outage from a model they still need to install.
