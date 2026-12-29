'use strict';
const path = require('node:path');
const fs = require('node:fs');
const {createRequire} = require('node:module');
const root = process.env.AIMOVIE_ROOT || require('node:path').resolve(__dirname, '../../../..');

function loadStudio() {
  const frontend = path.join(root,'frontend');
  const load = createRequire(path.join(frontend,'package.json'));
  const ts = load('typescript');
  const cache = new Map();
  // Run the installed studio's pure TypeScript modules in memory.
  function moduleFor(name) {
    if (cache.has(name)) return cache.get(name);
    const filename = path.join(frontend,'src','lib',name+'.ts');
    const source = fs.readFileSync(filename,'utf8');
    const code = ts.transpileModule(source, {compilerOptions:{
      module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022
    }}).outputText;
    const exports = {};
    cache.set(name,exports);
    const resolve = id => id.startsWith('./') ? moduleFor(id.slice(2)) : load(id);
    new Function('exports','require',code)(exports,resolve);
    return exports;
  }
  return {
    root, THREE:load('three'), trajectory:moduleFor('previsTrajectory'),
    camera:moduleFor('cinematicPresets'), previs:moduleFor('usePrevisStore'),
    timeline:moduleFor('store').useStudioStore
  };
}
const timelineActions = [
  'setTimelineFormat','setActiveAudioTrackId','addAudioTrack','removeAudioTrack',
  'addVideoTrack','removeVideoTrack','setAudioTrackVolume','moveAudioClipToTrack',
  'addTimelineClip','removeTimelineClip','moveTimelineClip','updateTimelineClip',
  'removeTimelineClipsBySourceId','unlinkClipGroup','splitClipAtPlayhead','rippleDeleteClip',
  'renameClip','pushUndoSnapshot','undo','redo','addMarker','removeMarker','clearMarkers',
  'toggleTrackLock','toggleTrackMute','toggleTrackSolo'
];
const previsActions = [
  'addProxy','updateProxy','removeProxy','duplicateSelectedProxy','renameProxy','selectProxy',
  'setFocalLength','setAspectRatio','setActionAxisAngle','setTrajectory','applyPreset',
  'setKeyframePosition','setKeyframeTarget','addKeyframeAtFrame','removeKeyframeAtFrame',
  'addChannelKeyframe','removeChannelKeyframe','toggleChannelKeyframeEase',
  'addProxyKeyframe','removeProxyKeyframe','setDurationFrames','setCurrentFrame',
  'setDepthMode','setDepthRange','setRenderResolution','pushHistory','undo','redo','resetScene'
];
function panelOptions(root, panel, names) {
  const ts=createRequire(path.join(root,'frontend','package.json'))('typescript');
  const file=path.join(root,'frontend','src','components',panel+'.tsx');
  const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest);
  const result={};
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const variable of statement.declarationList.declarations) {
      const name=variable.name.getText(source);
      if (!names.includes(name)) continue;
      const expression=variable.initializer.getText(source);
      result[name]=new Function('return ('+expression+')')();
    }
  }
  return result;
}
function catalog({root,camera,previs,trajectory}, args={}) {
  const result = {
    image:panelOptions(root,'studio/GenerationPanel',['ASPECT_PRESETS','PROMPT_PRESETS_BY_TYPE','ASSET_TYPES','DEFAULT_NEG_PROMPT']),
    video:panelOptions(root,'camera/CameraDirector',['CAMERA_MOVEMENTS','ASPECT_RATIOS','RESOLUTION_OPTIONS',
      'STYLE_OPTIONS','FRAMING_OPTIONS','LENS_OPTIONS','LIGHTING_OPTIONS','COMPOSITION_OPTIONS','DURATION_PRESETS']),
    storyboard:panelOptions(root,'shots/ShotCreatePanel',['SHOT_TYPES','STYLE_OPTIONS','ASPECT_RATIOS']),
    scene:panelOptions(root,'shots/ScenePanel',['MOODS','TIMES','LIGHTINGS']),
    audio:panelOptions(root,'timeline/DialoguePanel',['FOLEY_PROMPT_PRESETS','MUSIC_PROMPT_PRESETS']),
    timeline:panelOptions(root,'timeline/TimelineEditor',['TIMELINE_FORMATS']),
    shots:camera.CINEMATIC_PRESETS, movements:camera.CAMERA_MOVEMENT_PRESETS,
    amplitude:camera.CAMERA_AMPLITUDE_OPTIONS, speed:camera.CAMERA_SPEED_OPTIONS,
    coverage:camera.COVERAGE_SEQUENCE, lenses:previs.FOCAL_LENGTHS, ratios:previs.ASPECT_RATIOS,
    resolutions:previs.RENDER_RESOLUTIONS, channels:trajectory.CAMERA_CHANNELS,
    trajectory:trajectory.DEFAULT_TRAJECTORY, timelineActions,previsActions
  };
  if (args.angle != null) result.reverse = camera.suggestReverse(args.angle);
  if (args.next_angle != null) result.crossesLine = camera.wouldCrossLine(args.angle ?? null,args.next_angle);
  if (args.used) result.nextShot = camera.getNextCoverageStep(args.used);
  if (args.section) {
    if (!Object.hasOwn(result,args.section)) throw Error('Unknown section');
    return result[args.section];
  }
  return result;
}
function clipsBefore(state,id) {
  return [...state.timeline.videoTracks,...state.timeline.audioTracks].some(t=>t.clips.some(c=>c.id===id));
}
function edit(studio, timeline, current, actions) {
  if (!Array.isArray(actions)) throw Error('Expected actions array');
  const store = timeline ? studio.timeline : studio.previs.usePrevisStore;
  if (timeline) store.getState().hydrateTimeline(current);
  else if (current.scene) store.getState().hydrate(current.scene);
  const methods = timeline ? timelineActions : previsActions;
  for (const action of actions) {
    if (!Array.isArray(action) || !methods.includes(action[0])) throw Error('Invalid action '+action?.[0]);
    const [name,...args] = action;
    const state = store.getState();
    if (timeline) {
      const tracks = [...state.timeline.videoTracks,...state.timeline.audioTracks];
      const clips = tracks.flatMap(t=>t.clips);
      if (['removeTimelineClip','moveTimelineClip','updateTimelineClip','splitClipAtPlayhead',
        'rippleDeleteClip','renameClip'].includes(name) && !clips.some(c=>c.id===args[1]))
        throw Error('Clip not found '+args[1]);
      if (name==='addTimelineClip') {
        if (!['audio','video'].includes(args[0]) || !args[1]?.sourceUrl) throw Error('Expected track type and sourceUrl');
        if (args[2] && !tracks.some(t=>t.type===args[0] && t.id===args[2])) throw Error('Track not found '+args[2]);
      }
    } else {
      if (['updateProxy','removeProxy','renameProxy','addProxyKeyframe','removeProxyKeyframe','selectProxy'].includes(name)
          && args[0] !== null && !state.proxies.some(p=>p.id===args[0])) throw Error('Proxy not found '+args[0]);
      if (name==='setAspectRatio' && !studio.previs.ASPECT_RATIOS.some(r=>r.id===args[0])) throw Error('Invalid aspect ratio');
      if (name==='setRenderResolution' && !studio.previs.RENDER_RESOLUTIONS.some(r=>r.id===args[0])) throw Error('Invalid resolution');
      if (name==='setFocalLength' && !studio.previs.FOCAL_LENGTHS.includes(args[0])) throw Error('Invalid focal length');
    }
    state[name](...args);
    if (name==='addTimelineClip') {
      const [type,patch,target]=args;
      const tracks=store.getState().timeline[type+'Tracks'];
      const track=type==='audio' ? tracks.find(t=>t.id===(target || state.activeAudioTrackId)) : tracks[0];
      const clip=track?.clips.at(-1);
      if (!clip || clipsBefore(state,clip.id)) throw Error('Clip could not be added to the selected track');
      if (type==='video' && target && target!==track.id) {
        const destination=tracks.find(t=>t.id===target);
        track.clips.pop();
        destination.clips.push(clip);
      }
      const properties=['speed','volume','fadeInSeconds','fadeOutSeconds','transitionIn','transitionOut'];
      const options=Object.fromEntries(properties.filter(key=>key in patch).map(key=>[key,patch[key]]));
      if (Object.keys(options).length) store.getState().updateTimelineClip(type,clip.id,options);
    }
  }
  const state = store.getState();
  const data = timeline ? {...current,...state.timeline} : state.serialize();
  if (timeline) {
    for (const track of [...data.videoTracks,...data.audioTracks]) {
      for (const clip of track.clips) {
        if (!clip.sourceUrl || !Number.isFinite(clip.startTime) || clip.startTime < 0 ||
            !Number.isFinite(clip.trimInSeconds) || clip.trimInSeconds < 0 ||
            (clip.trimOutSeconds != null && clip.trimOutSeconds <= clip.trimInSeconds))
          throw Error('Invalid clip '+clip.id);
      }
    }
  } else {
    if (!Number.isInteger(data.durationFrames) || data.durationFrames < 1 || !(data.fps > 0)) throw Error('Invalid duration');
    for (const proxy of data.proxies) {
      for (const transform of [proxy,...(data.proxyKeyframes[proxy.id] ?? [])]) {
        for (const vector of [transform.position,transform.rotation,transform.scale])
          if (!Array.isArray(vector) || vector.length !== 3 || !vector.every(Number.isFinite))
            throw Error('Invalid transform '+proxy.id);
      }
    }
  }
  return data;
}
function sample({trajectory},scene,frame) {
  if (!Number.isInteger(frame) || frame<0 || frame>scene.durationFrames) throw Error('Invalid frame');
  const camera = trajectory.sampleTrajectory(scene.cameraChannels,frame/scene.durationFrames,scene.durationFrames);
  const proxies = scene.proxies.map(p=>{
    const track = scene.proxyKeyframes[p.id];
    return track?.length ? {...p,...trajectory.sampleProxyTransform(track,frame)} : p;
  });
  const focal = camera.focal ?? scene.focalLength;
  return {frame, camera:{position:camera.position.toArray(),target:camera.target.toArray(),roll:camera.roll,
    focal, fov:trajectory.focalToFov(focal)},proxies};
}
module.exports = {loadStudio,edit,sample,catalog};