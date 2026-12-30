'use strict';

const { createHash } = require('node:crypto');

// The rules of the flow. Everything here works on plain data, called facts, and reads nothing itself:
//
// {
//   setup,             the setup record, or null
//   journal,           the journal of the film, or null
//   studio: {
//     project,         {id, createdAt} as the studio has it, or null if it is gone
//     scenes, shots, assets,   the studio's own records, scenes and shots in film order
//     files,           path of a frame, take, or image -> its checksum, or true if it is only known to be
//                      readable; absent or null means that it cannot be read. Frames need a checksum
//   }
// }
//
// Whether a step is finished is worked out again from the facts each time. A stored position is never read.

const sceneSteps = [6, 7, 8, 9];
const defaultReferences = ['hero_cast_id', 'location_id', 'prop_id'];

// Two references mean one scene when either ID is the same. The plan ties the two IDs together.
function sameScene(left, right, planScenes = []) {
  const ids = (reference) => {
    const entry = planScenes.find(({ id, sceneId }) =>
      reference.planSceneId === id || (sceneId && reference.sceneId === sceneId));
    return { planSceneId: reference.planSceneId ?? entry?.id, sceneId: reference.sceneId ?? entry?.sceneId };
  };
  const [one, two] = [ids(left), ids(right)];
  return ['planSceneId', 'sceneId'].some((name) => one[name] !== undefined && one[name] === two[name]);
}

function sceneName({ planSceneId, sceneId, name }) {
  return { ...(planSceneId ? { planSceneId } : {}), ...(sceneId ? { sceneId } : {}), name };
}

// Scratch shots do not belong to the film.
function sceneShots({ studio }, sceneId) {
  return sceneId ? studio.shots.filter((shot) => shot.scene_id === sceneId && !shot.hidden) : [];
}

function storyboardVersion(shots, files) {
  const frames = shots.map(({ id, frame_image_path: frame }) => [id, files[frame] ?? null]);
  return createHash('sha256').update(JSON.stringify(frames)).digest('hex');
}

function storyboardAnswer(journal, sceneId) {
  return journal?.scenes.find(({ id }) => id === sceneId)?.storyboard;
}

function missingShots(journal, sceneId, shots) {
  const answer = storyboardAnswer(journal, sceneId);
  if (!answer?.approved) return [];
  const confirmed = answer.shotIds ?? (journal.shots ?? []).filter((shot) => shot.sceneId === sceneId
    && (shot.approvedTakes?.length || shot.readyMaterial)).map(({ id }) => id);
  const current = new Set(shots.map(({ id }) => id));
  const removedWithConsent = new Set((journal.history ?? []).filter(({ operation, object, at }) =>
    operation === 'delete_shot' && object?.type === 'shot' && at >= answer.at).map(({ object }) => object.id));
  return confirmed.filter((id) => !current.has(id) && !removedWithConsent.has(id))
    .map((shotId) => ({ reason: 'shot_missing', shotId }));
}

// Backfill earlier approvals only when the stored version matches the shots still present in the studio.
function storyboardEvidence(facts, state) {
  const backfill = [];
  const recheck = [];
  for (const scene of state.scenes) {
    const answer = storyboardAnswer(facts.journal, scene.sceneId);
    if (!scene.saved || scene.leftOut || !answer?.approved) continue;
    const shots = sceneShots(facts, scene.sceneId);
    const version = storyboardVersion(shots, facts.studio.files);
    if (!answer.shotIds && answer.version === version) {
      backfill.push({ sceneId: scene.sceneId, version, shotIds: shots.map(({ id }) => id) });
    }
    if (scene.steps[8].state === 'finished' && answer.version !== version) {
      recheck.push({ flowStep: 8, scene: sceneName(scene), version });
    }
  }
  return { backfill, recheck };
}

function step(needs, skipped) {
  return { state: !needs.length ? 'finished' : skipped ? 'skipped' : 'open', needs };
}

function projectNeeds({ journal, studio }) {
  if (!journal?.projectId) return [{ reason: 'project_missing' }];
  const { project } = studio;
  const same = project?.id === journal.projectId
    && (!journal.createdAt || !project.createdAt || journal.createdAt === project.createdAt);
  return same ? [] : [{ reason: 'project_gone' }];
}

function planApproved({ plan, flow } = {}) {
  if (!plan) return false;
  if (plan.models) return Boolean(plan.models.image && plan.models.video);
  // A plan of the previous version names no models. It counts if it is older than the film's entry into the flow.
  return !flow?.openedAt || Date.parse(plan.approval.at) < Date.parse(flow.openedAt);
}

function exportNeeds(finished, planned) {
  if (!finished) return [{ reason: 'not_exported' }];
  return planned.filter(({ sceneId }) => !finished.sceneIds.includes(sceneId))
    .map((scene) => ({ reason: 'scene_not_exported', scene: sceneName(scene) }));
}

// Every reference that the plan or the scene's recipe names, each once.
function sceneReferences({ journal, studio }, { planSceneId, sceneId }) {
  const plan = journal?.plan;
  const scene = studio.scenes.find(({ id }) => id === sceneId);
  const recipe = [...(scene?.reference_assets ?? []).map((entry) => ({ assetId: entry.asset_id, name: entry.asset_name })),
    ...defaultReferences.flatMap((field) => scene?.defaults?.[field] ? [{ assetId: scene.defaults[field] }] : [])];
  const linked = new Set([...recipe.map(({ assetId }) => assetId),
    ...sceneShots({ studio }, sceneId).flatMap(({ assets = [] }) => assets.map((entry) => entry.asset_id))]);
  const named = (plan?.scenes?.find(({ id }) => id === planSceneId)?.references ?? []).map((id) => {
    const { assetId, name } = plan.references.find((entry) => entry.id === id);
    return { planReferenceId: id, ...(assetId ? { assetId } : {}), name };
  });
  for (const { assetId, name } of recipe) {
    if (named.some((entry) => entry.assetId === assetId)) continue;
    named.push({ assetId, name: name ?? studio.assets.find(({ id }) => id === assetId)?.name ?? assetId });
  }
  return named.map((reference) => ({ reference, linked: linked.has(reference.assetId) }));
}

function referenceNeeds(facts, scene) {
  const { journal, studio } = facts;
  const references = sceneReferences(facts, scene);
  if (!references.length) {
    const answered = scene.sceneId && journal?.scenes.find(({ id }) => id === scene.sceneId)?.noReferences;
    return answered ? [] : [{ reason: 'references_not_answered' }];
  }
  return references.flatMap(({ reference, linked }) => {
    const asset = studio.assets.find(({ id }) => id === reference.assetId);
    const reason = !asset ? 'reference_not_in_library' : !studio.files[asset.primary_image] ? 'reference_without_image'
      : linked ? null : 'reference_not_linked';
    return reason ? [{ reason, reference }] : [];
  });
}

function storyboardNeeds({ journal, studio }, sceneId, shots) {
  if (!shots.length) return [{ reason: 'no_shots' }];
  const missing = shots.filter((shot) => !studio.files[shot.frame_image_path])
    .map(({ id }) => ({ reason: 'frame_missing', shotId: id }));
  const approved = journal?.scenes.find(({ id }) => id === sceneId)?.storyboard?.approved;
  return approved ? missing
    : [{ reason: 'storyboard_not_approved', version: storyboardVersion(shots, studio.files) }, ...missing];
}

// Readable takes of one shot, with the director's answer to each.
function shotTakes({ journal, studio }, shot) {
  const row = journal?.shots.find(({ id }) => id === shot.id);
  const names = (takes) => new Set((takes ?? []).map((take) => take?.takeId ?? take));
  const [approved, declined] = [names(row?.approvedTakes), names(row?.declinedTakes)];
  const readable = (shot.video_takes ?? []).filter((take) => studio.files[take.path]);
  return {
    settled: readable.some(({ id }) => approved.has(id)) || Boolean(studio.files[row?.readyMaterial?.path]),
    unanswered: readable.filter(({ id }) => !approved.has(id) && !declined.has(id)),
  };
}

function videoNeeds(facts, shots) {
  if (!shots.length) return [{ reason: 'no_shots' }];
  return shots.flatMap((shot) => {
    const { settled, unanswered } = shotTakes(facts, shot);
    if (settled) return [];
    return unanswered.length ? [{ reason: 'take_not_approved', shotId: shot.id, takeIds: unanswered.map(({ id }) => id) }]
      : [{ reason: 'take_missing', shotId: shot.id }];
  });
}

const planLinks = {
  scene: { rows: 'scenes', saved: 'scenes', link: 'sceneId', id: 'planSceneId' },
  reference: { rows: 'references', saved: 'assets', link: 'assetId', id: 'planReferenceId' },
};

// Entries of the approved plan that wait for a saved scene or library item. A link to something gone is free again.
function freeEntries({ journal, studio }, kind) {
  const { rows, saved, link } = planLinks[kind];
  return (journal?.plan?.[rows] ?? []).filter((row) => !studio[saved].some(({ id }) => id === row[link]));
}

// Work made in the studio's window belongs to the only free plan entry with exactly the same name. IDs in `apart`
// were kept outside the plan on purpose.
function matchByName(facts, apart = new Set()) {
  const matched = { scenes: [], references: [], unmatched: [] };
  for (const [kind, { rows, saved, link, id: planId }] of Object.entries(planLinks)) {
    const linked = new Set(facts.journal?.plan?.[rows]?.map((row) => row[link]));
    const free = freeEntries(facts, kind);
    const waiting = facts.studio[saved].filter(({ id }) => !linked.has(id) && !apart.has(id));
    for (const { id, name } of waiting) {
      const candidates = free.filter((row) => row.name === name).map((row) => ({ id: row.id, name }));
      const alone = waiting.filter((item) => item.name === name).length === 1;
      if (candidates.length === 1 && alone) matched[rows].push({ [planId]: candidates[0].id, [link]: id });
      else if (candidates.length) matched.unmatched.push({ type: kind === 'scene' ? 'scene' : 'asset', id, name, candidates });
    }
  }
  return matched;
}

// The studio writes its times in UTC without saying so.
function studioTime(value) {
  return Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(value ?? '') ? value : value + 'Z');
}

// Scenes that the journal knows and the studio no longer has, for a film whose plan names no scenes. A scene that
// was deleted with the director's consent through the tool is not among them, and neither is one that was made again:
// the only scene with its name, made after the journal last knew the deleted one. Its ID is kept as replaced.
function goneScenes({ journal, studio }) {
  const known = new Map();
  const deleted = new Map();
  let allDeleted = '';
  const mention = (id, at = '', name) => {
    if (!id) return;
    const before = known.get(id);
    known.set(id, { at: before && before.at > at ? before.at : at, name: name ?? before?.name });
  };
  for (const { id, name } of journal?.scenes ?? []) mention(id, '', name);
  for (const { sceneId } of journal?.shots ?? []) mention(sceneId);
  for (const id of journal?.flow?.finishedExport?.sceneIds ?? []) mention(id, journal.flow.finishedExport.at);
  for (const { operation, object, at, after } of journal?.history ?? []) {
    if (operation === 'delete_all_scenes') allDeleted = at;
    else if (operation === 'delete_scene') deleted.set(object?.id, at);
    else if (object?.type === 'scene') mention(object.id, at, after?.name);
  }
  const observed = journal?.flow?.sceneHistory;
  const previous = journal?.flow?.lastPosition;
  for (const { sceneId, name, at } of observed?.scenes ?? previous?.scenes ?? []) {
    mention(sceneId, at ?? previous?.at, name);
  }
  const replaced = new Set(observed?.replacedSceneIds ?? previous?.replacedSceneIds);
  const gone = [...known].filter(([id, { at }]) => !replaced.has(id) && !deleted.has(id) && !(allDeleted && allDeleted >= at)
    && !studio.scenes.some((scene) => scene.id === id)).map(([id, { at, name }]) => ({ id, name, at }));
  const madeAgain = ({ name, at }) => {
    const named = studio.scenes.filter((scene) => scene.name === name);
    return Boolean(name) && named.length === 1 && gone.filter((scene) => scene.name === name).length === 1
      && studioTime(named[0].created_at) > (Date.parse(at) || 0);
  };
  for (const scene of gone.filter(madeAgain)) replaced.add(scene.id);
  return { lost: gone.filter(({ id }) => !replaced.has(id)).map(({ id, name }) => ({ id, name })), replaced: [...replaced] };
}

// Every scene of the film in film order: the planned ones, then those outside the plan.
function filmScenes({ journal, studio }) {
  const planned = journal?.plan?.scenes;
  if (!planned) {
    return [...studio.scenes, ...goneScenes({ journal, studio }).lost].map(({ id, name }) => ({ sceneId: id, name, inPlan: true }));
  }
  const known = new Set(planned.map(({ sceneId }) => sceneId));
  return [...planned.map(({ id, sceneId, name }) => ({ planSceneId: id, ...(sceneId ? { sceneId } : {}), name, inPlan: true })),
    ...studio.scenes.filter(({ id }) => !known.has(id)).map(({ id, name }) => ({ sceneId: id, name, inPlan: false }))];
}

function sceneState(facts, scene) {
  const { journal, studio } = facts;
  const planScenes = journal?.plan?.scenes;
  const matches = (reference) => sameScene(reference, scene, planScenes);
  const skipped = (number) => Boolean(journal?.flow?.skips?.some((entry) => entry.flowStep === number
    && (entry.extent === 'film' || matches(entry.scene))));
  const saved = studio.scenes.some(({ id }) => id === scene.sceneId);
  const shots = saved ? sceneShots(facts, scene.sceneId) : [];
  const lostShots = saved ? missingShots(journal, scene.sceneId, shots) : [];
  const needs = {
    6: saved ? [] : [{ reason: 'scene_not_saved' }],
    7: referenceNeeds(facts, scene),
    8: [...lostShots, ...storyboardNeeds(facts, scene.sceneId, shots)],
    9: [...lostShots, ...videoNeeds(facts, shots)],
  };
  const steps = Object.fromEntries(sceneSteps.map((number) => [number, step(needs[number], skipped(number))]));
  const flowStep = sceneSteps.find((number) => steps[number].state === 'open') ?? null;
  return {
    ...scene, saved, leftOut: Boolean(journal?.flow?.leftOutScenes?.some((entry) => matches(entry.scene))),
    flowStep, needs: flowStep ? steps[flowStep].needs : [], steps,
    skipped: sceneSteps.filter((number) => steps[number].state === 'skipped'),
  };
}

function findPosition(film, scenes, lastScene) {
  const open = [2, 3, 4, 5].find((number) => film[number].state === 'open');
  if (open) return { flowStep: open, scene: null, needs: film[open].needs };
  const unfinished = scenes.filter(({ flowStep }) => flowStep);
  const scene = unfinished.find(({ sceneId }) => sceneId && sceneId === lastScene?.sceneId) ?? unfinished[0];
  if (scene) return { flowStep: scene.flowStep, scene: scene.name ? sceneName(scene) : null, needs: scene.needs };
  return film[10].state === 'open' ? { flowStep: 10, scene: null, needs: film[10].needs }
    : { flowStep: null, scene: null, needs: [] };
}

// Where the film and each of its scenes stand.
function filmState(facts) {
  const { setup, journal } = facts;
  const flow = journal?.flow;
  const all = filmScenes(facts).map((scene) => sceneState(facts, scene));
  const planned = all.filter(({ inPlan, leftOut }) => inPlan && !leftOut);
  // A film without any scene still has a scene to make, so a skip for the whole film can settle its steps.
  const counted = planned.length ? planned : [sceneState(facts, {})];
  const skipped = (number) => Boolean(flow?.skips?.some(({ flowStep }) => flowStep === number));
  const film = {
    2: step(setup?.studioCheck?.passedAt ? [] : [{ reason: 'studio_check_open' }], setup?.studioCheck?.skip),
    3: step(projectNeeds(facts)),
    4: step(flow?.idea ? [] : [{ reason: 'idea_not_approved' }], skipped(4)),
    5: step(planApproved(journal ?? undefined) ? [] : [{ reason: 'plan_not_approved' }], skipped(5)),
    10: step(exportNeeds(flow?.finishedExport, planned)),
  };
  return {
    film, scenes: all, counted, planScenes: journal?.plan?.scenes,
    outsidePlan: all.filter(({ inPlan }) => !inPlan).map(sceneName),
    replaced: journal?.plan?.scenes ? [] : goneScenes(facts).replaced,
    position: findPosition(film, counted, flow?.lastScene),
  };
}

const skillOfStep = { 2: 'aimovie-start', 3: 'aimovie-guide', 4: 'aimovie-guide', 5: 'aimovie-guide', 6: 'aimovie-director',
  7: 'aimovie-cli', 8: 'aimovie-director', 9: 'aimovie-cli', 10: 'aimovie-cli' };
const decisions = new Set(['studio_check_open', 'idea_not_approved', 'plan_not_approved', 'references_not_answered',
  'storyboard_not_approved', 'take_not_approved']);

// Advice on what to do about an open step. It is never stored and never counts as the director's decision.
function nextMove(open) {
  if (!open?.flowStep) return null;
  const { flowStep, scene, needs: [{ reason }] } = open;
  return { flowStep, scene, skill: skillOfStep[flowStep], reason, ask: decisions.has(reason) ? 'decide' : 'agree' };
}

function missingStep(flowStep, needs, scene = null) {
  const extents = flowStep === 2 ? ['computer'] : flowStep === 3 ? [] : flowStep < 6 ? ['film']
    : scene ? ['scene', 'film'] : ['film'];
  return { flowStep, scene, needs, canSkip: flowStep !== 3, extents };
}

function openBefore(scene, flowStep) {
  return sceneSteps.filter((number) => number < flowStep && scene.steps[number].state === 'open')
    .map((number) => missingStep(number, scene.steps[number].needs, scene.name ? sceneName(scene) : null));
}

// Sound and editing need only a saved scene whose video step is settled, as an export does.
function waitsBefore(scene, flowStep) {
  const open = openBefore(scene, flowStep);
  if (flowStep !== 10) return open;
  const sceneWork = scene.steps[9].state !== 'open' ? [] : open.filter((entry) => entry.flowStep !== 6);
  if (scene.saved) return sceneWork;
  const missing = missingStep(6, [{ reason: 'scene_not_saved' }], scene.name ? sceneName(scene) : null);
  return [{ ...missing, canSkip: false, extents: [] }, ...sceneWork];
}

// The unsettled steps that work of a step waits for. Work for a scene looks only at that scene. Work without
// one, such as music or the shared edit, opens as soon as one scene has reached that point.
function missingSteps(state, flowStep, scene) {
  const film = [2, 3, 4, 5].filter((number) => number < flowStep && state.film[number].state === 'open')
    .map((number) => missingStep(number, state.film[number].needs));
  if (flowStep < 7) return film;
  if (scene) {
    const found = state.scenes.find((entry) => sameScene(entry, scene, state.planScenes));
    return [...film, ...(found ? waitsBefore(found, flowStep) : [missingStep(6, [{ reason: 'scene_not_saved' }], scene)])];
  }
  const nearest = state.counted.map((entry) => waitsBefore(entry, flowStep)).sort((a, b) => a.length - b.length)[0];
  return [...film, ...nearest];
}

// Every open step that this work would jump over. Handed-over material waits only for the project.
function missingFor(facts, { flowStep, scene, storing = false }) {
  const missing = missingSteps(filmState(facts), storing ? 4 : flowStep, scene);
  return storing ? missing.filter((entry) => entry.flowStep === 3) : missing;
}

// What a film started earlier shows: steps that look finished, and open steps before work that already exists.
// The studio check is left out, because it belongs to the computer. `edited` holds the scenes with clips in the edit.
function intakeSteps(facts, edited = new Set()) {
  const { film, scenes } = filmState(facts);
  const { journal, studio } = facts;
  const kept = scenes.filter(({ inPlan, leftOut }) => inPlan && !leftOut);
  const reached = (scene) => {
    const shots = sceneShots(facts, scene.sceneId);
    if (edited.has(scene.sceneId) || journal.flow?.finishedExport?.sceneIds.includes(scene.sceneId)) return 10;
    if (shots.some((shot) => (shot.video_takes ?? []).some((take) => studio.files[take.path]))) return 9;
    return shots.length ? 8 : 6;
  };
  const made = studio.scenes.length || studio.shots.length || studio.assets.length;
  const finished = (steps, numbers, scene = null) => numbers.filter((number) => steps[number].state === 'finished')
    .map((flowStep) => ({ flowStep, scene }));
  const open = (number) => film[number].state === 'open' ? [missingStep(number, film[number].needs)] : [];
  return {
    looksFinished: [...finished(film, [3, 4, 5]),
      ...kept.flatMap((scene) => finished(scene.steps, sceneSteps, sceneName(scene))), ...finished(film, [10])],
    missing: [...(made || film[5].state === 'finished' ? open(4) : []), ...(made ? open(5) : []),
      ...kept.flatMap((scene) => scene.steps[6].state === 'finished' ? openBefore(scene, reached(scene)) : [])],
  };
}

// How the scenes stand for an export. `clips` are those of the edit, each with the ID of its scene, if it has one.
// A scene is ready when its video step is settled and there is something to show.
function exportScenes(facts, state, clips) {
  const { journal, studio } = facts;
  const inEdit = new Set(clips.filter(({ audio }) => !audio).map(({ sceneId }) => sceneId).filter(Boolean));
  const used = new Set(clips.map(({ sceneId }) => sceneId).filter(Boolean));
  const edited = ({ sceneId }) => inEdit.has(sceneId);
  const settled = (scene) => scene.steps[9].state !== 'open';
  const shows = (scene) => edited(scene) || sceneShots(facts, scene.sceneId).some((shot) =>
    studio.files[shot.frame_image_path] || shotTakes({ journal, studio }, shot).settled);
  const named = (scenes) => scenes.map((scene) => ({ ...sceneName(scene), name: scene.name ?? null }));
  const ready = state.counted.filter((scene) => settled(scene) && shows(scene));
  const left = state.scenes.filter((scene) => scene.leftOut);
  const unready = clips.flatMap(({ clipId, name, sceneId }) => {
    const scene = sceneId && state.scenes.find((entry) => entry.sceneId === sceneId);
    return scene && !settled(scene) ? [{ clipId, name, scene: sceneName(scene) }] : [];
  });
  return {
    ready: named(ready),
    unfinished: state.counted.filter((scene) => !settled(scene))
      .map((scene) => ({ ...named([scene])[0], missing: openBefore(scene, 10) })),
    empty: named(state.counted.filter((scene) => settled(scene) && !shows(scene))),
    notInEdit: named(ready.filter((scene) => !edited(scene))),
    leftOut: named(left), leftOutInEdit: named(left.filter(({ sceneId }) => used.has(sceneId))),
    notInDraft: named(state.scenes.filter((scene) => scene.inPlan && !edited(scene))), unready,
  };
}

function finishedSteps(before, after) {
  const newly = (previous, current) => current.state === 'finished' && previous?.state !== 'finished';
  const film = (numbers) => numbers.filter((number) => newly(before.film[number], after.film[number]))
    .map((flowStep) => ({ flowStep, scene: null }));
  const scenes = after.scenes.flatMap((scene) => {
    const previous = before.scenes.find((entry) => sameScene(entry, scene, after.planScenes));
    return sceneSteps.filter((number) => newly(previous?.steps[number], scene.steps[number]))
      .map((flowStep) => ({ flowStep, scene: sceneName(scene) }));
  });
  return [...film([2, 3, 4, 5]), ...scenes, ...film([10])];
}

// Work in the studio that only waits for the director's answer. An answered version is not listed again.
function foundWork(facts, state = filmState(facts)) {
  const { journal, studio } = facts;
  return state.scenes.flatMap((scene) => {
    const shots = sceneShots(facts, scene.sceneId);
    const found = [];
    const version = storyboardVersion(shots, studio.files);
    const answer = journal?.scenes.find(({ id }) => id === scene.sceneId)?.storyboard;
    const frames = shots.filter((shot) => studio.files[shot.frame_image_path])
      .map((shot) => ({ shotId: shot.id, frame: shot.frame_image_path }));
    const needsNewBoard = scene.steps[8].needs.some(({ reason }) => reason === 'shot_missing');
    if (scene.steps[8].state === 'open' && frames.length && (needsNewBoard || !answer?.approved) && answer?.version !== version) {
      found.push({ flowStep: 8, scene: sceneName(scene), version, shots: frames });
    }
    const takes = scene.steps[9].state !== 'open' ? [] : shots.flatMap((shot) => {
      const { settled, unanswered } = shotTakes(facts, shot);
      return settled ? [] : unanswered.map((take) => ({ shotId: shot.id, takeId: take.id, path: take.path }));
    });
    if (takes.length) found.push({ flowStep: 9, scene: sceneName(scene), takes });
    return found;
  });
}

// Results that once finished a step and are gone now. A scene that was deleted takes the rest with it.
function lostResults(facts, state = filmState(facts)) {
  const { journal, studio } = facts;
  return state.scenes.filter(({ leftOut }) => !leftOut).flatMap((scene) => {
    const open = (number) => scene.steps[number].state === 'open' ? scene.steps[number].needs : [];
    const lost = (flowStep, object) => ({ flowStep, scene: sceneName(scene), object });
    if (scene.sceneId && open(6).length) return [lost(6, { type: 'scene', id: scene.sceneId })];
    const shots = new Map(studio.shots.map((shot) => [shot.id, shot]));
    const references = open(7).flatMap(({ reason, reference }) => {
      if (reason === 'reference_not_in_library') return reference.assetId ? [lost(7, { type: 'asset', id: reference.assetId })] : [];
      const image = reason === 'reference_without_image' && studio.assets.find(({ id }) => id === reference.assetId).primary_image;
      return image ? [lost(7, { type: 'media', id: image })] : [];
    });
    const frames = open(8).flatMap(({ reason, shotId }) => {
      if (reason === 'shot_missing') return [lost(8, { type: 'shot', id: shotId })];
      const frame = reason === 'frame_missing' && shots.get(shotId).frame_image_path;
      return frame ? [lost(8, { type: 'media', id: frame })] : [];
    });
    const takes = open(9).flatMap(({ reason, shotId }) => {
      if (reason === 'shot_missing') {
        return open(8).some((need) => need.reason === reason && need.shotId === shotId)
          ? [] : [lost(9, { type: 'shot', id: shotId })];
      }
      const row = journal?.shots.find(({ id }) => id === shotId);
      return [...(row?.approvedTakes ?? []).map((take) => lost(9, { type: 'take', id: take?.takeId ?? take, shotId })),
        ...(row?.readyMaterial ? [lost(9, { type: 'media', id: row.readyMaterial.path })] : [])];
    });
    return [...references, ...frames, ...takes];
  });
}

module.exports = {
  exportScenes, filmState, finishedSteps, foundWork, freeEntries, intakeSteps, lostResults, matchByName, missingFor, missingSteps, nextMove,
  planLinks, sameScene, sceneName, sceneReferences, sceneShots, storyboardEvidence, storyboardVersion, studioTime,
};
