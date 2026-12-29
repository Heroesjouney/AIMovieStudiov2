import { getTimeline, saveTimeline } from "@/lib/api";
import { useStudioStore } from "@/lib/store";

let queue: Promise<unknown> = Promise.resolve();

/**
 * Change a project's timeline from outside the editor.
 *
 * The editor loads and autosaves the timeline only while it is open. When it is
 * closed, load the saved timeline first and save the result, otherwise the
 * change is dropped the next time the editor opens.
 */
export function editTimeline(projectId: string, change: () => void): Promise<void> {
  const run = async () => {
    if (useStudioStore.getState().timelineReady) {
      change();
      return;
    }
    const saved = await getTimeline(projectId);
    useStudioStore.getState().hydrateTimeline(saved as any);
    useStudioStore.getState().setTimelineProjectId(projectId);
    change();
    await saveTimeline(projectId, useStudioStore.getState().timeline as any);
  };
  const result = queue.then(run);
  queue = result.catch(() => undefined);
  return result;
}
